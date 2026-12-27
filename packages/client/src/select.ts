// Derived data for views on any platform (web, phone). Pure, no DOM.
import { perStore } from "./perStore.ts"
import {
  type Channel,
  type BotWithStatus,
  type CustomStatus,
  type HomeRow,
  type LiveEvent,
  type Message,
  type PersonWithStatus,
  type Presence,
  type Room,
  type RoomTag,
} from "@nawah/contracts"
import { type BotAvatar, GROUP_EVENT_REF } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { colorFor, type Dot } from "@nawah/ui/names"
import { tClient } from "./messages.ts"
import { shownName } from "./contacts.ts"
import { messageText } from "./html.ts"
import { rowCounts } from "./notify.ts"
import { sameId } from "./live.ts"
import { groupOfConversation, type GroupView, type Store } from "./store.ts"

export const orderedRooms = (view: GroupView) => {
  const sectionPos = new Map(view.sections.map((s) => [s.id as string, s.position]))
  return [...view.rooms].sort(
    (a, b) =>
      (a.room.sectionId === null ? -1 : (sectionPos.get(a.room.sectionId) ?? 0)) -
        (b.room.sectionId === null ? -1 : (sectionPos.get(b.room.sectionId) ?? 0)) || a.room.position - b.room.position,
  )
}

/** The room a conversation is, from the loaded Groups; undefined for a Chat or a room not loaded yet. */
export const roomOfConversation = (store: Store, conversationId: string): Room | undefined => {
  for (const view of Object.values(store.groups)) {
    const found = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (found) return found.room
  }
  return undefined
}

/** A forum's Posts, latest activity first: open or closed ones, with `tagId` when one is picked. */
export const forumPosts = (
  store: Store,
  conversationId: string,
  closed: boolean,
  tagId: string | null,
): ReadonlyArray<Message> =>
  (store.threadLists[conversationId] ?? []).filter(
    (m) => (m.threadClosedAt !== null) === closed && (tagId === null || m.tags.includes(tagId)),
  )

/** A Post's tags in the room's order; ids the room no longer has are left out. */
export const postTags = (room: Pick<Room, "tags"> | undefined, post: Pick<Message, "tags">): ReadonlyArray<RoomTag> =>
  room ? room.tags.filter((t) => post.tags.includes(t.id)) : []

export interface Who {
  readonly id: string
  readonly name: string
  readonly handle: string
  readonly color: string
  readonly bot: boolean
  readonly photoUpdatedAt: number | null
  /** A Bot's character, shown over its photo. */
  readonly avatar?: BotAvatar | null
}

export const botWho = (b: BotWithStatus): Who => ({
  id: b.bot.id,
  name: b.bot.displayName,
  handle: b.bot.handle,
  color: "#4f46e5",
  bot: true,
  photoUpdatedAt: b.bot.photoUpdatedAt,
  avatar: b.bot.avatar,
})

/** Everyone the store knows about, by member id. */
export const directory = perStore((store): ReadonlyMap<string, Who> => {
  const out = new Map<string, Who>()
  const person = (p: PersonWithStatus) =>
    out.set(p.person.id, {
      id: p.person.id,
      // My own name for someone in my Contacts, else the name they gave themselves.
      name: p.person.contact?.name ?? p.person.displayName,
      handle: p.person.handle,
      color: p.person.avatarColor,
      bot: false,
      photoUpdatedAt: p.person.photoUpdatedAt,
    })
  const bot = (b: BotWithStatus) => out.set(b.bot.id, botWho(b))
  // First, so any copy from a Chat, a room or my Contacts wins over a Group member list's.
  Object.values(store.people).forEach(person)
  for (const row of store.home) {
    if (row.type === "conversation") {
      row.members.people.forEach(person)
      row.members.bots.forEach(bot)
    }
  }
  for (const c of Object.values(store.conversations)) {
    // Guests and people who left first, so a member copy wins.
    c.members.guests.forEach(bot)
    c.members.former.forEach(person)
    c.members.people.forEach(person)
    c.members.bots.forEach(bot)
  }
  // Channels: an unsigned post's author is its channel.
  const channel = (c: Channel) =>
    out.set(c.id, {
      id: c.id,
      name: c.name,
      handle: c.handle ?? "",
      color: colorFor(c.name),
      bot: false,
      photoUpdatedAt: c.photoUpdatedAt,
    })
  for (const view of Object.values(store.groups)) view.channelLinks.forEach((l) => channel(l.channel))
  for (const row of [...Object.values(store.channelPeeks), ...Object.values(store.channels)]) channel(row.channel)
  // Outside people who wrote in through a Connection (`x_…`): their name from the room's contacts.
  for (const c of Object.values(store.outsideContacts).flat())
    out.set(c.id, { id: c.id, name: c.name, handle: "", color: colorFor(c.name), bot: false, photoUpdatedAt: null })
  // Last, so my own and my Bots' latest names and photos win over older copies in rows.
  store.bots.forEach(bot)
  if (store.me) person(store.me)
  return out
})

