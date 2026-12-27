// Select messages (SPEC decision 13): what can be picked, deleted and copied. Pure; web and mobile share it.
import type { Message, RoomKind } from "@nawah/contracts"
import { messageText } from "./html.ts"
import { sameId } from "./live.ts"
import { homeRowTitle, orderedRooms } from "./select.ts"
import { contactIds } from "./contacts.ts"
import type { Store } from "./store.ts"

/** Only finished, undeleted text and Bot replies can be selected (and so copied, forwarded or deleted). */
export const selectable = (m: Message) =>
  m.deletedAt === null && !m.streaming && (m.kind === "text" || m.kind === "bot-reply")

/**
 * Telegram desktop's Up arrow in an empty composer: my newest text message here (the main flow, or a thread's
 * replies), to edit; not one of `gone`, whose delete still waits for its Undo. Null when I have none.
 */
export const lastEditable = (
  store: Store,
  conversationId: string,
  threadRootId: string | null,
  gone: ReadonlyArray<string> = [],
): Message | null => {
  const me = store.me?.person.id
  const list = threadRootId
    ? (store.threads[threadRootId] ?? [])
    : (store.messages[conversationId] ?? []).filter((m) => m.threadRootId === null)
  let best: Message | null = null
  for (const m of list)
    if (
      m.kind === "text" &&
      m.deletedAt === null &&
      sameId(m.authorId, me) &&
      !gone.includes(m.id) &&
      (best === null || m.seq > best.seq)
    )
      best = m
  return best
}

/** Telegram's quick reactions, under the menu's capsule and on hover. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "🔥", "🎉", "👀", "🙏"] as const

/** Whether I already reacted with `emoji`: a quick reaction then takes it back, as a chip's click does. */
export const reactedWith = (store: Store, m: Message, emoji: string) =>
  m.reactions.some((r) => !r.sticker && r.emoji === emoji && r.memberIds.some((id) => sameId(id, store.me?.person.id)))

/** A tap while selecting: in or out, in tap order; unselecting the last one ends selection (null). */
export const toggleId = (ids: ReadonlyArray<string>, id: string): ReadonlyArray<string> | null => {
  const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
  return next.length === 0 ? null : next
}

/** The order `messages.forward` and Copy use: oldest first. */
export const oldestFirst = (messages: ReadonlyArray<Message>) => [...messages].sort((a, b) => a.seq - b.seq)

export interface ForwardTarget {
  readonly conversationId: string
  readonly kind: "chat" | "room"
  readonly title: string
  /** A Room's Group name; null for a Chat or a one-room Group. */
  readonly sub: string | null
  /** A Chat's other person or Bot, for its photo; null for a Room. */
  readonly memberId: string | null
  /** A Room's icon (emoji), if it has one. */
  readonly icon: string | null
  /** A Room's kind, for its icon; "chat" for a Chat. */
  readonly roomKind: RoomKind
}

/**
 * Where Forward can send, in Home order: my Chats (Bot chats too), then each Group's Rooms in sidebar order, a
 * one-room Group (or one not loaded yet) by its Group's name, as Home shows it. `query` matches title or Group.
 */
export const forwardTargets = (store: Store, query: string): ReadonlyArray<ForwardTarget> => {
  const all = store.home.flatMap((r): ReadonlyArray<ForwardTarget> => {
    if (r.type === "conversation") {
      const memberId = r.members.bots[0]?.bot.id ?? r.members.people[0]?.person.id ?? null
      return [
        {
          conversationId: r.conversation.id,
          kind: "chat",
          title: homeRowTitle(r),
          sub: null,
          memberId,
          icon: null,
          roomKind: "chat",
        },
      ]
    }
    const g = store.groups[r.group.id]
    if (g && g.rooms.length > 1)
      // A forum takes only Posts, and an Announcements room only those who may post.
      return orderedRooms(g)
        .filter((x) => x.room.kind !== "forum" && x.myPermissions.includes("SendMessages"))
        .map((x) => ({
          conversationId: x.room.conversationId,
          kind: "room",
          title: x.room.name,
          sub: r.group.name,
          memberId: null,
          icon: x.room.icon ?? null,
          roomKind: x.room.kind,
        }))
    const only = g?.rooms[0]?.room.conversationId ?? r.singleRoomConversationId
    return only
      ? [
          {
            conversationId: only,
            kind: "room",
            title: r.group.name,
            sub: null,
            memberId: null,
            icon: null,
            roomKind: "chat",
          },
        ]
      : []
  })
  const q = query.trim().toLowerCase()
  const found = q ? all.filter((x) => `${x.title} ${x.sub ?? ""}`.toLowerCase().includes(q)) : all
  // My Chats with people in my Contacts come first; the rest keep Home order.
  const ids = contactIds(store)
  const mine = (x: ForwardTarget) => x.kind === "chat" && x.memberId !== null && ids.has(x.memberId)
  return [...found.filter(mine), ...found.filter((x) => !mine(x))]
}

/** Mine, or anyone's as the Group's owner or admin (server: MessageService.delete). */
export const canDeleteAll = (store: Store, messages: ReadonlyArray<Message>): boolean => {
  if (messages.length === 0) return false
  const me = store.me?.person.id
  const role = (m: Message) => {
    const groupId = store.conversations[m.conversationId]?.conversation.groupId
    return groupId ? store.groups[groupId]?.me.role : undefined
  }
  return messages.every((m) => sameId(m.authorId, me) || role(m) === "owner" || role(m) === "admin")
}

/** Oldest first, each as "Name, time:" then its text, blank line between (Telegram's copy). */
export const copyText = (
  messages: ReadonlyArray<Message>,
  name: (memberId: string) => string,
  time: (t: number) => string,
) =>
  oldestFirst(messages)
    .map((m) => `${name(m.authorId)}, ${time(m.createdAt)}:\n${messageText(m)}`)
    .join("\n\n")
