import { AgentRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { automationHandlers } from "./automationHandlers.ts"
import { connectionHandlers } from "./connectionHandlers.ts"
import { teamHandlers } from "./teamHandlers.ts"
import { templateHandlers } from "./templateHandlers.ts"

/** The AgentRpcs handlers of one socket, one file per slice so they can grow apart. */
export const agentHandlers = Effect.gen(function* () {
  return AgentRpcs.of({
    ...(yield* automationHandlers),
    ...(yield* teamHandlers),
    ...(yield* connectionHandlers),
    ...(yield* templateHandlers),
  })
})
