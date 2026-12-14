// Derived data for views and update functions. Pure.
import type { BotWithStatus, Message, PersonWithStatus, Presence } from "@nawah/contracts"
import { colorFor, type Dot } from "@nawah/ui"
import type { GroupView, Store } from "../client/store.ts"
import type { Model } from "./model.ts"

export const orderedRooms = (view: GroupView) => {
  const sectionPos = new Map(view.sections.map((s) => [s.id as string, s.position]))
  return [...view.rooms].sort(
    (a, b) =>
      (a.room.sectionId === null ? -1 : (sectionPos.get(a.room.sectionId) ?? 0)) -
        (b.room.sectionId === null ? -1 : (sectionPos.get(b.room.sectionId) ?? 0)) || a.room.position - b.room.position,
  )
}

/** The conversation whose messages are on screen, if any. */
export const openConversationId = (model: Model): string | null => {
  const route = model.route
  switch (route._tag) {
    case "Conversation":
      return route.params.conversationId
    case "Room": {
      const view = model.store.groups[route.params.groupId]
      return view?.rooms.find((r) => r.room.id === route.params.roomId)?.room.conversationId ?? null
    }
    case "Group": {
      const view = model.store.groups[route.params.groupId]
      if (!view) return null
      const rooms = orderedRooms(view)
      return rooms.length === 1 || !model.mobile ? (rooms[0]?.room.conversationId ?? null) : null
    }
    default:
      return null
  }
}

export interface Who {
  readonly id: string
  readonly name: string
  readonly handle: string
  readonly color: string
  readonly bot: boolean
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
    })
  const bot = (b: BotWithStatus) =>
    out.set(b.bot.id, { id: b.bot.id, name: b.bot.displayName, handle: b.bot.handle, color: "#4f46e5", bot: true })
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

export const pendingApprovalsFor = (store: Store, botId: string) =>
  Object.values(store.approvals).filter((a) => a.botId === botId && a.state === "pending")
