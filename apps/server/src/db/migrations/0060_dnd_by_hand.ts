import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Do not disturb that I turned on by hand outlasts the status rules (specs/status-rules, "Who wins").
 * - `manual_dnd_by_hand`: it is mine, not a rule's that I only wrote another text over.
 * - `manual_text_over`: the rules took the text over, and only Do not disturb still holds.
 */
export const dndByHand = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    ALTER TABLE person_rules
      ADD COLUMN manual_dnd_by_hand boolean NOT NULL DEFAULT false,
      ADD COLUMN manual_text_over boolean NOT NULL DEFAULT false`
  // One with an end was set by hand: rules set none.
  yield* sql`UPDATE person_rules SET manual_dnd_by_hand = true WHERE manual_dnd AND manual_dnd_until IS NOT NULL`
})
