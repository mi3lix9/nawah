import {
  type ConversationId,
  type ConversationMembers,
  Invalid,
  type MemberId,
  type PersonId,
  RateLimited,
  type SearchCursor,
  type SearchHit,
  type SearchPage,
  searchText,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { topicFilter } from "../channels/shared.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { slidingLimiter } from "../connections/limiter.ts"
import {
  CONVERSATION_COLUMNS,
  ConversationService,
  type ConversationRow,
  toConversation,
} from "../conversations/ConversationService.ts"
import { dedupe, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { notHidden } from "./hides.ts"
import { bodyMatches } from "./bodyMatches.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "./rows.ts"

const MAX_PAGE = 50
/** Enough to search as one types and to page on; one search may read every message of a server without its indexes. */
const SEARCHES = { limit: 60, windowMs: 60_000 }
const NOBODY: ConversationMembers = { people: [], bots: [], guests: [], former: [] }

interface ChannelSeen {
  readonly conversationId: string
  /** Subscribed, public, or linked with every topic: nothing in it is hidden from me. */
  readonly everything: boolean
  /** The topics my Groups' links show. */
  readonly topicIds: ReadonlyArray<string> | null
}

/** Search in every chat I may read now (`messages.searchAll`). */
export class MessageSearch extends Context.Service<
  MessageSearch,
  {
    searchAll(
      me: PersonId,
      query: string,
      before: SearchCursor | null,
      limit: number,
    ): Effect.Effect<SearchPage, Invalid | RateLimited>
  }
>()("@nawah/server/messages/MessageSearch") {
  static readonly layer = Layer.effect(
    MessageSearch,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const conversations = yield* ConversationService
      const { rules } = yield* OwnerSettingsRef
      const searches = slidingLimiter(SEARCHES.limit, SEARCHES.windowMs)

      /**
       * What `ConversationService.require` and a Channel's `accessTo` let me read, asked for every chat at once. A
       * participants row isn't enough in a Channel: whoever once read a public one keeps theirs when it turns private.
       */
      const readable = Effect.fnUntraced(function* (me: PersonId) {
        const chats = yield* sql<{ id: string }>`
          SELECT c.id FROM participants p JOIN conversations c ON c.id = p.conversation_id
          WHERE p.member_id = ${me} AND c.kind <> 'channel' AND ${workspace.groupShown(sql`c.group_id`)}`
        const whole = chats.map((c) => c.id)
        const byTopic = new Map<string, Array<string>>()
        if (rules.channels) {
          const seen = yield* sql<ChannelSeen>`
            SELECT ch.conversation_id, true AS everything, NULL::jsonb AS topic_ids
            FROM channel_members cm JOIN channels ch ON ch.id = cm.channel_id WHERE cm.member_id = ${me}
            UNION ALL
            SELECT ch.conversation_id, ch.visibility = 'public' OR cl.topic_ids IS NULL, cl.topic_ids
            FROM group_members gm JOIN channel_links cl ON cl.group_id = gm.group_id JOIN channels ch ON ch.id = cl.channel_id
            WHERE gm.member_id = ${me}`
          const all = new Set(seen.filter((c) => c.everything).map((c) => c.conversationId))
          whole.push(...all)
          for (const c of seen)
            if (!all.has(c.conversationId))
              byTopic.set(c.conversationId, [...(byTopic.get(c.conversationId) ?? []), ...(c.topicIds ?? [])])
        }
        return { whole, byTopic }
      })

      const searchAll = Effect.fn("MessageSearch.searchAll")(function* (
        me: PersonId,
        query: string,
        before: SearchCursor | null,
        limit: number,
      ) {
        const text = query.trim()
        if (searchText(text).length < 2) return yield* new Invalid({ message: "Type at least 2 characters" })
        const t = yield* now
        if (!searches.hit(me, t)) return yield* new RateLimited({ retryAfterMs: searches.wait(me, t) })
        const { whole, byTopic } = yield* readable(me).pipe(Effect.orDie)
        const size = Math.min(limit, MAX_PAGE)
        const places = [
          sql`m.conversation_id = ANY (${whole}::text[])`,
          ...[...byTopic].map(
            ([id, topics]) => sql`(m.conversation_id = ${id} AND ${topicFilter(sql, { topics: dedupe(topics) })})`,
          ),
        ]
        // The kinds and `deleted_at` are literal SQL, so the planner matches the partial indexes (searchIndexes.ts):
        // it walks messages_newest for a word that is everywhere and takes messages_search_trgm for a rarer one.
        const rows = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m
          WHERE m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply') AND ${bodyMatches(sql, text)}
            AND ${sql.or(places)} AND ${notHidden(sql, me)}
            AND ${before ? sql`(m.created_at, m.id) < (${before.createdAt}::float8, ${before.id}::text)` : sql`TRUE`}
          ORDER BY m.created_at DESC, m.id DESC LIMIT ${size + 1}`.pipe(Effect.orDie)
        const messages = yield* loadMessages(sql, rows.slice(0, size), me).pipe(Effect.orDie)
        if (messages.length === 0) return { hits: [], members: NOBODY, next: null }

        const ids = dedupe(messages.map((m) => m.conversationId as string))
        const found = yield* sql<
          ConversationRow & { title: string | null; groupName: string | null; withId: string | null }
        >`
          SELECT ${sql.unsafe(CONVERSATION_COLUMNS)}, COALESCE(r.name, ch.name) AS title, g.name AS group_name,
            CASE WHEN c.kind IN ('chat', 'bot-chat') THEN
              (SELECT p.member_id FROM participants p WHERE p.conversation_id = c.id AND p.member_id <> ${me} LIMIT 1) END AS with_id
          FROM conversations c LEFT JOIN rooms r ON r.conversation_id = c.id LEFT JOIN groups g ON g.id = c.group_id
            LEFT JOIN channels ch ON ch.id = c.channel_id
          WHERE ${sql.in("c.id", ids)}`.pipe(Effect.orDie)
        const byId = new Map(found.map((c) => [c.id, c]))
        const hits = messages.flatMap((message): Array<SearchHit> => {
          const c = byId.get(message.conversationId as ConversationId)
          return c
            ? [
                {
                  message,
                  conversation: toConversation(c, me),
                  title: c.title,
                  groupName: c.groupName,
                  withId: c.withId as MemberId | null,
                },
              ]
            : []
        })
        // The authors as `loadMessages` shows them: an unsigned post's is its Channel, which names nobody here.
        const members = yield* conversations.membersOf(
          hits.flatMap((h) => [h.message.authorId as string, ...(h.withId ? [h.withId as string] : [])]),
          me,
        )
        const last = messages.at(-1)!
        return { hits, members, next: rows.length > size ? { createdAt: last.createdAt, id: last.id } : null }
      })

      return MessageSearch.of({ searchAll })
    }),
  )
}
