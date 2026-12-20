import {
  DEFAULT_GATES,
  isOutsideMember,
  stricterMode,
  type BotId,
  type Gates,
  type RuntimeMode,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { loadBots } from "../bots/rows.ts"

/**
 * A Bot's gates (specs/bot-platform/SPEC.md §5), read through the Bot loader: once the automations slice stores
 * `bots.gates`, the loader returns them and this follows. A service so tests can set a Bot's gates.
 */
export class BotGates extends Context.Service<BotGates, { of(botId: BotId): Effect.Effect<Gates> }>()(
  "@nawah/server/connections/BotGates",
) {
  static readonly layer = Layer.effect(
    BotGates,
    Effect.map(Effect.service(SqlClient.SqlClient), (sql) =>
      BotGates.of({
        of: (botId) =>
          loadBots(sql, [botId]).pipe(
            Effect.map((rows) => rows[0]?.bot.gates ?? DEFAULT_GATES),
            Effect.orDie,
          ),
      }),
    ),
  )
}

/** `outsideCode always`: a turn an outside person started asks before running code or editing files. */
export const outsideTurnMode = (gates: Gates, askerId: string, mode: RuntimeMode): RuntimeMode =>
  isOutsideMember(askerId) && gates.outsideCode === "always" ? stricterMode(mode, "approval-required") : mode
