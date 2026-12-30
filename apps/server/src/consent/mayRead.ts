import type { SqlClient } from "effect/sql"
import type { Fragment } from "effect/sql/Statement"
import { Effect } from "effect"
import { notWithheld } from "../reports/withheld.ts"

type Sql = SqlClient.SqlClient

/**
 * Of a message `m`: its author lets this Bot, and the AI company behind it, read what they write there
 * (`bot_may_read`, migration 0073; specs/bot-consent/SPEC.md §1), and no report hides it. Every query whose text goes to a Bot asks it.
 */
export const mayReadMessage = (sql: Sql, botId: string | Fragment) =>
  sql`(bot_may_read(${botId}, m.author_id, m.conversation_id) AND ${notWithheld(sql, sql`m.id`, sql`m.author_id`, botId)})`

/** The same for one author in one conversation. */
export const mayRead = (sql: Sql, botId: string, authorId: string, conversationId: string) =>
  sql<{ ok: boolean }>`SELECT bot_may_read(${botId}, ${authorId}, ${conversationId}) AS ok`.pipe(
    Effect.map((rows) => rows[0]?.ok === true),
    Effect.orDie,
  )

/** The Bots among `botIds` that may not read what this author writes there. */
export const refusedBots = (sql: Sql, botIds: ReadonlyArray<string>, authorId: string, conversationId: string) =>
  botIds.length === 0
    ? Effect.succeed([])
    : sql<{ id: string }>`
        SELECT id FROM bots WHERE ${sql.in("id", botIds)} AND NOT bot_may_read(id, ${authorId}, ${conversationId})`.pipe(
        Effect.map((rows) => rows.map((r) => r.id)),
        Effect.orDie,
      )

/**
 * No turn goes on in the T3 threads these Bots have outside Bot Chats: a T3 thread goes to the AI company whole with every
 * turn, and it holds words of people who don't agree to that (any more). The next turn starts one with what it may read.
 */
export const endT3Threads = (sql: Sql, bots: Fragment, conversations: Fragment = sql`TRUE`) =>
  sql`
    UPDATE bot_turns t SET moved_away = true FROM conversations c
    WHERE c.id = t.conversation_id AND c.kind <> 'bot-chat' AND t.state <> 'queued' AND NOT t.moved_away
      AND t.t3_thread_id IS NOT NULL AND t.bot_id IN (${bots}) AND ${conversations}`.pipe(Effect.orDie, Effect.asVoid)
