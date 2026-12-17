// Pure logic for the conversation, thread and Bot chat screens. Mirrors the web's
// `features/conversation/update.ts`, `features/bot/view.ts` and `features/thread/view.ts`.
import {
  botOwnerId,
  type ConversationView,
  dayLabel,
  directory,
  mentionsBot,
  runningTurn,
  sameDay,
  sameId,
  type Store,
  upsertMessage,
  whoOf,
} from "@nawah/client"
import type { Message, ReplyTo } from "@nawah/contracts"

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
  | { readonly type: "new"; readonly key: string }
  | { readonly type: "message"; readonly key: string; readonly message: Message; readonly grouped: boolean }
  | { readonly type: "pending"; readonly key: string; readonly pending: Pending }

/**
 * The list as rows, oldest first: day dividers, author grouping (same author, within 5 minutes, plain
 * messages) and a "New messages" divider before the first message from someone else after `readSeq`.
 */
export const listRows = (
  list: ReadonlyArray<Message>,
  pending: ReadonlyArray<Pending>,
  o: { readonly readSeq: number | null; readonly meId: string | null; readonly now: number },
): ReadonlyArray<Row> => {
  const rows: Array<Row> = []
  const firstNew = o.readSeq === null ? undefined : list.find((m) => m.seq > o.readSeq! && !sameId(m.authorId, o.meId))
  list.forEach((m, i) => {
    const prev = list[i - 1]
    const newDay = !prev || !sameDay(prev.createdAt, m.createdAt)
    if (newDay) rows.push({ type: "day", key: `day-${m.id}`, label: dayLabel(m.createdAt, o.now) })
    const isNew = m === firstNew
    if (isNew) rows.push({ type: "new", key: "new" })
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

/** Names of who is typing here, other than me: "Sara is typing…". Empty when nobody is. */
export const typingWords = (store: Store, conversationId: string) => {
  const dir = directory(store)
  const ids = Object.keys(store.typing[conversationId] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (ids.length === 0) return ""
  return `${ids.map((id) => whoOf(dir, id).name.split(" ")[0]).join(", ")} ${ids.length === 1 ? "is" : "are"} typing…`
}

/** The composer's placeholder, as the web words it. */
export const placeholderFor = (store: Store, view: ConversationView) => {
  const c = view.conversation
  const bot = c.kind === "bot-chat" ? view.members.bots[0] : undefined
  if (bot) return `Ask ${bot.bot.displayName} to do something…`
  if (c.kind === "room" && c.groupId) {
    const room = store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room
    if (room) return `Message #${room.name}`
  }
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  return `Message ${other?.person.displayName ?? ""}`.trim()
}

/** "Also send to room" / "Also send to chat"; a Bot chat has none. */
export const alsoSendLabel = (kind: string | undefined) =>
  kind === "room" ? "Also send to room" : kind === "bot-chat" || kind === undefined ? null : "Also send to chat"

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

/** "Task · 3 steps" under a Bot reply in the main flow, or null. */
export const stepsChipWords = (store: Store, m: Message) => {
  const count = Math.max(store.steps[m.id]?.length ?? 0, m.replyCount)
  if (count === 0 && !m.streaming) return null
  return count === 0 ? "Task" : `Task · ${count} step${count === 1 ? "" : "s"}`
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
  /** "decide": Allow once / Always allow / Deny. "waiting": "Waiting for <owner>". */
  readonly action:
    | { readonly kind: "decide"; readonly approvalId: string }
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
  const owner = ownerId ? whoOf(dir, ownerId).name.split(" ")[0]! : "the owner"
  const openForOthers = approval === undefined && !mine && m.body === "Needs approval"
  const state = approval?.state ?? (openForOthers ? "pending" : null)
  const pending = state === "pending"
  const decidedWords =
    state === "allowed"
      ? `${m.body === "Always allowed" ? "Always allowed" : "Allowed"}${approval?.decidedBy && sameId(approval.decidedBy, store.me?.person.id) ? " by you" : ""}`
      : state === "denied"
        ? "Denied"
        : state === "expired"
          ? "Expired: the task ended"
          : m.body
  return {
    pending,
    headline: pending
      ? mine
        ? "needs your OK"
        : `needs ${owner}'s OK`
      : state === null && m.body === "Needs approval"
        ? mine
          ? "Approval"
          : `${owner}'s approval`
        : decidedWords,
    title: approval
      ? `${bot.name} wants to: ${approval.summary}`
      : `${bot.name} asked to run something on ${mine ? "your" : `${owner}'s`} computer`,
    tool: approval?.tool ?? null,
    detail: approval?.detail ?? null,
    action:
      pending && (approval || !mine)
        ? mine && approval
          ? { kind: "decide", approvalId: approval.id }
          : { kind: "waiting", words: `Waiting for ${owner}` }
        : null,
  }
}

/** Where a message sits: mine on the right, everyone else's (Bot replies too) on the left; approvals and steps stay cards. */
export const bubbleSide = (m: Message, meId: string | null): "me" | "other" | "card" =>
  m.kind === "approval" || m.kind === "bot-step" ? "card" : sameId(m.authorId, meId) ? "me" : "other"

/** "3 replies" / "1 reply". */
export const repliesWords = (n: number) => `${n} ${n === 1 ? "reply" : "replies"}`

/** A thread's name: the one a member (or T3 Code) gave it, else its root's first line, else `fallback`. */
export const threadName = (root: Message | undefined, fallback: string) =>
  root?.threadTitle ??
  (root?.deletedAt === null
    ? root.body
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
  if (title.length > 120) return { error: "A thread name is at most 120 characters" }
  return { title: title === "" ? null : title }
}

/** Text squeezed to one line, for a reply's quote and the composer's "Replying to" strip. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

/** A reply's quote block: who wrote the quoted message and its one-line excerpt, or "Message deleted". */
export const replyQuote = (store: Store, r: ReplyTo) => ({
  name: whoOf(directory(store), r.authorId).name,
  text: r.deleted ? "Message deleted" : oneLine(r.excerpt),
  deleted: r.deleted,
})

/** Where a message sits in the inverted list's data (newest first), or -1 when it isn't loaded. */
export const rowIndexOf = (newestFirst: ReadonlyArray<Row>, messageId: string) =>
  newestFirst.findIndex((r) => r.type === "message" && r.message.id === messageId)
