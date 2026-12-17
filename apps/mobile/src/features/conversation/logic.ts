// Pure logic for the conversation, thread and Bot chat screens. Mirrors the web's
// `features/conversation/update.ts`, `features/bot/view.ts` and `features/thread/view.ts`.
import {
  botOwnerId,
  type ConversationView,
  dayLabel,
  directory,
  firstUnread,
  homeRowTitle,
  mentionsBot,
  messageText,
  QUESTION_BODY,
  needsOlder,
  runningTurn,
  sameDay,
  sameId,
  type Store,
  todoProgress,
  UNREAD_PAGES,
  upsertMessage,
  whoOf,
} from "@nawah/client"
import type { Message, Question, ReplyTo, TodoItem } from "@nawah/contracts"
import { t } from "../../i18n/index.ts"

/** A message I sent that the server hasn't confirmed yet. */
export interface Pending {
  readonly clientId: string
  readonly conversationId: string
  readonly body: string
  readonly threadRootId: string | null
  readonly alsoSentToRoom: boolean
  readonly replyToId?: string | null
  readonly failed: boolean
}

export type Row =
  | { readonly type: "day"; readonly key: string; readonly label: string }
  | { readonly type: "new"; readonly key: string; readonly count: number }
  | { readonly type: "message"; readonly key: string; readonly message: Message; readonly grouped: boolean }
  | { readonly type: "pending"; readonly key: string; readonly pending: Pending }

/**
 * The list as rows, oldest first: day dividers, author grouping (same author, within 5 minutes, plain
 * messages) and an "N new messages" divider before `firstUnread` past `readSeq`, counting only up to `until`
 * (the newest seq when it opened), so what arrives while I'm here isn't new.
 */
export const listRows = (
  list: ReadonlyArray<Message>,
  pending: ReadonlyArray<Pending>,
  o: {
    readonly readSeq: number | null
    readonly until?: number | null
    readonly meId: string | null
    readonly now: number
  },
): ReadonlyArray<Row> => {
  const rows: Array<Row> = []
  const until = o.until ?? Infinity
  const firstNew =
    o.readSeq === null
      ? null
      : firstUnread(
          list.filter((m) => m.seq <= until),
          o.readSeq,
          o.meId,
        )
  list.forEach((m, i) => {
    const prev = list[i - 1]
    const newDay = !prev || !sameDay(prev.createdAt, m.createdAt)
    if (newDay) rows.push({ type: "day", key: `day-${m.id}`, label: dayLabel(m.createdAt, o.now) })
    const isNew = m.id === firstNew?.messageId
    if (isNew) rows.push({ type: "new", key: "new", count: firstNew!.count })
    const grouped =
      !newDay &&
      !isNew &&
      prev !== undefined &&
      prev.authorId === m.authorId &&
      m.createdAt - prev.createdAt < 5 * 60_000 &&
      prev.kind === "text" &&
      m.kind === "text"
    rows.push({ type: "message", key: m.id, message: m, grouped })
  })
  for (const p of pending) rows.push({ type: "pending", key: p.clientId, pending: p })
  return rows
}

/** True once opening at the first unread is done: loaded, and paged back to it (or nothing older, or the cap). */
export const unreadSettled = (
  list: ReadonlyArray<Message>,
  readSeq: number,
  o: { readonly loaded: boolean; readonly hasOlder: boolean; readonly loadingOlder: boolean; readonly pages: number },
) => o.loaded && !o.loadingOlder && (!needsOlder(list, readSeq) || !o.hasOlder || o.pages >= UNREAD_PAGES)

/** Adds an older page under the loaded messages. */
export const withOlder = (store: Store, conversationId: string, older: ReadonlyArray<Message>): Store => {
  const list = store.messages[conversationId]
  if (!list) return store
  return { ...store, messages: { ...store.messages, [conversationId]: older.reduce(upsertMessage, list) } }
}

/** A loaded thread; live replies that arrived while it loaded are kept. The root is refreshed in its chat. */
export const withThread = (store: Store, root: Message, replies: ReadonlyArray<Message>): Store => {
  const live = (store.threads[root.id] ?? []).filter((m) => !replies.some((r) => r.id === m.id))
  const main = store.messages[root.conversationId]
  return {
    ...store,
    threads: { ...store.threads, [root.id]: live.reduce(upsertMessage, replies) },
    messages: main ? { ...store.messages, [root.conversationId]: upsertMessage(main, root) } : store.messages,
  }
}

/** Finds a message in any loaded chat or thread. */
export const findMessage = (store: Store, id: string): Message | undefined =>
  Object.values(store.messages)
    .concat(Object.values(store.threads))
    .flat()
    .find((m) => m.id === id)

/**
 * Names of who is typing here, other than me: "Sara is typing…". Empty when nobody is.
 * `where`: the conversationId for its main flow, or a thread root id for that thread.
 */
