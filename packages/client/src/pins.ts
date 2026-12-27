// Pinned messages (SPEC decision 15): each flow (a conversation's main flow, or one thread) has its own pins. Pure;
// every app shares it. The server decides; these only hide or show a control.
import type { InboxItem, Message, PinnedMessage } from "@nawah/contracts"
import { canIn } from "./permissions.ts"
import type { PinFlow, Store } from "./store.ts"

/** The store key of a flow: the thread's root id, or the conversation id for its main flow. */
export const pinFlowKey = (conversationId: string, threadRootId: string | null): string =>
  threadRootId ?? conversationId

/** The flow a message is pinned in: its thread when it is a reply (sent to the room too or not), else the main flow. */
export const flowOf = (m: Message): { readonly conversationId: string; readonly threadRootId: string | null } => ({
  conversationId: m.conversationId,
  threadRootId: m.threadRootId,
})

/** A flow's pins as `messages.pinned` answered, newest pin first; undefined until loaded. */
export const flowPinsOf = (
  store: Store,
  conversationId: string,
  threadRootId: string | null,
): ReadonlyArray<PinnedMessage> | undefined => store.pins[pinFlowKey(conversationId, threadRootId)]?.pins

/** Puts a flow's pins (from `messages.pinned`, `messages.pin` or a refetch when a message's `pinnedAt` disagrees) in the store. */
export const withPins = (
  store: Store,
  conversationId: string,
  threadRootId: string | null,
  pins: ReadonlyArray<PinnedMessage>,
): Store => ({
  ...store,
  pins: {
    ...store.pins,
    [pinFlowKey(conversationId, threadRootId)]: {
      conversationId: conversationId as PinFlow["conversationId"],
      threadRootId: threadRootId as PinFlow["threadRootId"],
      pins,
    },
  },
})

/** Whether the message is pinned in its flow, for me (shared, or my own). False while the flow's pins aren't loaded. */
export const isMessagePinned = (store: Store, m: Message): boolean => {
  const pins = flowPinsOf(store, m.conversationId, m.threadRootId)
  // Until the flow's pins load, the message itself says whether it is pinned for everyone.
  return pins ? pins.some((p) => p.message.id === m.id) : m.pinnedAt !== null
}

/**
 * Whether a live message says its flow's pins changed: the flow's pins are loaded, and its shared pin (`pinnedAt`)
 * differs from what they hold. The session then fetches them again (`messages.pinned`). Pins for me only don't count.
 */
export const pinsOutOfSync = (store: Store, m: Message): boolean => {
  const pins = flowPinsOf(store, m.conversationId, m.threadRootId)
  if (!pins) return false
  const shared = pins.find((p) => p.message.id === m.id && !p.onlyForMe)
  return (shared?.pinnedAt ?? null) !== (m.deletedAt === null ? m.pinnedAt : null)
}

/** The pin of a message, if it has one I can see. */
export const pinOf = (store: Store, m: Message): PinnedMessage | undefined =>
  flowPinsOf(store, m.conversationId, m.threadRootId)?.find((p) => p.message.id === m.id)

const UNPINNABLE: ReadonlySet<Message["kind"]> = new Set(["approval", "bot-step", "bot-html", "system", "bot-request"])

/** Approvals, steps, HTML pages, notices, requests, deleted messages and replies still being written can't be pinned. */
export const pinnable = (m: Message): boolean => m.deletedAt === null && !m.streaming && !UNPINNABLE.has(m.kind)

/**
 * Whether I may pin for everyone here: either person in a 1:1 Chat, the person in a Bot chat, `PinMessages` in a
 * room. My own "for me only" pins I may always remove.
 */
export const canPin = (store: Store, conversationId: string): boolean => canIn(store, conversationId, "PinMessages")

/** "Pin" / "Unpin" in a message's menu: a pinnable message, and the right to pin, or a pin of my own to take back. */
export const pinAction = (store: Store, m: Message): "pin" | "unpin" | null => {
  const pin = pinOf(store, m)
  if (pin) return pin.onlyForMe || canPin(store, m.conversationId) ? "unpin" : null
  return pinnable(m) && canPin(store, m.conversationId) ? "pin" : null
}

/** "Unpin all" shows when there is something I may remove: shared pins with the right, or pins of my own. */
export const canUnpinAll = (store: Store, conversationId: string, threadRootId: string | null): boolean => {
  const pins = flowPinsOf(store, conversationId, threadRootId) ?? []
  return pins.some((p) => p.onlyForMe) || (pins.length > 0 && canPin(store, conversationId))
}

/** The pin dialog's checkbox by chat type: "Notify members" in a room, "Also pin for Name" in a 1:1 Chat, none in a Bot chat. */
export const pinChoice = (store: Store, conversationId: string): "notify" | "both" | null => {
  const kind = store.conversations[conversationId]?.conversation.kind
  return kind === "room" ? "notify" : kind === "chat" ? "both" : null
}

/** A live message changed: a pinned one keeps its fresh content, and a deleted one leaves the pins. */
export const refreshPinned = (store: Store, message: Message): Store => {
  const key = pinFlowKey(message.conversationId, message.threadRootId)
  const flow = store.pins[key]
  if (!flow || !flow.pins.some((p) => p.message.id === message.id)) return store
  const pins =
    message.deletedAt !== null
      ? flow.pins.filter((p) => p.message.id !== message.id)
      : flow.pins.map((p) => (p.message.id === message.id ? { ...p, message } : p))
  return { ...store, pins: { ...store.pins, [key]: { ...flow, pins } } }
}

/** The capsule's pin after a click on `current`: the next older one, wrapping to the newest (Telegram). */
export const nextPinIndex = (count: number, current: number): number => (count === 0 ? 0 : (current + 1) % count)

/** The i18n key of an Inbox item's verb: a pin notification (kind "mention" with `pin`) reads "pinned a message". */
export const inboxVerbKey = (item: Pick<InboxItem, "kind" | "pin">): "inbox.pin" | `inbox.${InboxItem["kind"]}` =>
  item.pin ? "inbox.pin" : `inbox.${item.kind}`
