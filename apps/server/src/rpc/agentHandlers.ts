import { AgentRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { automationHandlers } from "./automationHandlers.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { Policies } from "../policies/Policies.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { CompanyGroups } from "../workspace/CompanyGroups.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { messageHandlers } from "./chatHandlers.ts"
import { connectionHandlers } from "./connectionHandlers.ts"
import { makeGroupMoved } from "./groupMoved.ts"
import { teamHandlers } from "./teamHandlers.ts"
import { templateHandlers } from "./templateHandlers.ts"

/** The AgentRpcs handlers of one socket, one file per slice so they can grow apart. */
export const agentHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const workspace = yield* Workspace
  const company = yield* CompanyGroups
  const stickers = yield* StickerService
  const groupMoved = yield* makeGroupMoved
  const policies = yield* Policies
  const mine = Effect.zipWith(workspace.mine(me), policies.agreed(me), (server, agreed) => ({ ...server, agreed }))
  return AgentRpcs.of({
    "server.mine": () => mine,
    "server.agree": (agreement) => Effect.andThen(policies.agree(me, agreement), mine),
    "server.groups": () => company.list(me),
    "server.groupPeople": ({ groupId }) => company.people(me, groupId),
    "server.setGroupOwner": ({ groupId, personId }) =>
      stickers.editorsChange({ groupId }, company.setOwner(me, groupId, personId)),
    // As `groups.delete`: not to be cut off halfway when the app hangs up.
    "server.deleteGroup": ({ groupId }) =>
      company.remove(me, groupId).pipe(
        Effect.flatMap((moved) => groupMoved(groupId, moved)),
        Effect.uninterruptible,
      ),
    ...(yield* messageHandlers),
    ...(yield* automationHandlers),
    ...(yield* teamHandlers),
    ...(yield* connectionHandlers),
    ...(yield* templateHandlers),
  })
})