export const typingWords = (store: Store, where: string) => {
  const dir = directory(store)
  const ids = Object.keys(store.typing[where] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (ids.length === 0) return ""
  const names = ids.map((id) => whoOf(dir, id).name.split(" ")[0]).join(", ")
  return t("typing.words", { names, count: ids.length })
}

/** The composer's placeholder, as the web words it. */
export const placeholderFor = (store: Store, view: ConversationView) => {
  const c = view.conversation
  const bot = c.kind === "bot-chat" ? view.members.bots[0] : undefined
  if (bot) return t("placeholder.bot", { name: bot.bot.displayName })
  if (c.kind === "room" && c.groupId) {
    const room = store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room
    if (room) return t("placeholder.room", { room: room.name })
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  return other ? t("placeholder.person", { name: other.person.displayName }) : t("composer.message")
}

/** "Also send to room" / "Also send to chat"; a Bot chat has none. */
export const alsoSendLabel = (kind: string | undefined) =>
  kind === "room" ? t("also.room") : kind === "bot-chat" || kind === undefined ? null : t("also.chat")

/** After my top-level send: a Bot answers in a thread under it, so the thread opens (web `Sent`). */
export const opensThread = (store: Store, message: Message) =>
  message.threadRootId === null &&
  (store.conversations[message.conversationId]?.conversation.kind === "bot-chat" || mentionsBot(store, message))

/** The Bot chat header's Stop: the Bot's running turn here, only for its owner. Replies live in threads. */
export const botChatStop = (store: Store, view: ConversationView) => {
  const b = view.members.bots[0]
  if (!b || !sameId(b.bot.ownerId, store.me?.person.id)) return null
  const list = [
    ...(store.messages[view.conversation.id] ?? []),
    ...Object.values(store.threads)
      .flat()
      .filter((m) => m.conversationId === view.conversation.id),
  ]
  const turn = runningTurn(list, b.bot.id)
  return turn ? { botId: b.bot.id as string, turnId: turn.botTurnId as string } : null
}

/** A thread's Stop: the newest reply still streaming here from a Bot I own. */
export const threadStop = (store: Store, root: Message | undefined, replies: ReadonlyArray<Message>) => {
  const m = [...(root ? [root] : []), ...replies]
    .reverse()
    .find(
      (x) =>
        x.kind === "bot-reply" &&
        x.streaming &&
        x.botTurnId !== null &&
        sameId(botOwnerId(store, x.authorId), store.me?.person.id),
    )
  return m?.botTurnId ? { botId: m.authorId as string, turnId: m.botTurnId as string } : null
}

/** Zen: an empty streaming reply is one quiet line: "2 of 5" and the running to-do, else the latest step, else thinking. */
export const workingLine = (
  store: Store,
  m: Message,
): { readonly progress?: string; readonly words: string; readonly todos: ReadonlyArray<TodoItem> } => {
  const todos = store.todos[m.id] ?? []
  if (todos.length > 0) {
    const { done, total, now } = todoProgress(todos)
    return { progress: t("todo.progress", { done, total }), words: now?.text ?? "", todos }
  }
  return { words: store.steps[m.id]?.at(-1)?.title ?? t("message.thinking"), todos }
}

/** In a thread, a Bot reply's own steps. Old data: a root reply's steps have no other turn. */
export const stepsOf = (store: Store, m: Message) =>
  (store.threads[m.threadRootId ?? m.id] ?? []).filter(
    (s) => s.kind === "bot-step" && (s.botTurnId ? s.botTurnId === m.botTurnId : m.threadRootId === null),
  )

export type ApprovalCardState = {
  readonly pending: boolean
  readonly headline: string
  readonly title: string
  readonly tool: string | null
  readonly detail: string | null
  /** A question card's questions; only the owner can read them. */
  readonly questions: ReadonlyArray<Question> | null
  /** "decide": Allow once / Always allow / Deny. "answer": the question form. "waiting": "Waiting for <owner>". */
  readonly action:
    | { readonly kind: "decide" | "answer"; readonly approvalId: string }
    | { readonly kind: "waiting"; readonly words: string }
    | null
}

/** The web's `ApprovalCard`, as data. Only the owner can read an approval; others read the card message. */
export const approvalCard = (store: Store, m: Message): ApprovalCardState => {
  const approval = m.ref ? store.approvals[m.ref] : undefined
  const dir = directory(store)
  const bot = whoOf(dir, m.authorId)
  const ownerId = botOwnerId(store, m.authorId)
  const mine = ownerId !== null && sameId(ownerId, store.me?.person.id)
  const owner = ownerId ? whoOf(dir, ownerId).name.split(" ")[0]! : t("approval.theOwner")
  const questions = approval?.questions ?? null
  const asks = questions !== null || (approval === undefined && m.body === QUESTION_BODY)
  const openForOthers = approval === undefined && !mine && (m.body === "Needs approval" || m.body === QUESTION_BODY)
  const pending = approval ? approval.state === "pending" : openForOthers
  return {
    pending,
    headline: pending
      ? mine
        ? t(asks ? "question.question" : "inbox.approval")
        : asks
          ? t("question.ownersQuestion", { owner })
          : t("approval.needsOwnersOk", { owner })
      : mine
        ? t("approval.approval")
        : t("approval.ownersApproval", { owner }),
    title: asks
      ? approval || mine
        ? t("question.asks", { bot: bot.name })
        : t("question.asked", { bot: bot.name, owner })
      : approval
        ? t("approval.wants", { bot: bot.name, summary: approval.summary })
        : mine
          ? t("approval.askedYours", { bot: bot.name })
          : t("approval.askedOwners", { bot: bot.name, owner }),
    tool: asks ? null : (approval?.tool ?? null),
    detail: approval?.detail ?? null,
    questions,
    action:
      pending && (approval || !mine)
        ? mine && approval
          ? { kind: questions ? "answer" : "decide", approvalId: approval.id }
          : { kind: "waiting", words: t("approval.waiting", { owner }) }
        : null,
  }
}

/** Where a message sits: mine on the right, everyone else's (Bot replies too) on the left; approvals and steps stay cards. */
export const bubbleSide = (m: Message, meId: string | null): "me" | "other" | "card" =>
  m.kind === "approval" || m.kind === "bot-step" || m.kind === "bot-html"
    ? "card"
    : sameId(m.authorId, meId)
      ? "me"
      : "other"

/** "3 replies" / "1 reply". */
export const repliesWords = (n: number) => t("replies.count", { count: n })

/** A thread's name: the one a member (or T3 Code) gave it, else its root's first line, else `fallback`. */
export const threadName = (root: Message | undefined, fallback: string) =>
  root?.threadTitle ??
  (root?.deletedAt === null
    ? messageText(root)
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l !== "")
    : undefined) ??
  fallback

/** The "N replies" row under a root: "Login bug · 3 replies" once the thread has a name. */
export const repliesLabel = (m: Message) =>
  m.threadTitle ? `${m.threadTitle} · ${repliesWords(m.replyCount)}` : repliesWords(m.replyCount)

/** A rename as typed: trimmed, empty clears the name, at most 120 characters (`ThreadTitle`). */
export const threadTitleInput = (v: string): { readonly title: string | null } | { readonly error: string } => {
  const title = v.trim()
  if (title.length > 120) return { error: t("thread.tooLong") }
  return { title: title === "" ? null : title }
}

/** Text squeezed to one line, for a reply's quote and the composer's "Replying to" strip. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

/** A reply's quote block: who wrote the quoted message and its one-line excerpt, or "Message deleted". */
export const replyQuote = (store: Store, r: ReplyTo) => ({
  name: whoOf(directory(store), r.authorId).name,
  text: r.deleted ? t("message.deleted") : oneLine(pageTitleOf(store, r.id) ?? r.excerpt),
  deleted: r.deleted,
})

/** A loaded "bot-html" message's "📄 title", so a quote never shows its HTML, whatever the excerpt says. */
const pageTitleOf = (store: Store, id: string) => {
  const m = [...Object.values(store.messages), ...Object.values(store.threads)].flat().find((x) => x.id === id)
  return m?.kind === "bot-html" ? messageText(m) : null
}

/** Where a message sits in the inverted list's data (newest first), or -1 when it isn't loaded. */
export const rowIndexOf = (newestFirst: ReadonlyArray<Row>, messageId: string) =>
  newestFirst.findIndex((r) => r.type === "message" && r.message.id === messageId)

/** Select messages (SPEC decision 13): the selected ids in tap order, or null when not selecting. */
export type Selection = ReadonlyArray<string> | null

export const selectStart = (id: string): Selection => [id]

/** A tap while selecting: in or out; unselecting the last one ends selection. */
export const selectToggle = (sel: Selection, id: string): Selection => {
  if (!sel) return null
  const next = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]
  return next.length === 0 ? null : next
}

