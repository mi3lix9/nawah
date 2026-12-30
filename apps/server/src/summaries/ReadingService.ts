import {
  READING_PAUSE_MINUTES,
  ReadingDraft,
  type BotId,
  type ConversationId,
  type GroupId,
  type PersonId,
  type ReadingId,
  type ReadingItemDraft,
} from "@nawah/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { mayReadMessage } from "../consent/mayRead.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { newId, now } from "../util.ts"
import { holdMessages, messagesFor } from "./messages.ts"
import { plainLine } from "./plain.ts"
import { buildAgainPrompt, buildReadingPrompt, type PromptItem } from "./prompt.ts"
import { OPEN_ITEM_MS, SUMMARY_CAPABILITIES, readerJoins, said, type SummaryStart } from "./shared.ts"
import { SummaryChanges } from "./SummaryChanges.ts"
import { SummarySettings } from "./SummarySettings.ts"

const PAUSE_MS = READING_PAUSE_MINUTES * 60_000
const DAY_MS = 86_400_000
/** After a reading that failed, the room is left alone this long: each try uses the owner's plan. */
export const RETRY_MS = 60 * 60_000
/** Open items a reading gets from the ones before it, the newest. */
const MAX_OPEN = 20
/** Members named in a prompt, whoever wrote lately first. */
const MAX_MEMBERS = 150

/** A reply longer than this is no reading. */
const MAX_REPLY = 100_000

const decodeDraft = Schema.decodeUnknownOption(Schema.fromJsonString(ReadingDraft))

/** The reply as a draft: one JSON object, or one in a ```json fence. Null for anything else, without saying what it was. */
export const parseReply = (reply: string): ReadingDraft | null => {
  const text = reply.trim()
  if (text.length > MAX_REPLY) return null
  const draft = decodeDraft(/^```json[ \t]*\n([\s\S]*)\n```$/.exec(text)?.[1] ?? text)
  return draft._tag === "Some" ? draft.value : null
}

/**
 * Readings (specs/bot-summaries/SPEC.md §2): when a room is due, what the Bot is given, and what is kept of its answer.
 * One reading at a time per room, for everyone in it.
 */
export class ReadingService extends Context.Service<
  ReadingService,
  {
    /** Queues a reading in every room that is due. Answers how many. */
    readonly claimDue: Effect.Effect<number>
    /** What the Bot entity needs to queue the turn; null when the reading is gone or over. */
    queued(id: ReadingId): Effect.Effect<{ conversationId: ConversationId; ownerId: PersonId } | null>
    /** May a turn for it start: the Bot reads this room, isn't paused, and nobody turned that off. */
    mayRun(botId: BotId, id: ReadingId): Effect.Effect<boolean>
    /** The turn starts: its prompt, or null when it may not run any more. */
    begin(botId: BotId, id: ReadingId): Effect.Effect<SummaryStart | null>
    /** The prompt of the second try, in the T3 thread of the first; null when it may not run any more. */
    beginAgain(botId: BotId, id: ReadingId, t3ThreadId: string): Effect.Effect<SummaryStart | null>
    /**
     * The turn's final reply. Checks everything in it and keeps what holds, or ends the reading. "again": it was no
     * `ReadingDraft` and may be asked for once more (`mayRetry`). The reply itself is never stored, sent or logged.
     */
    finish(botId: BotId, id: ReadingId, reply: string, mayRetry: boolean): Effect.Effect<"over" | "again">
    /**
     * The turn ended without a reply. `Failed`: the room is left alone for a while. `Lost`: it was cut short, so the
     * room is due again at once; if it had begun it still counts as one of the day's.
     */
    end(botId: BotId, id: ReadingId, how: "Failed" | "Lost"): Effect.Effect<void>
    /** Deletes what is past `NAWAH_KEEP_MESSAGES_DAYS`, and leftovers nobody can see. */
    readonly prune: Effect.Effect<void>
  }
