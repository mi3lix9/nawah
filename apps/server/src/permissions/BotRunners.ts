import {
  isOutsideMember,
  CAPABILITY_BOT_RECIPES,
  Forbidden,
  Invalid,
  levelAtLeast,
  NotFound,
  type BotId,
  type BotRunner,
  type ConnectorId,
  type ModelSelection,
  type PersonId,
  type RunsOn,
  type RuntimeMode,
  type T3ProjectId,
} from "@nawah/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef, withinCap } from "../config/ownerSettings.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { now } from "../util.ts"
import { BotAccess } from "./BotAccess.ts"

/** What a runner's computer needs for a turn: the person's own choices (SPEC permissions §D "Where it runs"). */
export interface RunnerSetup {
  /** null: the Bot's own folder. */
  readonly t3ProjectId: T3ProjectId | null
  readonly model: ModelSelection | null
  readonly runtimeMode: RuntimeMode
}

/** The computer a turn runs on. */
export interface RunnerChoice {
  readonly connectorId: ConnectorId
  /** Whose computer it is when it isn't the owner's; null means the Bot's owner. Stored as `bot_turns.runner_person_id`. */
  readonly runnerPersonId: PersonId | null
  /** The person's choices on their own computer; null for the owner's. */
  readonly runner: RunnerSetup | null
}

/** `runsOn: "user"` and the asker has no runner online. The turn doesn't start; the message names what to do. */
export class RunnerRequired extends Schema.TaggedError<RunnerRequired>()("RunnerRequired", {
  message: Schema.String,
}) {}

export interface RunnerInput {
  readonly connectorId: ConnectorId
  readonly projectId: T3ProjectId | null
  readonly model: ModelSelection | null
  readonly runtimeMode: RuntimeMode
}

interface RunnerRow {
  readonly botId: string
  readonly connectorId: string
  readonly t3ProjectId: string | null
  readonly t3ProjectName: string | null
  readonly model: ModelSelection | null
  readonly runtimeMode: RuntimeMode
  readonly createdAt: number
}

/**
 * Picks the computer a Bot's turn runs on, and keeps each person's runner (part D, SPEC permissions §D).
 * 1. The owner's turns run on the owner's computer.
 * 2. Otherwise, with `runsOn` ≠ `owner`, on the asker's runner when its computer is online. Failing that,
 *    `user-then-owner` runs on the owner's computer and `user` refuses the turn (`RunnerRequired`).
 */
export class BotRunners extends Context.Service<
  BotRunners,
  {
    /** `askerId` is the author of the message that starts the turn. NotFound for a Bot that doesn't exist. */
    pick(botId: BotId, askerId: string): Effect.Effect<RunnerChoice, NotFound | RunnerRequired>
    /** My runner for the Bot, or null. */
    mine(me: PersonId, botId: BotId): Effect.Effect<BotRunner | null, NotFound>
    /** Needs a level of at least `user`, a Bot whose `runsOn` isn't `owner`, and a computer of mine that can run recipes. */
    set(me: PersonId, botId: BotId, input: RunnerInput): Effect.Effect<BotRunner, NotFound | Forbidden | Invalid>
    remove(me: PersonId, botId: BotId): Effect.Effect<void, NotFound>
    /** The people who run the Bot on this computer. */
    peopleOn(botId: BotId, connectorId: ConnectorId): Effect.Effect<Array<PersonId>>
  }
