import { oldestFirst, selectable, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"

/** A loaded message by id, in a conversation's main flow or an open Thread. */
export const findMessage = (store: Store, messageId: string): Message | undefined => {
  for (const list of [...Object.values(store.messages), ...Object.values(store.threads)]) {
    const m = list.find((x) => x.id === messageId)
    if (m) return m
  }
  return store.roots[messageId]
}

/** `ids` that are loaded and still selectable (not deleted or streaming since), oldest first. */
export const stillSelectable = (store: Store, ids: ReadonlyArray<string>): Array<Message> =>
  oldestFirst(ids.map((id) => findMessage(store, id)).filter((m): m is Message => m !== undefined && selectable(m)))
