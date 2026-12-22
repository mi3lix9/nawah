import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Six-digit codes sent by email (specs/server-owner/SPEC.md §6). A row outlives its code for an hour, so the codes an
 * address got in that hour can be counted; `expires_at` 0 is a code that was used or replaced.
 */
export const emailCodes = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE email_codes (
      id text PRIMARY KEY,
      email text NOT NULL,
      purpose text NOT NULL CHECK (purpose IN ('sign-up', 'reset')),
      code_hash text NOT NULL,
      tries integer NOT NULL DEFAULT 0,
      created_at double precision NOT NULL,
      expires_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX email_codes_email ON email_codes (email, created_at)`
})
