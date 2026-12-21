import type { AskAccess, BotId, TeamLimits } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** The team keys of `agents.updateBot` (already decoded by the contract); left-out keys stay. */
export interface TeamSettingsPatch {
  readonly role?: string
  readonly askAccess?: AskAccess
  readonly teamLimits?: TeamLimits
}

/**
 * Saves a Bot's role, who may ask it, and the limits of runs it starts (SPEC bot-platform §4). `agents.updateBot`
 * (the automations slice) calls this for those keys after checking the caller owns the Bot. A run already going keeps
 * the limits it started with.
 */
export const updateTeamSettings = Effect.fn("Teams.updateTeamSettings")(function* (
  botId: BotId,
  patch: TeamSettingsPatch,
) {
  const sql = yield* SqlClient.SqlClient
  if (patch.role !== undefined) yield* sql`UPDATE bots SET role = ${patch.role.trim()} WHERE id = ${botId}`
  if (patch.askAccess !== undefined) yield* sql`UPDATE bots SET ask_access = ${patch.askAccess} WHERE id = ${botId}`
  if (patch.teamLimits !== undefined)
    yield* sql`UPDATE bots SET team_limits = ${JSON.stringify(patch.teamLimits)}::jsonb WHERE id = ${botId}`
}, Effect.orDie)
