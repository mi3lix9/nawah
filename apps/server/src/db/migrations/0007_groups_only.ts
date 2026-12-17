import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { newId } from "../../util.ts"

/**
 * Group chats become Groups with one room, `general`. The conversation keeps its id, so messages, read markers,
 * mentions, threads and Bot turns stay where they are. Groups also get a photo timestamp.
 */
export const groupsOnly = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`ALTER TABLE groups ADD COLUMN photo_updated_at double precision`

  // A group chat with no person left has nobody to own it: it goes, with its messages.
  yield* sql`DELETE FROM conversations c WHERE c.kind = 'group-chat'
             AND NOT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id LIKE 'p\\_%')`
  const chats = yield* sql<{ id: string }>`SELECT id FROM conversations WHERE kind = 'group-chat'`
  for (const { id } of chats) {
    const groupId = newId("g")
    const roomId = newId("r")
    // Participants have no join time, and person ids are UUID v7: the smallest is the earliest account.
    const owner = sql`(SELECT min(member_id) FROM participants WHERE conversation_id = ${id} AND member_id LIKE 'p\\_%')`
    yield* sql`
      INSERT INTO groups (id, name, owner_id, created_at)
      SELECT ${groupId},
             COALESCE(c.title, (SELECT left(string_agg(a.display_name, ', ' ORDER BY a.display_name), 80)
                                FROM participants p JOIN accounts a ON a.id = p.member_id
                                WHERE p.conversation_id = c.id AND a.kind = 'person')),
             ${owner}, c.created_at
      FROM conversations c WHERE c.id = ${id}`
    yield* sql`UPDATE conversations SET kind = 'room', room_id = ${roomId}, group_id = ${groupId} WHERE id = ${id}`
    yield* sql`INSERT INTO rooms (id, group_id, conversation_id, name, position) VALUES (${roomId}, ${groupId}, ${id}, 'general', 1)`
    yield* sql`
      INSERT INTO group_members (group_id, member_id, role, joined_at)
      SELECT ${groupId}, p.member_id,
             CASE WHEN p.member_id = ${owner} THEN 'owner' WHEN p.member_id LIKE 'p\\_%' THEN 'admin' ELSE 'member' END,
             c.created_at
      FROM participants p JOIN conversations c ON c.id = p.conversation_id WHERE p.conversation_id = ${id}`
  }

  yield* sql`ALTER TABLE conversations DROP CONSTRAINT conversations_kind_check`
  yield* sql`ALTER TABLE conversations ADD CONSTRAINT conversations_kind_check CHECK (kind IN ('chat', 'room', 'bot-chat'))`
  yield* sql`ALTER TABLE conversations DROP COLUMN title`
})
