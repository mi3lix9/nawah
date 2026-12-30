// Messages shown outside their conversation (Catch up): they are read there, and what needs the conversation itself (its
// Thread, the message a quote is of) opens it.
import { createContext, use } from "react"
import { openThread, type Side } from "../../../app/nav.ts"

/** Leaves for the whole conversation, with `side` beside it. Null: the messages are in it. */
export const Glance = createContext<((side: Side | null) => void) | null>(null)

/** Opens a Thread of the conversation its messages are from. */
export const useOpenThread = (): ((rootId: string) => void) => {
  const leave = use(Glance)
  return leave ? (rootId) => leave({ _tag: "thread", rootId, pins: false }) : openThread
}
