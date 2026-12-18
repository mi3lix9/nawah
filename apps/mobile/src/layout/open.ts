// What a side-by-side screen has open in its right pane: the chat beside the Chats list, the room beside a Group's rooms.
// Kept outside the screens so rotating or folding (which swaps split ⇄ stack) never loses it.
import { useSyncExternalStore } from "react"

const open = new Map<string, string>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const setOpen = (pane: string, id: string | null) => {
  if ((open.get(pane) ?? null) === id) return
  if (id === null) open.delete(pane)
  else open.set(pane, id)
  listeners.forEach((l) => l())
}

export const useOpen = (pane: string) => useSyncExternalStore(subscribe, () => open.get(pane) ?? null)

/** The pane keys. */
export const CHATS = "chats"
export const groupPane = (groupId: string) => `g:${groupId}`

/** The chat id of a `/c/<id>` path, else null. */
export const chatOfPath = (path: string) => /^\/c\/([^/?#]+)$/.exec(path)?.[1] ?? null
/** The room id of a `/g/<group>/r/<room>` path for this Group, else null. */
export const roomOfPath = (path: string, groupId: string) =>
  path.startsWith(`/g/${groupId}/r/`) ? (/^\/g\/[^/]+\/r\/([^/?#]+)$/.exec(path)?.[1] ?? null) : null
