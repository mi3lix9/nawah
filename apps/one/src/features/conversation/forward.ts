// Sending chosen messages on: the server takes 100 a call, so more go in parts, one after another.
import { chunks } from "@nawah/client"
import type { Session } from "../../session/session.ts"
import { stillSelectable } from "./message/find.ts"

let nth = 0

/** One Forward, however often it is pressed. Its parts stay the same and what has gone is remembered, so pressing again
 *  after some failed sends only the rest. `ids`: oldest first. */
export const makeForward = (session: Session, ids: ReadonlyArray<string>) => {
  const key = `fwd-${Date.now().toString(36)}-${nth++}`
  const store = () => session.getState().store
  const parts = chunks(stillSelectable(store(), ids).map((m) => m.id))
  const targets = new Map<string, { readonly n: number; gone: number }>()
  return {
    empty: parts.length === 0,
    /** Rejects at the first part that fails: what comes after it waits, so the order holds. */
    to: async (conversationId: string, hideSender: boolean) => {
      const target = targets.get(conversationId) ?? { n: targets.size, gone: 0 }
      targets.set(conversationId, target)
      for (; target.gone < parts.length; target.gone++) {
        // Deleted since: not sent.
        const messageIds = stillSelectable(store(), parts[target.gone]!).map((m) => m.id)
        if (messageIds.length === 0) continue
        await session.call("messages.forward", {
          messageIds,
          toConversationId: conversationId as never,
          hideSender,
          clientId: `${key}-${target.n}-${target.gone}`,
        })
      }
    },
  }
}