export const whoOf = (dir: ReadonlyMap<string, Who>, id: string): Who =>
  dir.get(id) ?? {
    id,
    name: tClient(id.startsWith("b_") ? "who.bot" : "who.someone"),
    handle: "",
    color: colorFor(id),
    bot: id.startsWith("b_"),
    photoUpdatedAt: null,
  }

/** A person's presence, live events first. */
export const presenceOf = (store: Store, p: PersonWithStatus): Presence => {
  const live = store.presence[p.person.id]
  const row = live ?? p.status
  return row.dnd ? "dnd" : row.presence
}

export const customOf = (store: Store, p: PersonWithStatus) => (store.presence[p.person.id] ?? p.status).custom

export const botDot = (store: Store, b: BotWithStatus): Dot => (store.botStatus[b.bot.id] ?? b.status).state

/** A Bot's state as words for headers and rows. */
export const botStateWords = (state: string, said: string | null): string => {
  // The server counts what waits in English: "2 waiting".
  const waiting = /^(\d+) waiting$/.exec(said ?? "")
  const detail = waiting ? tClient("bot.waiting", { count: Number(waiting[1]) }) : said
  switch (state) {
    case "working":
      return detail ? tClient("bot.workingOn", { detail }) : tClient("bot.working")
    case "needs-you":
      return detail ? tClient("bot.needsYouFor", { detail }) : tClient("bot.needsYou")
    case "off":
      return tClient("bot.off")
    default:
      return tClient("bot.idle")
  }
}

export const presenceWords = (p: Presence) => tClient(`presence.${p}`)

/** Who owns a Bot, from my Bots or any loaded conversation's members. */
export const botOwnerId = (store: Store, botId: string) =>
  (
    store.bots.find((b) => b.bot.id === botId) ??
    Object.values(store.conversations)
      .flatMap((c) => c.members.bots)
      .find((b) => b.bot.id === botId)
  )?.bot.ownerId ?? null

/** The turn a Bot is running in a conversation: its newest streaming reply that names a turn (Stop needs one). */
export const runningTurn = (messages: ReadonlyArray<Message>, botId: string) => {
  const m = [...messages].reverse().find((m) => m.authorId === botId && m.kind === "bot-reply" && m.streaming)
  return m?.botTurnId ? { ...m, botTurnId: m.botTurnId } : null
}

/** The day asked about last: a list asks for each of its messages in turn, and most are of one day. */
let day = { from: 0, to: 0 }
export const sameDay = (a: number, b: number) => {
  if (a < day.from || a >= day.to) {
    const d = new Date(a)
    const at = [d.getFullYear(), d.getMonth(), d.getDate()] as const
    day = { from: new Date(...at).getTime(), to: new Date(at[0], at[1], at[2] + 1).getTime() }
  }
  return b >= day.from && b < day.to
}

export const dayLabel = (t: number, now: number) => {
  if (sameDay(t, now)) return tClient("day.today")
  if (sameDay(t, now - 86_400_000)) return tClient("day.yesterday")
  return new Date(t).toLocaleDateString(intlTag(), { weekday: "long", month: "short", day: "numeric" })
}

/** Made once a language: every message has a time, and making one costs far more than using it. */
const clocks = new Map<string | undefined, Intl.DateTimeFormat>()
const clock = () => {
  const tag = intlTag()
  const made = clocks.get(tag) ?? new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit" })
  clocks.set(tag, made)
  return made
}

