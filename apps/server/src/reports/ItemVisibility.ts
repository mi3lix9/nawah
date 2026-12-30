import type { ConversationId, PersonId, ReportKind, StoryId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { audienceOf, channelOfConversation } from "../channels/shared.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { tombstone } from "../messages/hides.ts"
import { publishInConversation } from "../messages/publish.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { StoryService } from "../stories/StoryService.ts"
import { now } from "../util.ts"

export interface Item {
  readonly kind: ReportKind
  readonly id: string
  readonly authorId: string | null
}

/**
 * Hides an item from everyone but its author and shows it again (`withheld`), and tells the apps that have it open. Its
 * author's apps hear nothing: they would know that somebody reported it.
 */
export class ItemVisibility extends Context.Service<
  ItemVisibility,
  {
    /** `by`: `BY_REPORTS`, or the decision that hides it. */
    withhold(item: Item, by: string): Effect.Effect<void>
    release(item: Item, by: string): Effect.Effect<void>
    /** A decision was undone: whoever may see it gets it as it is now, its author too. */
    show(item: Item): Effect.Effect<void>
    /** Takes a message off the apps of `from`. */
    takeFrom(messageId: string, from: ReadonlyArray<PersonId>): Effect.Effect<void>
  }
>()("@nawah/server/reports/ItemVisibility") {
  static readonly layer = Layer.effect(
    ItemVisibility,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
      const conversations = yield* ConversationService
      const channels = yield* ChannelService
      const stories = yield* StoryService

      const rowOf = Effect.fnUntraced(function* (id: string) {
        const [row] = yield* sql<MessageRow>`SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${id}`
        return row ?? null
      }, Effect.orDie)

      const readers = Effect.fnUntraced(function* (row: MessageRow) {
        const channelId = yield* channelOfConversation(sql, row.conversationId)
        return channelId === null
          ? yield* conversations.participantPersons(row.conversationId as ConversationId)
          : (yield* audienceOf(sql, channelId)).people.map((p) => p.person)
      }, Effect.orDie)

      const takeFrom = Effect.fn("ItemVisibility.takeFrom")(function* (id: string, from: ReadonlyArray<PersonId>) {
        const row = yield* rowOf(id)
        if (!row) return
        const others = from.filter((p) => p !== row.authorId)
        // As a stranger to the Channel reads it, so that its author isn't named.
        const [message] = yield* loadMessages(sql, [row], null).pipe(Effect.orDie)
        const mask = row.channelId !== null && row.threadRootId === null ? { authorId: row.channelId as never } : {}
        yield* events.publish(others, {
          _tag: "MessageUpserted",
          message: { ...tombstone(message!, yield* now), ...mask },
        })
      })

      /** What shows words of the message besides itself: replies that quote it, and the lists. */
      const around = Effect.fnUntraced(function* (row: MessageRow, except: string | null) {
        const conversationId = row.conversationId as ConversationId
        const quoting = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.reply_to_id = ${row.id}`
        const people = conversations.participantPersons(conversationId)
        for (const m of yield* loadMessages(sql, quoting))
          yield* publishInConversation(sql, events, conversationId, people, m, except)
        if (row.threadRootId === null || row.alsoSentToRoom) {
          if (row.channelId !== null) yield* channels.changed(conversationId, true, except)
          else
            for (const p of (yield* people).filter((p) => p !== except)) {
              const home = yield* conversations.rowOf(p, conversationId)
              if (home) yield* events.publish([p], { _tag: "HomeRowUpserted", row: home })
            }
        }
      }, Effect.orDie)

      const withhold = Effect.fn("ItemVisibility.withhold")(function* (item: Item, by: string) {
        const seen = item.kind === "story" ? yield* stories.audience(item.id as StoryId) : []
        const first = yield* sql`
          INSERT INTO withheld (item_id, by, author_id) VALUES (${item.id}, ${by}, ${item.authorId})
          ON CONFLICT DO NOTHING RETURNING item_id`.pipe(Effect.orDie)
        if (first.length === 0) return
        if (item.kind === "story") return yield* stories.conceal(item.id as StoryId, seen)
        if (item.kind !== "message") return
        const row = yield* rowOf(item.id)
        if (!row) return
        yield* takeFrom(item.id, yield* readers(row))
        yield* around(row, row.authorId)
      })

      const release = Effect.fn("ItemVisibility.release")(function* (item: Item, by: string) {
        const was = yield* sql`DELETE FROM withheld WHERE item_id = ${item.id} AND by = ${by} RETURNING item_id`.pipe(
          Effect.orDie,
        )
        if (was.length > 0) yield* tell(item, true)
      })

      const tell = Effect.fnUntraced(function* (item: Item, quietly: boolean) {
        if (item.kind === "story") return yield* stories.reveal(item.id as StoryId, quietly)
        if (item.kind !== "message") return
        const row = yield* rowOf(item.id)
        if (!row || row.deletedAt !== null) return
        const except = quietly ? row.authorId : null
        const [message] = yield* loadMessages(sql, [row]).pipe(Effect.orDie)
        const conversationId = row.conversationId as ConversationId
        yield* publishInConversation(
          sql,
          events,
          conversationId,
          conversations.participantPersons(conversationId),
          message!,
          except,
        )
        yield* around(row, except)
      })
      const show = Effect.fn("ItemVisibility.show")((item: Item) => tell(item, false))

      return ItemVisibility.of({ withhold, release, show, takeFrom })
    }),
  )
}
