import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Notifications on phones, and the relay (specs/bot-summaries/PUSH.md).
 * - `push_devices`: iPhones, and phones behind a relay: `address` is then what the relay calls it, `phone` what it is.
 *   `language`: what the server's own words are in.
 * - `push_relay_phones`: on a relay, the phones other servers may reach. No server and no person: the app's token, a
 *   hash of the address it was given, and counts. `day` and `minute` say what `sent_today` and `sent_minute` count.
 * - `push_relay_days`: how many it sent in all, a UTC day.
 */
export const pushPhones = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    ALTER TABLE push_devices
      DROP CONSTRAINT push_devices_kind_check,
      ADD CONSTRAINT push_devices_kind_check CHECK (kind IN ('web', 'android', 'ios', 'relay')),
      ADD COLUMN phone text CHECK (phone IN ('android', 'ios')),
      ADD COLUMN language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ar')),
      ADD CHECK ((kind = 'relay') = (phone IS NOT NULL))`
  yield* sql`
    CREATE TABLE push_relay_phones (
      address_hash text PRIMARY KEY,
      kind text NOT NULL CHECK (kind IN ('android', 'ios')),
      token text NOT NULL,
      token_hash text NOT NULL UNIQUE,
      language text NOT NULL CHECK (language IN ('en', 'ar')),
      day integer NOT NULL DEFAULT 0,
      sent_today integer NOT NULL DEFAULT 0,
      minute integer NOT NULL DEFAULT 0,
      sent_minute integer NOT NULL DEFAULT 0,
      seen_at double precision NOT NULL
    )`
  yield* sql`CREATE INDEX push_relay_phones_seen ON push_relay_phones (seen_at)`
  yield* sql`CREATE TABLE push_relay_days (day integer PRIMARY KEY, sent integer NOT NULL)`
})