export const timeLabel = (t: number) => clock().format(t)

/** Home list time: hh:mm today, else a short date. */
export const rowTime = (t: number, now: number) =>
  sameDay(t, now) ? timeLabel(t) : new Date(t).toLocaleDateString(intlTag(), { month: "short", day: "numeric" })

/** Rows with anything unread: conversations count once, Groups once (SPEC §6), at their level; muted ones don't count. */
export const unreadConversations = (store: Store, now: number = Date.now()) =>
  store.home.filter((r) => rowCounts(store, r, now)).length

/** A Bot chat's last active thread: the root with the newest reply, or the newest root. */
export const lastActiveRoot = (messages: ReadonlyArray<Message>) =>
  messages
    .filter((m) => m.threadRootId === null && m.deletedAt === null)
    .reduce<Message | null>(
      (best, m) => (best && (best.lastReplyAt ?? best.createdAt) > (m.lastReplyAt ?? m.createdAt) ? best : m),
      null,
    )

/** Approval cards of my Bots whose approval I haven't loaded (only the owner can read one). */
export const unknownApprovals = (store: Store, messages: ReadonlyArray<Message>) => [
  ...new Set(
    messages.flatMap((m) =>
      m.kind === "approval" &&
      m.ref &&
      !store.approvals[m.ref] &&
      store.bots.some((b) => b.bot.id === (m.authorId as string))
        ? [m.ref]
        : [],
    ),
  ),
]

/** By id, not the directory: a guest Bot mentioned for the first time isn't in the store yet. */
export const mentionsBot = (_store: Store, m: Message) => m.mentions.some((x) => x.memberId.startsWith("b_"))

export const pendingApprovalsFor = (store: Store, botId: string) =>
  Object.values(store.approvals).filter((a) => a.botId === botId && a.state === "pending")

/** Unread Inbox items: the Inbox tab badge. */
export const unreadInbox = (store: Store) => store.inbox.filter((i) => i.readAt === null).length

export const homeRowTitle = (row: HomeRow) => {
  if (row.type === "group") return row.group.name
  return (
    row.members.bots[0]?.bot.displayName ??
    (row.members.people[0] ? shownName(row.members.people[0].person) : tClient("home.chat"))
  )
}