/** `messages.forward` takes the ids in the order the copies appear: oldest first. */
export const forwardIds = (messages: ReadonlyArray<Message>) =>
  [...messages].sort((a, b) => a.seq - b.seq).map((m) => m.id)

export interface ForwardTarget {
  readonly conversationId: string
  readonly kind: "chat" | "room"
  readonly title: string
  /** A room's Group name; null for a chat or a one-room Group. */
  readonly sub: string | null
}

/** Where Forward can send: my Chats and the Rooms of loaded Groups (a one-room Group by its name), in Home order. */
export const forwardTargets = (store: Store, query: string): ReadonlyArray<ForwardTarget> => {
  const all = store.home.flatMap((r): ReadonlyArray<ForwardTarget> => {
    if (r.type === "conversation")
      return r.conversation.kind === "chat"
        ? [{ conversationId: r.conversation.id, kind: "chat", title: homeRowTitle(r), sub: null }]
        : []
    const g = store.groups[r.group.id]
    if (g && g.rooms.length > 1)
      return g.rooms.map((x) => ({
        conversationId: x.room.conversationId,
        kind: "room",
        title: x.room.name,
        sub: r.group.name,
      }))
    const only = g?.rooms[0]?.room.conversationId ?? r.singleRoomConversationId
    return only ? [{ conversationId: only, kind: "room", title: r.group.name, sub: null }] : []
  })
  const q = query.trim().toLowerCase()
  return q ? all.filter((x) => `${x.title} ${x.sub ?? ""}`.toLowerCase().includes(q)) : all
}
