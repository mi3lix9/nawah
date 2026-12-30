import { AgentRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { automationHandlers } from "./automationHandlers.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { Policies } from "../policies/Policies.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { messageHandlers } from "./chatHandlers.ts"
import { connectionHandlers } from "./connectionHandlers.ts"
import { teamHandlers } from "./teamHandlers.ts"
import { templateHandlers } from "./templateHandlers.ts"

/** The AgentRpcs handlers of one socket, one file per slice so they can grow apart. */
export const agentHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const workspace = yield* Workspace
  const policies = yield* Policies
  const mine = Effect.zipWith(workspace.mine(me), policies.agreed(me), (server, agreed) => ({ ...server, agreed }))
  return AgentRpcs.of({
    "server.mine": () => mine,
    "server.agree": (agreement) => Effect.andThen(policies.agree(me, agreement), mine),
    ...(yield* messageHandlers),
    ...(yield* automationHandlers),
    ...(yield* teamHandlers),
    ...(yield* connectionHandlers),
    ...(yield* templateHandlers),
  })
})
