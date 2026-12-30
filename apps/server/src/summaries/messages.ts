import type { BotId, ConversationId } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { mayReadMessage } from "../consent/mayRead.ts"
import { type ContentRow, textOf } from "../messages/content.ts"
import { fitting, MAX_MESSAGES, type PromptMessage } from "./prompt.ts"
import { said } from "./shared.ts"

/** The newest messages `botId` may read of a conversation after `fromSeq` up to `throughSeq` that fit in a turn, oldest first. */
export const messagesFor = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  botId: BotId,
  conversationId: ConversationId,
  fromSeq: number,
  throughSeq: number,
) {
  const rows = yield* sql<Omit<PromptMessage, "text"> & ContentRow & { readonly body: string }>`
    SELECT m.id, m.seq, m.author_id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.thread_root_id,
           m.thread_title, m.created_at, m.body, m.content, m.poll_closed_at, m.deleted_at
    FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
    WHERE m.conversation_id = ${conversationId} AND m.seq > ${fromSeq} AND m.seq <= ${throughSeq} AND ${said(sql)}
      AND ${mayReadMessage(sql, botId)}
    ORDER BY m.seq DESC LIMIT ${MAX_MESSAGES}`
  const texts = yield* textOf(sql, rows)
  return fitting(
    rows
      .map(({ id, seq, authorId, name, threadRootId, threadTitle, createdAt }): PromptMessage => ({
        id,
        seq,
        authorId,
        name,
        threadRootId,
        threadTitle,
        createdAt,
        text: texts.get(id) ?? "",
      }))
      .reverse(),
  )
})

/**
 * Holds the messages a result names, so none can be deleted for good before the result is saved. Never waits (the lock
 * order in migration 0051): false when one is being deleted right now, and then the result is worth nothing.
 */
export const holdMessages = (sql: SqlClient.SqlClient, messages: ReadonlyArray<{ readonly id: string }>) =>
  messages.length === 0
    ? Effect.succeed(true)
    : sql`SELECT id FROM messages WHERE ${sql.in(
        "id",
        messages.map((m) => m.id),
      )} FOR KEY SHARE SKIP LOCKED`.pipe(Effect.map((held) => held.length === messages.length))
