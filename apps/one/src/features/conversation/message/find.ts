import type { Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"

/** A loaded message by id, in a conversation's main flow or an open Thread. */
export const findMessage = (store: Store, messageId: string): Message | undefined => {
  for (const list of [...Object.values(store.messages), ...Object.values(store.threads)]) {
    const m = list.find((x) => x.id === messageId)
    if (m) return m
  }
  return undefined
}
