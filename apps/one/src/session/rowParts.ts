// What of the store a row can show (./gate.tsx). Only the parts that change all the time are looked into; anything else that
// is another object counts as a change, so a new part of the store is never missed. Pure.
import {
  alike,
  contactIds,
  directory,
  isMessagePinned,
  latestReadFaces,
  messageReceipt,
  pinOf,
  type Store,
} from "@nawah/client"
import type { HomeRow, Message } from "@nawah/contracts"
import { findMessage } from "../features/conversation/message/find.ts"

/** Answers once for two stores, not once for every row on screen. */
const oncePerPair = (f: (a: Store, b: Store) => boolean) => {
  let last: { readonly a: Store; readonly b: Store; readonly is: boolean } | null = null
  return (a: Store, b: Store) => {
    if (last?.a !== a || last.b !== b) last = { a, b, is: f(a, b) }
    return last.is
  }
}

const shallow = (a: object, b: object) => {
  const [x, y] = [a, b] as [Record<string, unknown>, Record<string, unknown>]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => Object.is(x[k], y[k]))
}

/** Everybody has the name and the photo they had, and is as much in my Contacts. */
const sameNames = oncePerPair((a, b) => {
  const [mine, now] = [contactIds(a), contactIds(b)]
  if (mine.size !== now.size || [...mine].some((id) => !now.has(id))) return false
  const [x, y] = [directory(a), directory(b)]
  if (x.size !== y.size) return false
  for (const [id, who] of x) {
    const now = y.get(id)
    if (now === undefined || (now !== who && !shallow(who, now))) return false
  }
  return true
})

/** The Groups are the same but for what is unread in their Rooms, and what I am told of it. */
const sameRooms = oncePerPair((a, b) => {
  const ids = Object.keys(a.groups)
  return (
    ids.length === Object.keys(b.groups).length &&
    ids.every((id) => {
      const [x, y] = [a.groups[id]!, b.groups[id]]
      if (x === y) return true
      // (One that is loaded again mostly says the same.)
      if (y === undefined || x.rooms.length !== y.rooms.length || !alike({ ...x, rooms: 0 }, { ...y, rooms: 0 }))
        return false
      return x.rooms.every((r, i) => {
        const now = y.rooms[i]!
        return r === now || (alike(r.room, now.room) && alike(r.myPermissions, now.myPermissions))
      })
    })
  )
})

/** The keys of `a` and `b` that hold something else, without the `quiet` ones. */
const changed = (a: Store, b: Store, quiet: ReadonlySet<keyof Store>) =>
  (Object.keys(b) as Array<keyof Store>).filter((k) => a[k] !== b[k] && !quiet.has(k))

/** Read through `sameNames`, or by no message's row at all. */
const MESSAGE_QUIET: ReadonlySet<keyof Store> = new Set<keyof Store>([
  ...(["home", "contacts", "people", "outsideContacts"] as const),
  ...(["typing", "inbox", "threadUnread", "summaries", "followUps", "folders", "feed", "feedPrefs"] as const),
  ...(["statusRules", "connections", "privacy"] as const),
])

/** Nothing a message's row shows is different, but for the message itself: that comes to it as its own. */
export const sameForMessage = (a: Store, b: Store, m: Message): boolean =>
  sameNames(a, b) &&
  changed(a, b, MESSAGE_QUIET).every((k) => {
    switch (k) {
      case "messages":
      case "threads": {
        // A Bot's steps, a notice and an automation's line look for others around them.
        if (m.kind !== "text") return false
        const quoted = [m.replyTo?.id, m.alsoSentToRoom ? m.threadRootId : null]
        return (
          a.threads[m.id] === b.threads[m.id] &&
          quoted.every((id) => !id || findMessage(a, id) === findMessage(b, id)) &&
          sameReaders(a, b, m)
        )
      }
      case "groups":
        return sameRooms(a, b)
      case "botRequests":
        return m.kind !== "bot-request"
      case "pins":
        return isMessagePinned(a, m) === isMessagePinned(b, m) && alike(pinOf(a, m), pinOf(b, m))
      case "conversations": {
        const [x, y] = [a.conversations[m.conversationId], b.conversations[m.conversationId]]
        return x === y || (x?.conversation === y?.conversation && x?.members === y?.members && sameReaders(a, b, m))
      }
      default:
        return false
    }
  })

/** Its checks, how many have read it (its menu says), and the faces under it. */
const sameReaders = (a: Store, b: Store, m: Message) => {
  const checks = messageReceipt(b, m.conversationId, m)
  if (checks !== messageReceipt(a, m.conversationId, m)) return false
  // None of mine.
  if (checks === null) return true
  const readers = (s: Store) =>
    (s.conversations[m.conversationId]?.receipts ?? []).filter((r) => r.readSeq >= m.seq).length
  if (readers(a) !== readers(b)) return false
  const [x, y] = [facesOn(a, m), facesOn(b, m)]
  return x === y || (x !== null && y !== null && x.more === y.more && `${x.memberIds}` === `${y.memberIds}`)
}

const known = new WeakMap<Store, Map<string, ReturnType<typeof latestReadFaces>>>()
/** Who read the last message of mine that anybody has: once for a store, not once for every message on screen. */
export const readFaces = (store: Store, conversationId: string) => {
  const of = known.get(store) ?? new Map<string, ReturnType<typeof latestReadFaces>>()
  known.set(store, of)
  if (!of.has(conversationId)) of.set(conversationId, latestReadFaces(store, conversationId))
  return of.get(conversationId) ?? null
}
const facesOn = (store: Store, m: Message) => {
  const faces = readFaces(store, m.conversationId)
  return faces?.messageId === m.id ? faces : null
}

const CHAT_QUIET: ReadonlySet<keyof Store> = new Set<keyof Store>([
  ...(["home", "conversations", "contacts", "people", "outsideContacts"] as const),
  ...(["inbox", "threads", "threadUnread", "threadLists", "threadSubscribed", "threadMuted", "roots", "pins"] as const),
  ...(["roles", "pageMembers", "overwrites", "bans", "statusRules", "connections", "privacy", "botRequests"] as const),
  ...(["followUps", "feed", "feedPrefs", "savedPosts", "stickers", "steps", "todos"] as const),
])

/** The same for a chat in the list; its `row` comes to it as its own. */
export const sameForChat = (a: Store, b: Store, row: HomeRow): boolean =>
  sameNames(a, b) &&
  changed(a, b, CHAT_QUIET).every((k) => {
    switch (k) {
      case "messages": {
        // Only a Group's line looks into its Rooms.
        if (row.type !== "group") return true
        const { group, singleRoomConversationId: only } = row
        const mine = (id: string) => id === only || b.conversations[id]?.conversation.groupId === group.id
        return [...new Set([...Object.keys(a.messages), ...Object.keys(b.messages)])].every(
          (id) => a.messages[id] === b.messages[id] || !mine(id),
        )
      }
      case "groups":
        return row.type !== "group" || alike(a.groups[row.group.id], b.groups[row.group.id])
      case "summaries":
        // Most of it is what a Bot does; a row shows its line.
        return alike(a.summaries.nowLines, b.summaries.nowLines) && alike(a.summaries.mine, b.summaries.mine)
      case "typing":
        return row.type === "group" || a.typing[row.conversation.id] === b.typing[row.conversation.id]
      default:
        return false
    }
  })
