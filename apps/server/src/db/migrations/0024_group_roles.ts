import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * What `@everyone` holds in every existing Group: what a member could do before roles (SPEC permissions §A "Flags").
 * The bitfield of CreateInvites, ViewRoom, SendMessages, SendInThreads, CreateThreads, AttachMedia, CreatePolls, React,
 * UseBots and AddBots; a test pins it to `toBits(EVERYONE_DEFAULT)`. Written out here because a migration is frozen
 * in time: a later change to the defaults must not change what this one did.
 */
export const EVERYONE_BITS_0024 = 452496
/** The Administrator bit (0). */
const ADMINISTRATOR_BITS_0024 = 1

/**
 * Group roles. Every Group gets `@everyone` (position 0, today's member rights) and `Admin` (position 1,
 * Administrator), and every `admin` member holds Admin. `group_members.role` stays, as a label derived from the roles.
 * Role ids are made in SQL here (`gen_random_uuid`, v4); nothing sorts roles by id.
 */
export const groupRoles = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE group_roles (
      id text PRIMARY KEY,
      group_id text NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
      name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 32),
      color text,
      position integer NOT NULL CHECK (position >= 0),
      permissions bigint NOT NULL DEFAULT 0,
      mentionable boolean NOT NULL DEFAULT false,
      hoist boolean NOT NULL DEFAULT false,
      everyone boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL,
      -- Deferred, so a reorder can move several roles in one statement.
      CONSTRAINT group_roles_position UNIQUE (group_id, position) DEFERRABLE INITIALLY DEFERRED
    )`
  yield* sql`CREATE UNIQUE INDEX group_roles_everyone ON group_roles (group_id) WHERE everyone`
  yield* sql`
    CREATE TABLE group_member_roles (
      group_id text NOT NULL,
      member_id text NOT NULL,
      role_id text NOT NULL REFERENCES group_roles (id) ON DELETE CASCADE,
      PRIMARY KEY (group_id, member_id, role_id),
      FOREIGN KEY (group_id, member_id) REFERENCES group_members (group_id, member_id) ON DELETE CASCADE
    )`
  yield* sql`CREATE INDEX group_member_roles_role ON group_member_roles (role_id)`

  yield* sql`
    INSERT INTO group_roles (id, group_id, name, position, permissions, everyone, created_at)
    SELECT 'ro_' || gen_random_uuid(), g.id, '@everyone', 0, ${EVERYONE_BITS_0024}, true, g.created_at FROM groups g`
  yield* sql`
    INSERT INTO group_roles (id, group_id, name, position, permissions, everyone, created_at)
    SELECT 'ro_' || gen_random_uuid(), g.id, 'Admin', 1, ${ADMINISTRATOR_BITS_0024}, false, g.created_at FROM groups g`
  yield* sql`
    INSERT INTO group_member_roles (group_id, member_id, role_id)
    SELECT gm.group_id, gm.member_id, r.id
    FROM group_members gm JOIN group_roles r ON r.group_id = gm.group_id AND r.position = 1
    WHERE gm.role = 'admin'`
})
