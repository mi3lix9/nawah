import {
  Invalid,
  type AutomationId,
  type BotId,
  type BotKind,
  type ConversationId,
  type GroupId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { now } from "../util.ts"

// Where a Bot may be, by its kind (specs/bot-model/SPEC.md §2). Plain SQL functions, not a service, so the services
// that add and remove members need no new dependency.

type Sql = SqlClient.SqlClient

/**
 * Serializes, for the transaction, everything that decides where a person's Bots may be: adding, removing, switching
 * kind, their owner leaving. Its first statement, before any row lock. `memberId`: the owner, or one of their Bots.
 */
export const lockBots = (sql: Sql, memberId: string) =>
  sql`SELECT pg_advisory_xact_lock(hashtext('bots:' || COALESCE((SELECT owner_id FROM bots WHERE id = ${memberId}), ${memberId})))`

/** Why a Bot can't be added to a Group or a channel; to be asked under `lockBots`. */
export const requireEverywhere = (sql: Sql, botId: string, place: "Group" | "channel") =>
  Effect.gen(function* () {
    const [bot] = yield* sql<{ kind: BotKind }>`SELECT kind FROM bots WHERE id = ${botId}`.pipe(Effect.orDie)
    if (bot?.kind === "me")
      return yield* new Invalid({
        message: `This Bot is only for you. Change where it can be used to add it to a ${place}`,
      })
    if (bot?.kind === "group")
      return yield* new Invalid({
        message: `This Bot belongs to one Group. Change where it can be used to add it to a ${place}`,
      })
  })

/** May a turn of the Bot run in this conversation? For an "everywhere" Bot its access settings decide; never in a deleted Group. */
export const allowedIn = (sql: Sql, botId: BotId, conversationId: ConversationId) =>
  sql<{ ok: boolean }>`
    SELECT (b.kind = 'everywhere' OR (
      EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id = b.id)
      AND CASE b.kind
        WHEN 'me' THEN c.kind = 'bot-chat'
          AND EXISTS (SELECT 1 FROM participants o WHERE o.conversation_id = c.id AND o.member_id = b.owner_id)
        ELSE COALESCE(c.group_id = b.home_group_id, false) END))
      AND NOT EXISTS (SELECT 1 FROM deleted_groups d WHERE d.deleted_group_id = c.group_id) AS ok
    FROM bots b, conversations c WHERE b.id = ${botId} AND c.id = ${conversationId}`.pipe(
    Effect.map((rows) => rows[0]?.ok === true),
    Effect.orDie,
  )

/** A "group" Bot's default room: the Group's oldest one, a chat room first, that it and its owner both see. */
export const defaultRoom = (sql: Sql, botId: BotId) =>
  sql<{ conversationId: ConversationId }>`
    SELECT r.conversation_id FROM bots b
      JOIN rooms r ON r.group_id = b.home_group_id
      JOIN conversations c ON c.id = r.conversation_id
      JOIN participants mine ON mine.conversation_id = c.id AND mine.member_id = b.id
      JOIN participants theirs ON theirs.conversation_id = c.id AND theirs.member_id = b.owner_id
    WHERE b.id = ${botId} ORDER BY r.kind <> 'chat', c.created_at, r.id LIMIT 1`.pipe(
    Effect.map((rows) => rows[0]?.conversationId ?? null),
    Effect.orDie,
  )

/** The Bot's automations that are on, but watch or post where a Bot of this kind isn't. */
export const lostAutomations = (sql: Sql, botId: BotId, kind: BotKind, home: GroupId | null) =>
  kind === "everywhere"
    ? Effect.succeed([])
    : sql<{ id: AutomationId; name: string }>`
        SELECT a.id, a.name FROM automations a
          LEFT JOIN conversations c ON c.id = a.target_json ->> 'conversationId'
          LEFT JOIN connections cn ON cn.id = a.when_json ->> 'connectionId'
        WHERE a.bot_id = ${botId} AND a.enabled AND (${
          kind === "me"
            ? sql`a.when_json ->> '_tag' IN ('event', 'connection')
                  OR (a.target_json ->> '_tag' = 'conversation' AND NOT COALESCE(c.kind = 'bot-chat' AND EXISTS (
                    SELECT 1 FROM participants o JOIN bots b ON b.owner_id = o.member_id
                    WHERE b.id = a.bot_id AND o.conversation_id = c.id), false))`
            : sql`a.target_json ->> '_tag' = 'bot-chat'
                  OR (a.target_json ->> '_tag' = 'conversation' AND c.group_id IS DISTINCT FROM ${home})
                  OR (a.when_json ->> '_tag' = 'event' AND a.when_json ->> 'groupId' <> ${home})
                  OR (a.when_json ->> '_tag' = 'connection' AND cn.group_id IS DISTINCT FROM ${home})`
        })
        ORDER BY a.created_at, a.id`.pipe(Effect.orDie)

/** Turns automations off, and drops their runs that no turn took yet. */
export const pauseAutomations = (sql: Sql, ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    if (ids.length === 0) return
    yield* sql`UPDATE automations SET enabled = false, next_at = NULL WHERE ${sql.in("id", ids)}`
    yield* sql`
      UPDATE automation_runs SET outcome = 'skipped', summary = 'The automation was paused', ended_at = ${yield* now}
      WHERE outcome = 'queued' AND turn_id IS NULL AND ${sql.in("automation_id", ids)}`
  }).pipe(Effect.orDie)

/**
 * `memberId` left the Group: its "group" Bots (their owner left) or itself (it was removed) become "me", with their
 * automations paused. Answers those Bots; the caller takes them out of the Group and `settleBots` them after the commit.
 */
export const sendHome = (sql: Sql, groupId: GroupId, memberId: string) =>
  Effect.gen(function* () {
    const bots = yield* sql<{ id: BotId }>`
      UPDATE bots SET kind = 'me', home_group_id = NULL
      WHERE home_group_id = ${groupId} AND (owner_id = ${memberId} OR id = ${memberId}) RETURNING id`
    const ids = bots.map((b) => b.id)
    if (ids.length === 0) return ids
    const on = yield* sql<{ id: string }>`SELECT id FROM automations WHERE enabled AND ${sql.in("bot_id", ids)}`
    yield* pauseAutomations(
      sql,
      on.map((a) => a.id),
    )
    return ids
  }).pipe(Effect.orDie)
