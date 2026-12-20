import { Effect } from "effect"
import { notYet } from "./notYet.ts"

/** Team runs (specs/bot-platform/SPEC.md §4). */
export const teamHandlers = Effect.succeed({
  "teamRuns.get": notYet,
  "teamRuns.stop": notYet,
  "teamRuns.continue": notYet,
})
