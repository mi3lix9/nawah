import { Effect } from "effect"
import { notYet } from "./notYet.ts"

/** Connections, outside people and Thread owners (specs/bot-platform/SPEC.md §6). */
export const connectionHandlers = Effect.succeed({
  "connections.list": notYet,
  "connections.save": notYet,
  "connections.delete": notYet,
  "connections.contacts": notYet,
  "threads.setOwner": notYet,
})
