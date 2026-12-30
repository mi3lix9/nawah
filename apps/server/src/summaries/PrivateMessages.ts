import {
  Conflict,
  Forbidden,
  Invalid,
  known,
  NotFound,
  type BotId,
  type ConversationId,
  type GroupId,
  type MessageId,
  type PermissionSet,
  type PersonId,
  type PrivateContent,
  type PrivateMessage,
  type PrivateMessageId,
  type ReadingItem,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { mayRead } from "../consent/mayRead.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { GroupPermissions, inRoom } from "../permissions/GroupPermissions.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { newId, now } from "../util.ts"
import { holdMessages, messagesFor } from "./messages.ts"
import { plainText } from "./plain.ts"
import { buildAskPrompt } from "./prompt.ts"
import { OPEN_ITEM_MS, readerJoins, said, unreadFor, type SummaryStart } from "./shared.ts"
import { SummaryEvents } from "./SummaryEvents.ts"
import { SummarySettings } from "./SummarySettings.ts"

/** A topics message has at most this many lines. */
const MAX_TOPICS = 20
const MAX_ANSWER = 4000
/** What a person asked before is told again to a new T3 thread, this many times back. */
const EARLIER = 3
/** A question the Bot hasn't queued after this long never will be. */
const HAND_OVER_MS = 60_000

/** As stored. Topics keep the items' ids, never their text: an item that goes is gone from here too. */
interface StoredTopics {
  readonly itemIds: ReadonlyArray<string>
  readonly unread: number
}
interface StoredAnswer {
  readonly question: string
  readonly answer: string | null
  readonly failed: boolean
}

interface Row {
  readonly id: PrivateMessageId
  readonly conversationId: ConversationId
  readonly groupId: GroupId
  readonly personId: PersonId
  readonly botId: BotId
  readonly botName: string
  readonly ownerId: PersonId
  readonly ownerName: string
  readonly kind: "topics" | "answer"
  readonly content: StoredTopics | StoredAnswer
  readonly afterSeq: number
  readonly createdAt: number
}

/** A message id as a Bot cites it. */
const CITED = /\[?\b(m_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b\]?/g

/**
 * Messages one person sees (specs/bot-summaries/SPEC.md §1). They live in a table of their own and leave the server only
 * through `shown`, which joins the person's own place in the room: whoever lost it gets nothing, whatever row is left.
 */
export class PrivateMessages extends Context.Service<
  PrivateMessages,
  {
    /** Mine in one conversation, oldest first. Makes or refreshes my "topics" message when enough is unread. */
    list(me: PersonId, conversationId: ConversationId): Effect.Effect<Array<PrivateMessage>, NotFound | Forbidden>
    /**
     * Gone for good, on every device. NotFound for one that isn't mine. Answers the turn still working on it, which the
     * caller stops.
     */
    close(me: PersonId, id: PrivateMessageId): Effect.Effect<{ botId: BotId; turnId: TurnId } | null, NotFound>
    /**
     * Checks that I may ask this Bot here and stores the question, still without an answer. The caller hands it to the
     * Bot (`Bot.PrivateAsk`), or `discard`s it when the Bot can't take it; not one that isn't `fresh`, which is what I
     * asked before with the same `clientId`.
     */
    ask(
      me: PersonId,
      question: {
        readonly conversationId: ConversationId
        readonly botId: BotId
        readonly clientId: string
        readonly text: string
      },
    ): Effect.Effect<
      { readonly message: PrivateMessage; readonly fresh: boolean },
      NotFound | Forbidden | Invalid | Conflict
    >
    discard(id: PrivateMessageId): Effect.Effect<void>
    /** What the Bot entity needs to queue the question's turn; null when it is gone. */
    asked(
      id: PrivateMessageId,
    ): Effect.Effect<{ conversationId: ConversationId; personId: PersonId; groupId: GroupId } | null>
    /** May the Bot still work on it: the person is in the room, at a level that may ask, and follow-ups are on. */
    mayRun(botId: BotId, id: PrivateMessageId): Effect.Effect<boolean>
    /** The turn starts: its prompt, or null when it may not run any more. */
    begin(
      botId: BotId,
      id: PrivateMessageId,
      turn: { readonly id: string; readonly connectorId: string },
    ): Effect.Effect<SummaryStart | null>
    /**
     * The turn ended with this reply (null: with none). The answer, checked and made plain, goes to the person who asked
     * and to nobody else.
     */
    end(botId: BotId, id: PrivateMessageId, reply: string | null): Effect.Effect<void>
    /**
     * Questions no turn is working on, because the server stopped between storing one and handing it to the Bot: who
     * asked is told it failed.
     */
    readonly recover: Effect.Effect<void>
    /** Items of this conversation went: everyone whose topics had them gets what is left. */
    itemsChanged(conversationId: ConversationId): Effect.Effect<void>
  }
>()("@nawah/server/summaries/PrivateMessages") {
  static readonly layer = Layer.effect(
    PrivateMessages,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      const settings = yield* SummarySettings
      const access = yield* BotAccess
      const permissions = yield* GroupPermissions
      const workspace = yield* Workspace
      const events = yield* SummaryEvents

      // ---- reading them ------------------------------------------------------------------------------------

      /** Open rows whose person is still in the room, and whose Bot still reads it. */
      const openRows = Effect.fnUntraced(function* (
        of:
          | { readonly id: PrivateMessageId }
          | { readonly me: PersonId; readonly conversationId: ConversationId }
          | { readonly topicsOf: ConversationId },
      ) {
        if (!settings.on) return []
        const rows = yield* sql<Row>`
          SELECT p.id, p.conversation_id, g.id AS group_id, p.person_id, b.id AS bot_id, ba.display_name AS bot_name,
                 b.owner_id, bo.display_name AS owner_name, p.kind, p.content, p.after_seq, p.created_at
          FROM private_messages p
            JOIN participants mine ON mine.conversation_id = p.conversation_id AND mine.member_id = p.person_id
            JOIN conversations c ON c.id = p.conversation_id ${readerJoins(sql)}
          WHERE p.bot_id = b.id AND p.closed_at IS NULL AND p.kind IN ('topics', 'answer') AND ${
            "id" in of
              ? sql`p.id = ${of.id}`
              : "me" in of
                ? sql`p.person_id = ${of.me} AND p.conversation_id = ${of.conversationId}`
                : sql`p.kind = 'topics' AND p.conversation_id = ${of.topicsOf}`
          }
          ORDER BY p.after_seq, p.created_at, p.id LIMIT 500`
        return yield* Effect.filter(rows, (r) => workspace.shows(r.groupId))
      })

      /** The live items among `ids` as this person gets them; the source to jump to is the first past `afterSeq`. */
      const itemsFor = Effect.fnUntraced(function* (row: Row, ids: ReadonlyArray<string>) {
        if (ids.length === 0) return []
        const found = yield* sql<ReadingItem>`
          SELECT i.id, i.conversation_id, '#' || r.name || ' · ' || g.name AS chat_name, i.kind, i.title, i.text,
                 i.people @> to_jsonb(${row.personId}::text) AS mine, i.due, src.message_id, src.seq, src.thread_root_id,
                 i.created_at
          FROM reading_items i JOIN conversations c ON c.id = i.conversation_id
            JOIN rooms r ON r.conversation_id = c.id JOIN groups g ON g.id = r.group_id
            JOIN LATERAL (
              SELECT m.id AS message_id, m.seq, m.thread_root_id FROM reading_item_sources s JOIN messages m ON m.id = s.message_id
              WHERE s.item_id = i.id AND ${said(sql)}
              ORDER BY m.seq <= ${row.afterSeq}, m.seq LIMIT 1) src ON true
          WHERE i.conversation_id = ${row.conversationId} AND i.settled_at IS NULL AND ${sql.in("i.id", ids)}`
        const byId = new Map(found.map((i) => [i.id as string, i]))
        return ids.flatMap((id) => byId.get(id) ?? [])
      })

      /** "Lina, 08:31" in the person's own time zone when the server knows it, else the name alone. */
      const sourcesFor = Effect.fnUntraced(function* (row: Row) {
        const found = yield* sql<{
          messageId: MessageId
          seq: number
          threadRootId: MessageId | null
          name: string
          createdAt: number
          timeZone: string | null
        }>`
          SELECT m.id AS message_id, m.seq, m.thread_root_id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.created_at,
                 (SELECT time_zone FROM person_rules WHERE person_id = ${row.personId}) AS time_zone
          FROM private_message_sources s JOIN messages m ON m.id = s.message_id
            LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
          WHERE s.private_message_id = ${row.id} AND ${said(sql)} ORDER BY s.position LIMIT 10`
        return found.map(({ messageId, seq, threadRootId, name, createdAt, timeZone }) => ({
          messageId,
          seq,
          threadRootId,
          label: sourceLabel(name, createdAt, timeZone),
        }))
      })

      /** A row as its person gets it; null when nothing is left to show. */
      const shown = Effect.fnUntraced(function* (row: Row) {
        let content: PrivateContent
        if (row.kind === "topics") {
          const { itemIds, unread } = row.content as StoredTopics
          const items = yield* itemsFor(row, itemIds)
          if (items.length === 0) return null
          content = { _tag: "topics", items, unread }
        } else {
          const { question, answer, failed } = row.content as StoredAnswer
          content = { _tag: "answer", question, answer, failed, sources: yield* sourcesFor(row) }
        }
        return {
          id: row.id,
          conversationId: row.conversationId,
          botId: row.botId,
          botName: row.botName,
          ownerId: row.ownerId,
          ownerName: row.ownerName,
          afterSeq: row.afterSeq,
          content,
          createdAt: row.createdAt,
        } satisfies PrivateMessage
      })

      /** Sends one row to its person as it is now. */
      const tell = Effect.fnUntraced(function* (id: PrivateMessageId) {
        const [row] = yield* openRows({ id })
        const message = row ? yield* shown(row) : null
        if (row && message) yield* events.publish(row.personId, { _tag: "PrivateMessageUpserted", message })
        return message
      })

      // ---- topics --------------------------------------------------------------------------------------------

      /** Makes or refreshes the topics message; no AI: the items of the room's readings I haven't read. */
      const makeTopics = Effect.fnUntraced(function* (
        me: PersonId,
        conversationId: ConversationId,
        groupId: GroupId,
        botId: BotId,
        readSeq: number,
      ) {
        const [count] = yield* sql<{ unread: number; due: boolean }>`
          SELECT count(*)::int AS unread,
                 count(*) >= (SELECT summaries_min FROM bot_places WHERE bot_id = ${botId} AND group_id = ${groupId}) AS due
          FROM messages m WHERE m.conversation_id = ${conversationId} AND ${said(sql)} AND ${unreadFor(sql, me, readSeq)}`
        if (!count?.due) return
        const [old] = yield* sql<{ id: PrivateMessageId; content: StoredTopics; closedAt: number | null }>`
          SELECT id, content, closed_at FROM private_messages
          WHERE person_id = ${me} AND conversation_id = ${conversationId} AND kind = 'topics'`
        const t = yield* now
        const items = yield* sql<{ id: string }>`
          SELECT i.id FROM reading_items i JOIN readings rd ON rd.id = i.reading_id
          WHERE i.conversation_id = ${conversationId} AND rd.bot_id = ${botId} AND i.settled_at IS NULL
            AND i.kind <> 'promise' AND i.created_at > ${Math.max(old?.closedAt ?? 0, t - OPEN_ITEM_MS)}
            AND EXISTS (SELECT 1 FROM reading_item_sources s JOIN messages m ON m.id = s.message_id
                        WHERE s.item_id = i.id AND ${said(sql)} AND ${unreadFor(sql, me, readSeq)})
          ORDER BY i.people @> to_jsonb(${me}::text) DESC, i.created_at DESC, i.position LIMIT ${MAX_TOPICS}`
        const itemIds = items.map((i) => i.id)
        if (itemIds.length === 0) return
        const content = JSON.stringify({ itemIds, unread: count.unread } satisfies StoredTopics)
        if (old && old.closedAt === null) {
          // Nothing new: it stays where it was.
          if (itemIds.every((id) => old.content.itemIds.includes(id))) return
          yield* sql`UPDATE private_messages SET content = ${content}::jsonb, after_seq = ${readSeq}
                     WHERE id = ${old.id} AND closed_at IS NULL`
          return yield* tell(old.id)
        }
        // A closed one is gone for good: what came after it is a new message.
        const id = newId("pm") as PrivateMessageId
        yield* sql.withTransaction(
          Effect.gen(function* () {
            if (old) yield* sql`DELETE FROM private_messages WHERE id = ${old.id} AND closed_at IS NOT NULL`
            // The other device was first: its message is mine too.
            yield* sql`
              INSERT INTO private_messages (id, conversation_id, bot_id, person_id, kind, content, after_seq, created_at)
              VALUES (${id}, ${conversationId}, ${botId}, ${me}, 'topics', ${content}::jsonb, ${readSeq}, ${t})
              ON CONFLICT DO NOTHING`
          }),
        )
        yield* tell(id)
      })

      const list = Effect.fn("PrivateMessages.list")(
        function* (me: PersonId, conversationId: ConversationId) {
          const { lastReadSeq } = yield* conversations.require(conversationId, me)
          const reader = yield* settings.readerOf(conversationId)
          if (reader === null) return []
          if ((yield* settings.choices(me, reader.groupId)).topics)
            yield* makeTopics(me, conversationId, reader.groupId, reader.botId, lastReadSeq)
          const rows = yield* openRows({ me, conversationId })
          return (yield* Effect.forEach(rows, shown)).filter((m) => m !== null)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const close = Effect.fn("PrivateMessages.close")(function* (me: PersonId, id: PrivateMessageId) {
        const closed = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // The text goes at once. The row stays: it says since when topics are new, and which T3 thread goes on.
              const rows = yield* sql<{ conversationId: ConversationId }>`
                UPDATE private_messages SET closed_at = ${yield* now}, content = '{}'::jsonb
                WHERE id = ${id} AND person_id = ${me} AND closed_at IS NULL RETURNING conversation_id`
              if (rows.length > 0) yield* sql`DELETE FROM private_message_sources WHERE private_message_id = ${id}`
              return rows[0]
            }),
          )
          .pipe(Effect.orDie)
        if (!closed) return yield* new NotFound({ what: "private message", id })
        yield* events.publish(me, { _tag: "PrivateMessageRemoved", id, conversationId: closed.conversationId })
        const [turn] = yield* sql<{ botId: BotId; turnId: TurnId }>`
          SELECT bot_id, id AS turn_id FROM bot_turns WHERE summary_id = ${id} AND ended_at IS NULL
          ORDER BY id DESC LIMIT 1`.pipe(Effect.orDie)
        return turn ?? null
      })

      const itemsChanged = Effect.fn("PrivateMessages.itemsChanged")(function* (conversationId: ConversationId) {
        for (const row of yield* openRows({ topicsOf: conversationId })) {
          const message = yield* shown(row)
          if (message) yield* events.publish(row.personId, { _tag: "PrivateMessageUpserted", message })
          // Its delete is a change of its own, which tells the person.
          else yield* sql`DELETE FROM private_messages WHERE id = ${row.id}`
        }
      }, Effect.orDie)

      // ---- follow-ups ----------------------------------------------------------------------------------------

      /** What I asked with this `clientId`; null when I didn't, or nothing is left of it. */
      const askedBefore = Effect.fnUntraced(function* (me: PersonId, clientId: string) {
        const [found] = yield* sql<{ id: PrivateMessageId; closed: boolean }>`
          SELECT id, closed_at IS NOT NULL AS closed FROM private_messages
          WHERE person_id = ${me} AND client_id = ${clientId}`
        if (!found) return null
        if (found.closed) return yield* new Conflict({ message: "You closed this question" })
        const [row] = yield* openRows({ id: found.id })
        const message = row ? yield* shown(row) : null
        if (message === null) return yield* new NotFound({ what: "private message", id: found.id })
        return { message, fresh: false }
      })

      const ask = Effect.fn("PrivateMessages.ask")(
        function* (
          me: PersonId,
          { conversationId, botId, clientId, text }: Parameters<PrivateMessages["Service"]["ask"]>[1],
        ) {
          if (!settings.on) return yield* new Forbidden({ message: "Bot summaries are off on this server" })
          const { conversation } = yield* conversations.require(conversationId, me)
          const before = yield* askedBefore(me, clientId)
          if (before !== null) return before
          const reader = yield* settings.readerOf(conversationId)
          if (reader === null) return yield* new Invalid({ message: "No Bot reads this chat for summaries" })
          // Another Bot reads here by now, and its owner can see what it is asked: this question wasn't written to it.
          if (reader.botId !== botId)
            return yield* new Invalid({ message: "Another Bot reads this Group now. Ask your question again" })
          if (!reader.followUps)
            return yield* new Invalid({ message: `${reader.ownerName} turned follow-ups off in this Group` })
          // The same rights as calling the Bot in the room.
          yield* permissions.require(inRoom(reader.roomId), me, "UseBots")
          const level = yield* access.require(reader.botId, me, "member", reader.groupId)
          if (reader.paused && level !== "owner") return yield* new Invalid({ message: `@${reader.handle} is paused` })
          if (!(yield* mayRead(sql, reader.botId, me, conversationId)))
            return yield* new Forbidden(known("bot-consent"))
          const question = text.trim()
          if (question === "") return yield* new Invalid({ message: "Type a question" })
          const id = newId("pm") as PrivateMessageId
          const content = JSON.stringify({ question, answer: null, failed: false } satisfies StoredAnswer)
          const store = sql`
            INSERT INTO private_messages (id, conversation_id, bot_id, person_id, kind, content, after_seq, client_id,
                                          created_at)
            VALUES (${id}, ${conversationId}, ${botId}, ${me}, 'answer', ${content}::jsonb, ${conversation.lastSeq},
                    ${clientId}, ${yield* now})
            ON CONFLICT DO NOTHING RETURNING id`
          // Stored nothing: the same question on another connection was first (this waited for it), so that one is the
          // answer. Only if the Bot didn't take it, and it is gone again, is this one stored after all.
          while ((yield* store).length === 0) {
            const first = yield* askedBefore(me, clientId)
            if (first !== null) return first
          }
          const [row] = yield* openRows({ id })
          const message = row ? yield* shown(row) : null
          if (message === null) return yield* new Forbidden({ message: "Not a member of this conversation" })
          return { message, fresh: true }
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const discard = Effect.fn("PrivateMessages.discard")(function* (id: PrivateMessageId) {
        yield* sql`DELETE FROM private_messages WHERE id = ${id}`
      }, Effect.orDie)

      const asked = Effect.fn("PrivateMessages.asked")(function* (id: PrivateMessageId) {
        const [row] = yield* openRows({ id })
        return row?.kind === "answer"
          ? { conversationId: row.conversationId, personId: row.personId, groupId: row.groupId }
          : null
      }, Effect.orDie)

      const mayRun = Effect.fn("PrivateMessages.mayRun")(function* (botId: BotId, id: PrivateMessageId) {
        const [row] = yield* openRows({ id })
        if (!row || row.botId !== botId) return false
        const reader = yield* settings.readerOf(row.conversationId)
        if (reader?.botId !== botId || !reader.followUps) return false
        if (!(yield* mayRead(sql, botId, row.personId, row.conversationId))) return false
        const level = yield* access
          .levelOf(botId, row.personId, "member", reader.groupId)
          .pipe(Effect.orElseSucceed(() => "none" as const))
        if (level === "none" || level === "blocked" || (level !== "owner" && reader.paused)) return false
        const held = yield* permissions
          .forRoom(reader.roomId, row.personId)
          .pipe(Effect.orElseSucceed((): PermissionSet => []))
        return held.includes("UseBots")
      }, Effect.orDie)

      const begin = Effect.fn("PrivateMessages.begin")(function* (
        botId: BotId,
        id: PrivateMessageId,
        turn: { readonly id: string; readonly connectorId: string },
      ) {
        if (!(yield* mayRun(botId, id))) return null
        const [row] = yield* openRows({ id })
        const reader = row ? yield* settings.readerOf(row.conversationId) : null
        if (!row || reader === null) return null
        const { conversationId, personId } = row
        // The marks first: whatever changes from here on, the trigger notes on this row.
        const [marks] = yield* sql<{ throughSeq: number }>`
          UPDATE private_messages p SET turn_id = ${turn.id}, first_seq = 0, through_seq = c.last_seq, source_changed = false
          FROM conversations c WHERE p.id = ${id} AND c.id = p.conversation_id RETURNING p.through_seq`
        if (!marks) return null
        // A T3 thread of its own for this person, Bot and room: one turn never sees two places. It isn't gone on in once
        // a message it was given changed or went, since it still has the old words. This row knows only of what it was
        // given itself, so it must be the last turn there: a later one saw more, and its row may be gone.
        const [last] = yield* sql<{ t3ThreadId: string; firstSeq: number; throughSeq: number }>`
          SELECT t.t3_thread_id, p.first_seq, p.through_seq FROM private_messages p JOIN bot_turns t ON t.id = p.turn_id
          WHERE p.person_id = ${personId} AND p.bot_id = ${botId} AND p.conversation_id = ${conversationId}
            AND p.kind = 'answer' AND p.id <> ${id} AND NOT p.source_changed AND t.state = 'completed'
            AND t.t3_thread_id IS NOT NULL AND t.connector_id = ${turn.connectorId} AND NOT t.moved_away
            AND EXISTS (SELECT 1 FROM summary_threads s WHERE s.connector_id = t.connector_id
                        AND s.t3_thread_id = t.t3_thread_id AND s.delete_at IS NULL)
            AND NOT EXISTS (SELECT 1 FROM bot_turns later WHERE later.t3_thread_id = t.t3_thread_id AND later.id > t.id)
          ORDER BY p.created_at DESC, p.id DESC LIMIT 1`
        const messages = yield* messagesFor(sql, botId, conversationId, last?.throughSeq ?? 0, marks.throughSeq)
        const earlier = last
          ? []
          : yield* sql<{ question: string; answer: string; firstSeq: number }>`
              SELECT p.content ->> 'question' AS question, p.content ->> 'answer' AS answer, p.first_seq
              FROM private_messages p
              WHERE p.person_id = ${personId} AND p.bot_id = ${botId} AND p.conversation_id = ${conversationId}
                AND p.kind = 'answer' AND p.closed_at IS NULL AND NOT p.source_changed AND p.id <> ${id}
                AND p.content ->> 'answer' IS NOT NULL
              ORDER BY p.created_at DESC, p.id DESC LIMIT ${EARLIER}`
        // Everything this turn is told, by the T3 thread or by the answers told again, not only the new messages.
        const told = last ? [last] : earlier
        yield* sql`
          UPDATE private_messages
          SET first_seq = ${Math.min(messages[0]?.seq ?? marks.throughSeq, ...told.map((e) => e.firstSeq))}
          WHERE id = ${id}`
        const [asker] = yield* sql<{ name: string }>`SELECT display_name AS name FROM accounts WHERE id = ${personId}`
        return {
          t3ThreadId: last?.t3ThreadId ?? null,
          title: `Nawah · A question about #${reader.roomName}`,
          text: buildAskPrompt({
            roomName: reader.roomName,
            groupName: reader.groupName,
            instructions: reader.instructions,
            now: yield* now,
            asker: { id: personId, name: asker?.name ?? "Someone" },
            question: (row.content as StoredAnswer).question,
            earlier: earlier.map(({ question, answer }) => ({ question, answer })).reverse(),
            continued: last !== undefined,
            messages,
          }),
        } satisfies SummaryStart
      }, Effect.orDie)

      /** Keeps the answer; false when there is nobody to tell any more, or what it was made from changed. */
      const keepAnswer = (id: PrivateMessageId, conversationId: ConversationId, reply: string, answer: string) =>
        sql.withTransaction(
          Effect.gen(function* () {
            // The lock order of migration 0051.
            yield* sql`SELECT 1 FROM conversations WHERE id = ${conversationId} FOR KEY SHARE`
            // A message it was given went or changed meanwhile: the answer may still say what it said.
            const saved = yield* sql`
              UPDATE private_messages SET content = content || ${JSON.stringify({ answer, failed: false })}::jsonb
              WHERE id = ${id} AND closed_at IS NULL AND NOT source_changed RETURNING id`
            if (saved.length === 0) return false
            const cited = [...new Set([...reply.matchAll(CITED)].map((m) => m[1]!))].slice(0, 10)
            if (cited.length === 0) return true
            const real = yield* sql<{ id: string }>`
              SELECT m.id FROM messages m JOIN private_messages p ON p.id = ${id}
              WHERE ${sql.in("m.id", cited)} AND m.conversation_id = p.conversation_id
                AND m.seq BETWEEN p.first_seq AND p.through_seq AND ${said(sql)}`
            if (!(yield* holdMessages(sql, real))) return yield* Effect.fail("gone" as const)
            const known = new Set(real.map((r) => r.id))
            for (const [i, messageId] of cited.filter((c) => known.has(c)).entries())
              yield* sql`INSERT INTO private_message_sources (private_message_id, message_id, position)
                         VALUES (${id}, ${messageId}, ${i})`
            return true
          }),
        )

      const end = Effect.fn("PrivateMessages.end")(function* (
        botId: BotId,
        id: PrivateMessageId,
        reply: string | null,
      ) {
        const text = (reply ?? "").slice(0, 20_000)
        const answer = plainText(text.replace(CITED, ""))
          .replace(/ +([.,;:!?،؛؟])/g, "$1")
          .slice(0, MAX_ANSWER)
        const [row] = answer === "" ? [] : yield* openRows({ id })
        const answered =
          row !== undefined &&
          (yield* mayRun(botId, id)) &&
          (yield* keepAnswer(id, row.conversationId, text, answer).pipe(
            // Without the cause: a database error may quote the row, and so the answer.
            Effect.catchCause(() => Effect.logError(`keeping answer ${id} failed`).pipe(Effect.as(false))),
          ))
        if (!answered)
          yield* sql`
            UPDATE private_messages SET content = content || '{"failed": true}'::jsonb
            WHERE id = ${id} AND closed_at IS NULL`
        yield* tell(id)
      }, Effect.orDie)

      const recover = Effect.fn("PrivateMessages.recover")(function* () {
        // `ended_at` is written last, after the answer.
        const lost = yield* sql<{ id: PrivateMessageId }>`
          UPDATE private_messages p SET content = p.content || '{"failed": true}'::jsonb
          WHERE p.kind = 'answer' AND p.closed_at IS NULL AND p.content ->> 'answer' IS NULL
            AND p.content ->> 'failed' = 'false' AND p.created_at < ${(yield* now) - HAND_OVER_MS}
            AND NOT EXISTS (SELECT 1 FROM bot_turns t WHERE t.summary_id = p.id AND t.ended_at IS NULL)
          RETURNING p.id`
        yield* Effect.forEach(lost, ({ id }) => tell(id), { discard: true })
      }, Effect.orDie)

      return PrivateMessages.of({
        list,
        close,
        ask,
        discard,
        asked,
        mayRun,
        begin,
        end,
        recover: recover(),
        itemsChanged,
      })
    }),
  )
}

const sourceLabel = (name: string, at: number, timeZone: string | null): string => {
  if (timeZone === null) return name
  try {
    const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(at)
    return `${name}, ${time}`
  } catch {
    // A zone this runtime doesn't know.
    return name
  }
}
