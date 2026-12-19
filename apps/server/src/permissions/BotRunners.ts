import { NotFound, type BotId, type ConnectorId, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

/** The computer a turn runs on. */
export interface RunnerChoice {
  readonly connectorId: ConnectorId
  /** Whose computer it is when it isn't the owner's; null means the Bot's owner. Stored as `bot_turns.runner_person_id`. */
  readonly runnerPersonId: PersonId | null
}

/**
 * Picks the computer a Bot's turn runs on (part D, SPEC permissions §D "Routing a turn"). Today every turn runs on
 * the owner's computer, the connector the Bot was made on. Part D adds runners and `runsOn`; the callers keep asking this.
 */
export class BotRunners extends Context.Service<
  BotRunners,
  {
    /** `askerId` is the author of the message that starts the turn. NotFound for a Bot that doesn't exist. */
    pick(botId: BotId, askerId: string): Effect.Effect<RunnerChoice, NotFound>
  }
>()("@nawah/server/permissions/BotRunners") {
  static readonly layer = Layer.effect(
    BotRunners,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const pick = Effect.fn("BotRunners.pick")(function* (botId: BotId, _askerId: string) {
        const [bot] = yield* sql<{ connectorId: string }>`SELECT connector_id FROM bots WHERE id = ${botId}`.pipe(
          Effect.orDie,
        )
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        return { connectorId: bot.connectorId as ConnectorId, runnerPersonId: null } satisfies RunnerChoice
      })

      return BotRunners.of({ pick })
    }),
  )
}
