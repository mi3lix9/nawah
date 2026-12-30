import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { dropMessageFiles } from "../media/trash.ts"

/**
 * In a transaction: removes a conversation for good, with its messages, threads, receipts, Bot turns and Approvals
 * (they cascade), what no foreign key takes along, and the files nothing else uses.
 */
export const eraseConversation = Effect.fnUntraced(function* (conversationId: string) {
  const sql = yield* SqlClient.SqlClient
  // First, as a send does: no message with a file lands between here and the commit.
  yield* sql`SELECT 1 FROM conversations WHERE id = ${conversationId} FOR UPDATE`
  yield* dropMessageFiles(sql`m.conversation_id = ${conversationId}`)
  yield* sql`DELETE FROM inbox_items WHERE conversation_id = ${conversationId}`
  yield* sql`
    DELETE FROM email_outbox WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ${conversationId})`
  yield* sql`DELETE FROM conversations WHERE id = ${conversationId}`
})
