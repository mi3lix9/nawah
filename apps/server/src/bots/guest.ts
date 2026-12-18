import type { SqlClient } from "effect/sql"

/** Guest Bots one message can summon; more are plain text (Telegram's limit). */
export const MAX_GUESTS = 3

/** A condition on the `bots` row aliased `b`: `personId` may summon it as a guest (SPEC §8.2). */
export const guestAllowed = (sql: SqlClient.SqlClient, personId: string) => sql`(
  b.guest_access = 'everyone' OR (b.guest_access = 'groups' AND (b.owner_id = ${personId} OR EXISTS (
    SELECT 1 FROM group_members mine JOIN group_members theirs ON theirs.group_id = mine.group_id
    WHERE mine.member_id = ${personId} AND theirs.member_id = b.owner_id))))`
