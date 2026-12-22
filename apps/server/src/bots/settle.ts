import type { BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { AutomationService } from "../automations/AutomationService.ts"
import { dieCluster } from "../cluster.ts"
import { Bot } from "./Bot.ts"
import { BotService } from "./BotService.ts"

/**
 * For after the commit that changed where Bots may be: their turns elsewhere stop, and everyone gets the change.
 * Answers the Bots as their owners see them. Built once with its services, for the RPC handlers.
 */
export const makeSettleBots = Effect.gen(function* () {
  const bots = yield* BotService
  const automations = yield* AutomationService
  const client = yield* Bot.client
  return Effect.fn("settleBots")(function* (botIds: ReadonlyArray<BotId>) {
    return yield* Effect.forEach(botIds, (botId) =>
      client(botId)
        .PlacesChanged()
        .pipe(dieCluster, Effect.andThen(automations.announce(botId)), Effect.andThen(bots.announce(botId))),
    )
  })
})
