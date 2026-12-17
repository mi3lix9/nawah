// Derived data for views on any platform (web, phone). Pure, no DOM.
import type { BotWithStatus, CustomStatus, HomeRow, Message, PersonWithStatus, Presence } from "@nawah/contracts"
import { colorFor, type Dot } from "@nawah/ui/names"
import { sameId } from "./live.ts"
import type { GroupView, Store } from "./store.ts"

export const orderedRooms = (view: GroupView) => {
  const sectionPos = new Map(view.sections.map((s) => [s.id as string, s.position]))
  return [...view.rooms].sort(
    (a, b) =>
      (a.room.sectionId === null ? -1 : (sectionPos.get(a.room.sectionId) ?? 0)) -
        (b.room.sectionId === null ? -1 : (sectionPos.get(b.room.sectionId) ?? 0)) || a.room.position - b.room.position,
  )
}

export interface Who {
  readonly id: string
  readonly name: string
  readonly handle: string
  readonly color: string
  readonly bot: boolean
  /** The person's photo cache key part; null for Bots and people without a photo. */
  readonly photoUpdatedAt: number | null
}

/** Everyone the store knows about, by member id. */
export const directory = (store: Store): ReadonlyMap<string, Who> => {
  const out = new Map<string, Who>()
  const person = (p: PersonWithStatus) =>
    out.set(p.person.id, {
      id: p.person.id,
      name: p.person.displayName,
      handle: p.person.handle,
      color: p.person.avatarColor,
      bot: false,
      photoUpdatedAt: p.person.photoUpdatedAt,
    })
  const bot = (b: BotWithStatus) =>
    out.set(b.bot.id, {
      id: b.bot.id,
      name: b.bot.displayName,
      handle: b.bot.handle,
      color: "#4f46e5",
      bot: true,
      photoUpdatedAt: null,
    })
  if (store.me) person(store.me)
  for (const row of store.home) {
    if (row.type === "conversation") {
      row.members.people.forEach(person)
      row.members.bots.forEach(bot)
    }
  }
  for (const c of Object.values(store.conversations)) {
    c.members.people.forEach(person)
    c.members.bots.forEach(bot)
  }
  store.bots.forEach(bot)
  return out
}

export const whoOf = (dir: ReadonlyMap<string, Who>, id: string): Who =>
  dir.get(id) ?? {
    id,
    name: id.startsWith("b_") ? "Bot" : "Someone",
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
export const botStateWords = (state: string, detail: string | null): string => {
  switch (state) {
    case "working":
      return detail ? `Working · ${detail}` : "Working"
    case "needs-you":
      return detail ? `Needs you · ${detail}` : "Needs you"
    case "off":
      return "Off, messages wait"
    default:
      return "Idle"
  }
}

export const presenceWords = (p: Presence) =>
  p === "online" ? "Online" : p === "away" ? "Away" : p === "dnd" ? "Do not disturb" : "Offline"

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

export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

export const dayLabel = (t: number, now: number) => {
  if (sameDay(t, now)) return "Today"
  if (sameDay(t, now - 86_400_000)) return "Yesterday"
  return new Date(t).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })
}

export const timeLabel = (t: number) =>
  new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })

/** Home list time: hh:mm today, else a short date. */
export const rowTime = (t: number, now: number) =>
  sameDay(t, now) ? timeLabel(t) : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" })

/** Rows with anything unread: conversations count once, Groups once (SPEC §6). */
export const unreadConversations = (store: Store) =>
  store.home.filter((r) => (r.type === "group" ? r.unreadRooms > 0 : r.unread)).length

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

export const mentionsBot = (store: Store, m: Message) => {
  const dir = directory(store)
  return m.mentions.some((x) => dir.get(x.memberId)?.bot === true)
}

export const pendingApprovalsFor = (store: Store, botId: string) =>
  Object.values(store.approvals).filter((a) => a.botId === botId && a.state === "pending")

/** Unread Inbox items: the Inbox tab badge. */
export const unreadInbox = (store: Store) => store.inbox.filter((i) => i.readAt === null).length

export const homeRowTitle = (row: HomeRow) => {
  if (row.type === "group") return row.group.name
  return row.members.bots[0]?.bot.displayName ?? row.members.people[0]?.person.displayName ?? "Chat"
}

/** The Home row's second line and how it is shown: muted text, a warning, or live activity in the accent. */
export const homeRowPreview = (
  store: Store,
  row: HomeRow,
): { readonly text: string; readonly tone: "muted" | "warn" | "accent" } => {
  if (row.type === "group") {
    return {
      text:
        row.unreadRooms > 0
          ? `${row.unreadRooms} room${row.unreadRooms > 1 ? "s" : ""} with new messages`
          : "No new messages",
      tone: "muted",
    }
  }
  const dir = directory(store)
  const bot = row.members.bots[0]
  if (bot && pendingApprovalsFor(store, bot.bot.id).length > 0) {
    return { text: `● ${bot.bot.displayName} · waiting for your OK`, tone: "warn" }
  }
  const typing = Object.keys(store.typing[row.conversation.id] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (typing.length > 0) return { text: `${whoOf(dir, typing[0]!).name.split(" ")[0]} is typing…`, tone: "accent" }
  const st = bot ? store.botStatus[bot.bot.id] : undefined
  if (st?.state === "working") return { text: botStateWords(st.state, st.detail), tone: "accent" }
  const m = row.lastMessage
  if (!m) return { text: "No messages yet", tone: "muted" }
  // An author not in the directory shows the text alone.
  const author = sameId(m.authorId, store.me?.person.id) ? "You" : dir.get(m.authorId)?.name.split(" ")[0]
  const text = m.deletedAt ? "Message deleted" : m.body || (m.streaming ? "Writing…" : "")
  return {
    text: !author || (row.conversation.kind === "chat" && author !== "You") ? text : `${author}: ${text}`,
    tone: "muted",
  }
}

export type ClearAfter = "never" | "30m" | "1h" | "4h" | "today"

export const clearAfterWords: ReadonlyArray<readonly [ClearAfter, string]> = [
  ["never", "Don't clear"],
  ["30m", "30 minutes"],
  ["1h", "1 hour"],
  ["4h", "4 hours"],
  ["today", "Today"],
]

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

type Photoed = { readonly id: string; readonly photoUpdatedAt: number | null }

/** The photo cache key of a Group: a new photo gets a new `photoUpdatedAt`, so a new key. Null without a photo. */
export const photoKey = (g: Photoed) => (g.photoUpdatedAt === null ? null : `${g.id}:${g.photoUpdatedAt}`)

/** A person's photo cache key, `p:<personId>:<photoUpdatedAt>`; never a Group's. Null without a photo. */
export const personPhotoKey = (p: Photoed) => (p.photoUpdatedAt === null ? null : `p:${p.id}:${p.photoUpdatedAt}`)