/** The Home row's second line and how it is shown: muted text, a warning, or live activity in the accent. */
export const homeRowPreview = (
  store: Store,
  row: HomeRow,
): { readonly text: string; readonly tone: "muted" | "warn" | "accent" } => {
  if (row.type === "group") {
    // Only my own Bots' Approvals are ever in the store: nobody else sees that this one waits.
    const waits = Object.values(store.approvals).find(
      (a) =>
        a.state === "pending" &&
        (a.groupId ?? groupOfConversation(store, a.conversationId)?.view.group.id) === row.group.id,
    )
    const bot = waits && store.bots.find((b) => b.bot.id === waits.botId)?.bot
    if (bot) return { text: tClient("home.waitingOk", { name: bot.displayName }), tone: "warn" }
    return {
      text: row.unreadRooms > 0 ? tClient("home.roomsNew", { count: row.unreadRooms }) : tClient("home.noNew"),
      tone: "muted",
    }
  }
  const dir = directory(store)
  const bot = row.members.bots[0]
  if (bot && pendingApprovalsFor(store, bot.bot.id).length > 0) {
    return { text: tClient("home.waitingOk", { name: bot.bot.displayName }), tone: "warn" }
  }
  const typing = Object.keys(store.typing[row.conversation.id] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (typing.length > 0)
    return { text: tClient("home.typing", { name: whoOf(dir, typing[0]!).name.split(" ")[0]! }), tone: "accent" }
  const st = bot ? store.botStatus[bot.bot.id] : undefined
  if (st?.state === "working") return { text: botStateWords(st.state, st.detail), tone: "accent" }
  const m = row.lastMessage
  if (!m) return { text: tClient("home.noMessages"), tone: "muted" }
  // An author not in the directory shows the text alone.
  // The message text is isolated so its own direction cannot reorder "You: …" around it.
  const mine = sameId(m.authorId, store.me?.person.id)
  const author = mine ? tClient("home.you") : dir.get(m.authorId)?.name.split(" ")[0]
  // A pin notice (1:1 and Bot chats have them too): "You pinned “…”", never its JSON.
  const pinned = pinNoticeExcerpt(m)
  if (pinned !== null)
    return {
      text: tClient("home.pinned", { author: author ?? "", text: `\u2068${pinned}\u2069` }),
      tone: "muted",
    }
  const text = m.deletedAt
    ? tClient("message.deleted")
    : messageText(m) ||
      (m.story?.reaction ? tClient("story.reacted", { emoji: m.story.reaction }) : "") ||
      (m.streaming ? tClient("message.writing") : "")
  return {
    text:
      !author || (row.conversation.kind === "chat" && !mine)
        ? text
        : tClient("home.byAuthor", { author, text: `\u2068${text}\u2069` }),
    tone: "muted",
  }
}

export type ClearAfter = "never" | "30m" | "1h" | "4h" | "today"

const CLEAR_AFTER: ReadonlyArray<ClearAfter> = ["never", "30m", "1h", "4h", "today"]

/** Clear-after choices with their words in the current locale. */
export const clearAfterWords = (): ReadonlyArray<readonly [ClearAfter, string]> =>
  CLEAR_AFTER.map((k) => [k, tClient(`clear.${k}`)] as const)

const clearAfterMs: Record<ClearAfter, number | null> = {
  never: null,
  "30m": 30 * 60_000,
  "1h": 3_600_000,
  "4h": 4 * 3_600_000,
  today: null,
}

/** The `custom` of `me.setStatus`: null when cleared or empty; `until` from "clear after" (local end of day for "today"). */
export const customStatus = (
  a: { readonly emoji: string; readonly text: string; readonly clearAfter: ClearAfter; readonly clear: boolean },
  now: number,
): CustomStatus | null => {
  if (a.clear || (a.emoji === "" && a.text === "")) return null
  const endOfDay = new Date(now)
  endOfDay.setHours(23, 59, 59, 999)
  const ms = clearAfterMs[a.clearAfter]
  const until = a.clearAfter === "today" ? endOfDay.getTime() : ms === null ? undefined : now + ms
  return {
    ...(a.emoji ? { emoji: a.emoji } : {}),
    ...(a.text ? { text: a.text } : {}),
    ...(until !== undefined ? { until } : {}),
  } as CustomStatus
}

const CLOSED_BODIES = new Set(["Allowed", "Always allowed", "Denied", "Expired", "Answered"])
/** The card message's body while a question waits (the server hides the questions from everyone but the owner). */
export const QUESTION_BODY = "Asks a question"

/** Zen: a decided approval leaves the timeline. Before approvals.get answers, the server-rewritten body tells. */
export const approvalClosed = (store: Store, m: Message) => {
  if (m.kind !== "approval") return false
  const a = m.ref ? store.approvals[m.ref] : undefined
  return a ? a.state !== "pending" : CLOSED_BODIES.has(m.body)
}

/** A non-empty to-do list's progress: items done, the total, and the running item (else the next pending one). */
export const todoProgress = (todos: ReadonlyArray<{ readonly text: string; readonly status: string }>) => ({
  done: todos.filter((i) => i.status === "completed").length,
  total: todos.length,
  now: todos.find((i) => i.status === "running") ?? todos.find((i) => i.status === "pending"),
})

/** A live message from a Bot the store can't name (a guest's first reply): the loaded conversation to reload so `members.guests` catches up. */
export const unknownBotAuthor = (store: Store, event: LiveEvent): string | null => {
  if (event._tag !== "MessageUpserted") return null
  const { conversationId, authorId } = event.message
  return store.conversations[conversationId] && (authorId as string).startsWith("b_") && !directory(store).has(authorId)
    ? conversationId
    : null
}

/** The excerpt of a "pinned" Group notice, or null for any other message. */
export const pinNoticeExcerpt = (m: Pick<Message, "kind" | "ref" | "body">): string | null => {
  if (m.kind !== "system" || m.ref !== GROUP_EVENT_REF) return null
  try {
    const e: unknown = JSON.parse(m.body)
    return typeof e === "object" && e !== null && (e as { type?: unknown }).type === "pinned"
      ? String((e as { excerpt?: unknown }).excerpt ?? "")
      : null
  } catch {
    return null
  }
}