>()("@nawah/server/summaries/ReadingService") {
  static readonly layer = Layer.effect(
    ReadingService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const settings = yield* SummarySettings
      const registry = yield* ConnectorRegistry
      const workspace = yield* Workspace
      const changes = yield* SummaryChanges
      const { rules } = yield* OwnerSettingsRef

      /** One reading for a due room, unless the Group had its share today or another scheduler was first. */
      const claim = (room: { conversationId: string; groupId: string; botId: string; perDay: number }, t: number) =>
        sql.withTransaction(
          Effect.gen(function* () {
            // Rooms of one Group share the owner's daily limit, so they are counted one at a time.
            yield* sql`SELECT 1 FROM bot_places WHERE bot_id = ${room.botId} AND group_id = ${room.groupId} FOR UPDATE`
            const [today] = yield* sql<{ n: number }>`
              SELECT count(*)::int AS n FROM readings
              WHERE group_id = ${room.groupId} AND bot_id = ${room.botId} AND created_at > ${t - DAY_MS}`
            if ((today?.n ?? 0) >= room.perDay) return 0
            const made = yield* sql`
              INSERT INTO readings (id, conversation_id, group_id, bot_id, state, created_at)
              VALUES (${newId("rd")}, ${room.conversationId}, ${room.groupId}, ${room.botId}, 'queued', ${t})
              ON CONFLICT DO NOTHING RETURNING id`
            return made.length
          }),
        )

      const claimDue = Effect.fn("ReadingService.claimDue")(function* () {
        if (!settings.on) return 0
        const t = yield* now
        // The computer is off: no reading, and none waits for it.
        const online = yield* registry.online
        const home = yield* workspace.homeGroupId
        if (online.length === 0 || (rules.mode === "workspace" && home === null)) return 0
        // Every reason not to read a room is asked here: one checked later would let such rooms fill the limit.
        const due = yield* sql<{ conversationId: string; groupId: string; botId: string; perDay: number }>`
          SELECT c.id AS conversation_id, g.id AS group_id, b.id AS bot_id, bp.summaries_per_day AS per_day
          FROM conversations c ${readerJoins(sql)}
            JOIN connectors k ON k.id = b.connector_id AND k.capabilities @> ${SUMMARY_CAPABILITIES}::jsonb
            CROSS JOIN LATERAL (
              SELECT COALESCE(max(x.through_seq), 0) AS seq FROM readings x
              WHERE x.conversation_id = c.id AND x.bot_id = b.id AND x.state = 'published') done
            CROSS JOIN LATERAL (
              SELECT count(*) AS n, max(y.created_at) AS last_at FROM (
                SELECT m.created_at FROM messages m
                WHERE m.conversation_id = c.id AND m.seq > done.seq AND ${said(sql)}
                  AND ${mayReadMessage(sql, sql`b.id`)}
                ORDER BY m.seq DESC LIMIT 500) y) fresh
          WHERE NOT b.paused AND ${sql.in("k.id", online)} AND (${home}::text IS NULL OR g.id = ${home})
            AND (SELECT count(*) FROM readings x WHERE x.group_id = g.id AND x.bot_id = b.id
                   AND x.created_at > ${t - DAY_MS}) < bp.summaries_per_day
            AND c.last_seq > done.seq AND fresh.n >= bp.summaries_min
            AND fresh.last_at <= ${t - PAUSE_MS}
            AND NOT EXISTS (SELECT 1 FROM readings x WHERE x.conversation_id = c.id AND (
              x.state IN ('queued', 'running') OR (x.state = 'failed' AND x.ended_at > ${t - RETRY_MS})))
          ORDER BY fresh.last_at, c.id LIMIT 100`
        let queued = 0
        for (const room of due) queued += yield* claim(room, t)
        return queued
      }, Effect.orDie)

      /** The reading while it is open and its Bot still reads the room. */
      const open = Effect.fnUntraced(function* (botId: BotId, id: ReadingId) {
        const [row] = yield* sql<{ conversationId: ConversationId; groupId: GroupId; ownerId: PersonId }>`
          SELECT rd.conversation_id, rd.group_id, b.owner_id FROM readings rd JOIN bots b ON b.id = rd.bot_id
          WHERE rd.id = ${id} AND rd.bot_id = ${botId} AND rd.state IN ('queued', 'running')`.pipe(Effect.orDie)
        const reader = row ? yield* settings.readerOf(row.conversationId) : null
        return row && reader?.botId === botId ? { ...row, reader } : null
      })

      const queued = Effect.fn("ReadingService.queued")(function* (id: ReadingId) {
        const [row] = yield* sql<{ conversationId: ConversationId; ownerId: PersonId }>`
          SELECT rd.conversation_id, b.owner_id FROM readings rd JOIN bots b ON b.id = rd.bot_id
          WHERE rd.id = ${id} AND rd.state = 'queued'`
        return row ?? null
      }, Effect.orDie)

      const mayRun = Effect.fn("ReadingService.mayRun")(function* (botId: BotId, id: ReadingId) {
        const found = yield* open(botId, id)
        // Paused is asked when a turn starts: a reading under way is let finish, like any other turn.
        return found !== null && !found.reader.paused
      })

      const begin = Effect.fn("ReadingService.begin")(function* (botId: BotId, id: ReadingId) {
        const found = yield* open(botId, id)
        if (!found || found.reader.paused) return null
        const { conversationId, reader } = found
        const t = yield* now
        const [done] = yield* sql<{ seq: number }>`
          SELECT COALESCE(max(through_seq), 0) AS seq FROM readings
          WHERE conversation_id = ${conversationId} AND bot_id = ${botId} AND state = 'published'`
        const since = done?.seq ?? 0
        // The marks first, then the messages: one that changes in between is seen by the trigger.
        const [marks] = yield* sql<{ throughSeq: number }>`
          UPDATE readings rd SET state = 'running', started_at = ${t}, first_seq = 0, from_seq = ${since},
                                 through_seq = c.last_seq, main_seq = c.last_main_seq, source_changed = false
          FROM conversations c WHERE rd.id = ${id} AND rd.state IN ('queued', 'running') AND c.id = rd.conversation_id
          RETURNING rd.through_seq`
        if (!marks) return null
        const messages = yield* messagesFor(sql, botId, conversationId, since, marks.throughSeq)
        if (messages.length === 0) return null
        const items = yield* sql<PromptItem & { firstSeq: number }>`
          SELECT i.id, i.kind, i.title, i.text, i.people, i.due,
                 (SELECT jsonb_agg(m.id ORDER BY m.seq) FROM reading_item_sources s JOIN messages m ON m.id = s.message_id
                  WHERE s.item_id = i.id) AS sources,
                 (SELECT min(m.seq) FROM reading_item_sources s JOIN messages m ON m.id = s.message_id
                  WHERE s.item_id = i.id) AS first_seq
          FROM reading_items i JOIN readings x ON x.id = i.reading_id
          WHERE i.conversation_id = ${conversationId} AND x.bot_id = ${botId} AND x.id <> ${id}
            AND i.settled_at IS NULL AND i.kind IN ('needs', 'coming', 'promise') AND i.created_at > ${t - OPEN_ITEM_MS}
            AND EXISTS (SELECT 1 FROM reading_item_sources s WHERE s.item_id = i.id)
            AND NOT EXISTS (SELECT 1 FROM reading_item_sources s JOIN messages m ON m.id = s.message_id
                            WHERE s.item_id = i.id AND NOT ${mayReadMessage(sql, botId)})
          ORDER BY i.created_at DESC, i.position LIMIT ${MAX_OPEN}`
        const from = messages[0]!.seq
        yield* sql`UPDATE readings SET from_seq = ${from - 1}, first_seq = ${Math.min(from, ...items.map((i) => i.firstSeq))}
                   WHERE id = ${id}`
        const members = yield* sql<{ id: string; name: string }>`
          SELECT p.member_id AS id, a.display_name AS name FROM participants p JOIN accounts a ON a.id = p.member_id
          WHERE p.conversation_id = ${conversationId}
          ORDER BY (SELECT max(m.seq) FROM messages m WHERE m.conversation_id = p.conversation_id
                    AND m.author_id = p.member_id AND m.seq >= ${from}) DESC NULLS LAST, p.member_id LIMIT ${MAX_MEMBERS}`
        return {
          // Always a new T3 thread: what one reading was told never reaches the next.
          t3ThreadId: null,
          title: `Nawah · Reading #${reader.roomName}`,
          text: buildReadingPrompt({
            roomName: reader.roomName,
            groupName: reader.groupName,
            instructions: reader.instructions,
            now: t,
            members,
            open: items.map(({ id, kind, title, text, people, due, sources }) => ({
              id,
              kind,
              title,
              text,
              people,
              due,
              sources,
            })),
            messages,
          }),
        } satisfies SummaryStart
      }, Effect.orDie)

      const beginAgain = Effect.fn("ReadingService.beginAgain")(function* (
        botId: BotId,
        id: ReadingId,
        t3ThreadId: string,
      ) {
        const found = yield* open(botId, id)
        return found && { t3ThreadId, title: `Nawah · Reading #${found.reader.roomName}`, text: buildAgainPrompt() }
      })

      /**
       * Keeps what holds of a draft, all at once. "changed": a message the Bot was given went or changed meanwhile.
       *
       * Its locks are in the order written down in migration 0051.
       */
      const publish = Effect.fnUntraced(function* (botId: BotId, id: ReadingId, draft: ReadingDraft) {
        const found = yield* open(botId, id)
        const line = plainLine(draft.now)
        if (!found || line === "") return "nothing" as const
        const { conversationId } = found
        const t = yield* now
        return yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`SELECT 1 FROM conversations WHERE id = ${conversationId} FOR KEY SHARE`
            const [reading] = yield* sql<{ sourceChanged: boolean }>`
              SELECT source_changed FROM readings WHERE id = ${id} AND state = 'running' FOR UPDATE`
            if (!reading) return "nothing" as const
            // The Bot saw what is gone now, and any item may repeat it, whichever message it names.
            if (reading.sourceChanged) return "changed" as const

            const named = [...new Set(draft.items.flatMap((i) => i.sources))]
            const sources =
              named.length === 0
                ? []
                : yield* sql<{ id: string }>`
                    SELECT m.id FROM messages m JOIN readings rd ON rd.id = ${id}
                    WHERE ${sql.in("m.id", named)} AND m.conversation_id = rd.conversation_id AND ${said(sql)}
                      AND ((m.seq > rd.from_seq AND m.seq <= rd.through_seq) OR EXISTS (
                        SELECT 1 FROM reading_item_sources s JOIN reading_items i ON i.id = s.item_id
                          JOIN readings x ON x.id = i.reading_id
                        WHERE s.message_id = m.id AND i.conversation_id = rd.conversation_id AND x.bot_id = rd.bot_id
                          AND x.id <> rd.id AND i.settled_at IS NULL AND i.created_at > ${t - OPEN_ITEM_MS}))`
            const people = [...new Set(draft.items.flatMap((i) => i.people))]
            const members =
              people.length === 0
                ? []
                : yield* sql<{ memberId: string }>`
                    SELECT member_id FROM participants
                    WHERE conversation_id = ${conversationId} AND ${sql.in("member_id", people)}`
            if (!(yield* holdMessages(sql, sources))) return "changed" as const
            const items = checked(
              draft.items,
              new Set(sources.map((s) => s.id)),
              new Set(members.map((m) => m.memberId)),
            )
            // Everything it named was wrong: its line can't be trusted either.
            if (items.length === 0 && draft.items.length > 0) return "nothing" as const

            if (draft.closes.length > 0)
              yield* sql`
                UPDATE reading_items SET settled_at = ${t}
                WHERE id IN (
                  SELECT id FROM reading_items
                  WHERE ${sql.in("id", draft.closes)} AND conversation_id = ${conversationId} AND reading_id <> ${id}
                    AND settled_at IS NULL
                  FOR UPDATE SKIP LOCKED)`
            yield* sql`UPDATE readings SET state = 'published', ended_at = ${t}, now_line = ${line} WHERE id = ${id}`
            for (const [position, i] of items.entries()) {
              const itemId = newId("ri")
              yield* sql`
                INSERT INTO reading_items (id, reading_id, conversation_id, position, kind, title, text, people, due, created_at)
                VALUES (${itemId}, ${id}, ${conversationId}, ${position}, ${i.kind}, ${i.title}, ${i.text},
                        ${JSON.stringify(i.people)}::jsonb, ${i.due}, ${t})`
              for (const messageId of i.sources)
                yield* sql`INSERT INTO reading_item_sources (item_id, message_id) VALUES (${itemId}, ${messageId})`
            }
            yield* sql`INSERT INTO summary_changes (conversation_id) VALUES (${conversationId})`
            return "published" as const
          }),
        )
      })

      const finish = Effect.fn("ReadingService.finish")(function* (
        botId: BotId,
        id: ReadingId,
        reply: string,
        mayRetry: boolean,
      ) {
        const draft = parseReply(reply)
        if (draft === null) {
          if (mayRetry && (yield* mayRun(botId, id))) return "again" as const
          yield* end(botId, id, "Failed")
          return "over" as const
        }
        const kept = yield* publish(botId, id, draft).pipe(
          // Without the cause: a database error may quote the row, and so the reply.
          Effect.catchCause(() => Effect.logError(`keeping reading ${id} failed`).pipe(Effect.as("nothing" as const))),
        )
        if (kept === "published") yield* changes.drain
        else yield* end(botId, id, kept === "changed" ? "Lost" : "Failed")
        return "over" as const
      })

      const end = Effect.fn("ReadingService.end")(function* (botId: BotId, id: ReadingId, how: "Failed" | "Lost") {
        // Never begun: nothing of the owner's plan was used.
        if (how === "Lost") yield* sql`DELETE FROM readings WHERE id = ${id} AND bot_id = ${botId} AND state = 'queued'`
        yield* sql`
          UPDATE readings SET state = ${how === "Lost" ? "interrupted" : "failed"}, ended_at = ${yield* now}
          WHERE id = ${id} AND bot_id = ${botId} AND state IN ('queued', 'running')`
      }, Effect.orDie)

      const prune = Effect.fn("ReadingService.prune")(function* () {
        const t = yield* now
        if (rules.keepMessagesDays !== null) {
          // The trigger on `messages` takes what names a deleted message; this takes what names none.
          const cutoff = t - rules.keepMessagesDays * DAY_MS
          yield* sql`DELETE FROM readings WHERE created_at < ${cutoff}`
          yield* sql`DELETE FROM private_messages WHERE created_at < ${cutoff}`
        }
        yield* sql`DELETE FROM readings WHERE state IN ('failed', 'interrupted') AND created_at < ${t - 7 * DAY_MS}`
        // A closed one has no text left; it only says since when topics are new.
        yield* sql`DELETE FROM private_messages WHERE closed_at < ${t - OPEN_ITEM_MS}`
      }, Effect.orDie)

      return ReadingService.of({
        claimDue: claimDue(),
        queued,
        mayRun,
        begin,
        beginAgain,
        finish,
        end,
        prune: prune(),
      })
    }),
  )
}

/** The items that hold, with only what holds of each: its sources in this reading, members, plain text. */
const checked = (
  items: ReadonlyArray<ReadingItemDraft>,
  valid: ReadonlySet<string>,
  members: ReadonlySet<string>,
): ReadonlyArray<ReadingItemDraft> =>
  items.flatMap((item) => {
    const sources = [...new Set(item.sources)].filter((s) => valid.has(s))
    const title = plainLine(item.title)
    if (sources.length === 0 || title === "") return []
    return [{ ...item, title, text: plainLine(item.text), people: item.people.filter((p) => members.has(p)), sources }]
  })