>()("@nawah/server/permissions/BotRunners") {
  static readonly layer = Layer.effect(
    BotRunners,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { rules } = yield* OwnerSettingsRef
      const registry = yield* ConnectorRegistry
      const connectors = yield* ConnectorService
      const access = yield* BotAccess

      const botOf = Effect.fnUntraced(function* (botId: BotId) {
        const [bot] = yield* sql<{ ownerId: string; connectorId: string; runsOn: RunsOn }>`
          SELECT owner_id, connector_id, runs_on FROM bots WHERE id = ${botId}`.pipe(Effect.orDie)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        return bot
      })

      const toRunner = (r: RunnerRow) =>
        registry.isOnline(r.connectorId as ConnectorId).pipe(
          Effect.map((online): BotRunner => ({
            botId: r.botId as BotId,
            connectorId: r.connectorId as ConnectorId,
            t3ProjectId: r.t3ProjectId as T3ProjectId | null,
            t3ProjectName: r.t3ProjectName,
            model: r.model,
            runtimeMode: r.runtimeMode,
            online,
            createdAt: r.createdAt,
          })),
        )

      const COLUMNS = sql`bot_id, connector_id, t3_project_id, t3_project_name, model, runtime_mode, created_at`

      const pick = Effect.fn("BotRunners.pick")(function* (botId: BotId, askerId: string) {
        const bot = yield* botOf(botId)
        const owners = {
          connectorId: bot.connectorId as ConnectorId,
          runnerPersonId: null,
          runner: null,
        } satisfies RunnerChoice
        // An outside person (through a Connection) has no computer: the owner's runs it.
        if (askerId === bot.ownerId || bot.runsOn === "owner" || isOutsideMember(askerId)) return owners
        const [runner] = yield* sql<RunnerRow>`
          SELECT ${COLUMNS} FROM bot_runners WHERE bot_id = ${botId} AND person_id = ${askerId}`.pipe(Effect.orDie)
        if (runner && (yield* registry.isOnline(runner.connectorId as ConnectorId)))
          return {
            connectorId: runner.connectorId as ConnectorId,
            runnerPersonId: askerId as PersonId,
            runner: {
              t3ProjectId: runner.t3ProjectId as T3ProjectId | null,
              model: runner.model,
              runtimeMode: runner.runtimeMode,
            },
          } satisfies RunnerChoice
        if (bot.runsOn === "user-then-owner") return owners
        return yield* new RunnerRequired({ message: "Set up this Bot on your computer to use it" })
      })

      const mine = Effect.fn("BotRunners.mine")(function* (me: PersonId, botId: BotId) {
        yield* botOf(botId)
        const [row] = yield* sql<RunnerRow>`
          SELECT ${COLUMNS} FROM bot_runners WHERE bot_id = ${botId} AND person_id = ${me}`.pipe(Effect.orDie)
        return row ? yield* toRunner(row) : null
      })

      const set = Effect.fn("BotRunners.set")(function* (me: PersonId, botId: BotId, input: RunnerInput) {
        const bot = yield* botOf(botId)
        yield* withinCap(rules, input.runtimeMode)
        if (me === bot.ownerId) return yield* new Invalid({ message: "Your own Bot runs on your own computer already" })
        if (bot.runsOn === "owner") return yield* new Invalid({ message: "This Bot runs only on its owner's computer" })
        // Anyone who may use the Bot, here or in a Bot Chat of their own, may run it.
        const levels = yield* Effect.forEach(["member", "chat"] as const, (place) => access.levelOf(botId, me, place))
        if (!levels.some((l) => levelAtLeast(l, "user")))
          return yield* new Forbidden({ message: "You can't use this Bot" })

        const [connector] = yield* sql<{
          ownerId: string
          revokedAt: number | null
          capabilities: ReadonlyArray<string>
        }>`
          SELECT owner_id, revoked_at, capabilities FROM connectors WHERE id = ${input.connectorId}`.pipe(Effect.orDie)
        if (!connector || connector.revokedAt !== null)
          return yield* new NotFound({ what: "connector", id: input.connectorId })
        if (connector.ownerId !== me) return yield* new Forbidden({ message: "This computer isn't yours" })
        if (!connector.capabilities.includes(CAPABILITY_BOT_RECIPES))
          return yield* new Invalid({ message: "Update nawah-connector on this computer" })

        // The project's name comes from the computer itself, live: the client can't invent one.
        let projectName: string | null = null
        if (input.projectId !== null) {
          const projects = yield* connectors.projects(me, input.connectorId)
          const project = projects.find((p) => p.id === input.projectId)
          if (!project) return yield* new Invalid({ message: "That computer has no such project" })
          projectName = project.name
        }
        const t = yield* now
        const [row] = yield* sql<RunnerRow>`
          INSERT INTO bot_runners (bot_id, person_id, connector_id, t3_project_id, t3_project_name, model, runtime_mode, created_at)
          VALUES (${botId}, ${me}, ${input.connectorId}, ${input.projectId}, ${projectName},
                  ${input.model === null ? null : JSON.stringify(input.model)}::jsonb, ${input.runtimeMode}, ${t})
          ON CONFLICT (bot_id, person_id) DO UPDATE SET connector_id = EXCLUDED.connector_id,
            t3_project_id = EXCLUDED.t3_project_id, t3_project_name = EXCLUDED.t3_project_name,
            model = EXCLUDED.model, runtime_mode = EXCLUDED.runtime_mode
          RETURNING ${COLUMNS}`.pipe(Effect.orDie)
        return yield* toRunner(row!)
      })

      const remove = Effect.fn("BotRunners.remove")(function* (me: PersonId, botId: BotId) {
        yield* botOf(botId)
        yield* sql`DELETE FROM bot_runners WHERE bot_id = ${botId} AND person_id = ${me}`.pipe(Effect.orDie)
      })

      const peopleOn = Effect.fn("BotRunners.peopleOn")(function* (botId: BotId, connectorId: ConnectorId) {
        const rows = yield* sql<{ personId: string }>`
          SELECT person_id FROM bot_runners WHERE bot_id = ${botId} AND connector_id = ${connectorId}`.pipe(
          Effect.orDie,
        )
        return rows.map((r) => r.personId as PersonId)
      })

      return BotRunners.of({ pick, mine, set, remove, peopleOn })
    }),
  )
}
