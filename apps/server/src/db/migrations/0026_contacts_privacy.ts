import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Contacts, privacy and blocking (specs/permissions/SPEC.md §B).
 * - `contacts`: one-way; `name` is my own name for them.
 * - `privacy_rules`: a missing row means the default (everybody). `allow` and `deny` are PersonId arrays.
 * - `blocks`: who I blocked.
 * - `people.read_receipts` (default on) and `people.last_seen_at` (set when the Presence entity goes offline).
 * - `messages.forwarded_name`: the original author's name on a forwarded copy whose link to the profile their
 *   "Forwards" privacy hid (`forwarded_from` is then null).
 */
export const contactsPrivacy = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE contacts (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      contact_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      name text CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 60),
      created_at double precision NOT NULL,
      PRIMARY KEY (person_id, contact_id),
      CHECK (person_id <> contact_id)
    )`
  // "Is the viewer in this person's Contacts" asks (person_id, contact_id) and is the primary key; this is the other way.
  yield* sql`CREATE INDEX contacts_contact ON contacts (contact_id)`
  yield* sql`
    CREATE TABLE privacy_rules (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      key text NOT NULL CHECK (key IN ('lastSeen', 'photo', 'messages', 'groupAdds', 'search', 'forwards')),
      base text NOT NULL CHECK (base IN ('everybody', 'contacts', 'nobody')),
      allow jsonb NOT NULL DEFAULT '[]',
      deny jsonb NOT NULL DEFAULT '[]',
      PRIMARY KEY (person_id, key)
    )`
  yield* sql`
    CREATE TABLE blocks (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      blocked_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      created_at double precision NOT NULL,
      PRIMARY KEY (person_id, blocked_id),
      CHECK (person_id <> blocked_id)
    )`
  yield* sql`CREATE INDEX blocks_blocked ON blocks (blocked_id)`
  yield* sql`CREATE INDEX blocks_person_recent ON blocks (person_id, created_at DESC)`
  yield* sql`ALTER TABLE people ADD COLUMN read_receipts boolean NOT NULL DEFAULT true, ADD COLUMN last_seen_at double precision`
  yield* sql`ALTER TABLE messages ADD COLUMN forwarded_name text`
})
