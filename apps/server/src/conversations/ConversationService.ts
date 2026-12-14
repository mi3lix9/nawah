import {
  Forbidden,
  Invalid,
  NotFound,
  type BotId,
  type Conversation,
  type ConversationId,
  type ConversationMembers,
  type GroupId,
  type HomeRow,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { loadBots } from "../bots/rows.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { asMember, dedupe, newId, nonEmpty, now } from "../util.ts"

export interface ConversationRow {
  readonly id: string
  readonly kind: string
  readonly roomId: string | null
  readonly groupId: string | null
  readonly botId: string | null
  readonly title: string | null
  readonly lastSeq: number
  readonly lastMainSeq: number
  readonly lastMessageAt: number | null
  readonly createdAt: number
}

export const CONVERSATION_COLUMNS =
  "c.id, c.kind, c.room_id, c.group_id, c.bot_id, c.title, c.last_seq, c.last_main_seq, c.last_message_at, c.created_at"

export const toConversation = (r: ConversationRow): Conversation => ({
  id: r.id as ConversationId,
  kind: r.kind as Conversation["kind"],
  roomId: r.roomId as RoomId | null,
  groupId: r.groupId as GroupId | null,
  botId: r.botId as BotId | null,
  title: r.title,
  createdAt: r.createdAt,
})

const MEMBER_CAP = 500

export class ConversationService extends Context.Service<
  ConversationService,
  {
    /** The conversation, when the member is a participant. NotFound if it doesn't exist, Forbidden if not a participant. */
    require(
      conversationId: ConversationId,
      memberId: string,
    ): Effect.Effect<{ conversation: ConversationRow; lastReadSeq: number }, NotFound | Forbidden>
    /** Everyone who sees events of this conversation. */
    participantPersons(conversationId: ConversationId): Effect.Effect<Array<PersonId>>
    membersOf(memberIds: ReadonlyArray<string>): Effect.Effect<ConversationMembers>
    get(
      me: PersonId,
      conversationId: ConversationId,
    ): Effect.Effect<
      { conversation: Conversation; members: ConversationMembers; lastReadSeq: number },
      NotFound | Forbidden
    >
    home(me: PersonId): Effect.Effect<Array<HomeRow>>
    /** The home row of one Group for one person, if they are in it. */
    groupRow(me: PersonId, groupId: GroupId): Effect.Effect<HomeRow | null>
    openChat(me: PersonId, other: PersonId): Effect.Effect<Conversation, NotFound | Invalid>
    /** The 1:1 between a person and a Bot, created on first use. The caller has checked the person may open it. */
    openBotChat(me: PersonId, botId: BotId): Effect.Effect<Conversation>
    createGroupChat(
      me: PersonId,
      personIds: ReadonlyArray<PersonId>,
      title: string | null,
    ): Effect.Effect<Conversation, NotFound | Invalid>
    markRead(me: PersonId, conversationId: ConversationId, seq: number): Effect.Effect<void, NotFound | Forbidden>
  }
>()("@nawah/server/conversations/ConversationService") {
  static readonly layer = Layer.effect(
    ConversationService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService
      const events = yield* LiveEvents

      const require_ = Effect.fn("ConversationService.require")(function* (
        conversationId: ConversationId,
        memberId: string,
      ) {
        const [row] = yield* sql<ConversationRow & { lastReadSeq: number | null }>`
          SELECT ${sql.unsafe(CONVERSATION_COLUMNS)}, p.last_read_seq
          FROM conversations c LEFT JOIN participants p ON p.conversation_id = c.id AND p.member_id = ${memberId}
          WHERE c.id = ${conversationId}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "conversation", id: conversationId })
        if (row.lastReadSeq === null) return yield* new Forbidden({ message: "Not a member of this conversation" })
        return { conversation: row as ConversationRow, lastReadSeq: row.lastReadSeq }
      })

      const participantPersons = Effect.fn("ConversationService.participantPersons")(function* (
        conversationId: ConversationId,
      ) {
        const rows = yield* sql<{ memberId: string }>`
          SELECT member_id FROM participants WHERE conversation_id = ${conversationId} AND member_id LIKE 'p\\_%'`
        return rows.map((r) => r.memberId as PersonId)
      }, Effect.orDie)

      const membersOf = Effect.fn("ConversationService.membersOf")(function* (memberIds: ReadonlyArray<string>) {
        const ids = dedupe(memberIds)
        const [persons, bots] = yield* Effect.all([
          people.withStatus(ids.filter((m) => m.startsWith("p_")) as Array<PersonId>),
          loadBots(
            sql,
            ids.filter((m) => m.startsWith("b_")),
          ).pipe(Effect.orDie),
        ])
        return { people: persons, bots } satisfies ConversationMembers
      })

      const get = Effect.fn("ConversationService.get")(function* (me: PersonId, conversationId: ConversationId) {
        const { conversation, lastReadSeq } = yield* require_(conversationId, me)
        const ids = yield* sql<{ memberId: string }>`
          SELECT member_id FROM participants WHERE conversation_id = ${conversationId} ORDER BY member_id LIMIT ${MEMBER_CAP}`.pipe(
          Effect.orDie,
        )
        return {
          conversation: toConversation(conversation),
          members: yield* membersOf(ids.map((r) => r.memberId)),
          lastReadSeq,
        }
      })

      /** Home rows for one person; `only` limits it to one conversation (for live row updates). */
      const homeRows = Effect.fn("ConversationService.homeRows")(function* (
        me: PersonId,
        only: ConversationId | null,
        onlyGroup: GroupId | null = null,
      ) {
        const filter = only ? sql`AND c.id = ${only}` : onlyGroup ? sql`AND false` : sql``
        const groupFilter = onlyGroup ? sql`AND g.id = ${onlyGroup}` : sql``
        const convs = yield* sql<ConversationRow & { lastReadSeq: number; lastMentionSeq: number }>`
          SELECT ${sql.unsafe(CONVERSATION_COLUMNS)}, p.last_read_seq, p.last_mention_seq
          FROM participants p JOIN conversations c ON c.id = p.conversation_id
          WHERE p.member_id = ${me} AND c.kind <> 'room' ${filter}
          ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT 200`
        const ids = convs.map((c) => c.id)
        const last =
          ids.length === 0
            ? []
            : yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM conversations c
          CROSS JOIN LATERAL (
            SELECT * FROM messages x WHERE x.conversation_id = c.id AND (x.thread_root_id IS NULL OR x.also_sent_to_room)
            ORDER BY x.seq DESC LIMIT 1
          ) m WHERE ${sql.in("c.id", ids)}`
        const lastMessages = new Map((yield* loadMessages(sql, last)).map((m) => [m.conversationId as string, m]))
        // Chats show the other person, bot-chats the Bot; group chats show nobody (SPEC contract).
        const others =
          ids.length === 0
            ? []
            : yield* sql<{ conversationId: string; memberId: string }>`
          SELECT p.conversation_id, p.member_id FROM participants p JOIN conversations c ON c.id = p.conversation_id
          WHERE ${sql.in("p.conversation_id", ids)} AND c.kind IN ('chat', 'bot-chat') AND p.member_id <> ${me}`
        const members = yield* membersOf(others.map((o) => o.memberId))
        const memberById = new Map<string, ConversationMembers>()
        for (const o of others) {
          const m = memberById.get(o.conversationId) ?? { people: [], bots: [] }
          memberById.set(o.conversationId, {
            people: [...m.people, ...members.people.filter((p) => p.person.id === o.memberId)],
            bots: [...m.bots, ...members.bots.filter((b) => b.bot.id === o.memberId)],
          })
        }
        const rows: Array<{ at: number; row: HomeRow }> = convs.map((c) => ({
          at: c.lastMessageAt ?? c.createdAt,
          row: {
            type: "conversation",
            conversation: toConversation(c),
            members: memberById.get(c.id) ?? { people: [], bots: [] },
            lastMessage: lastMessages.get(c.id) ?? null,
            unread: c.lastMainSeq > c.lastReadSeq,
            mentioned: c.lastMentionSeq > c.lastReadSeq,
          },
        }))

        // Groups: one row each; the badge is the number of unread rooms (prototype decision 5).
        if (only === null) {
          const groups = yield* sql<{
            id: string
            name: string
            ownerId: string
            createdAt: number
            rooms: number
            unreadRooms: number
            mentioned: boolean
            singleConversationId: string | null
            lastActivityAt: number
          }>`
            SELECT g.id, g.name, g.owner_id, g.created_at,
                   count(*)::int AS rooms,
                   (count(*) FILTER (WHERE c.last_main_seq > p.last_read_seq))::int AS unread_rooms,
                   COALESCE(bool_or(p.last_mention_seq > p.last_read_seq), false) AS mentioned,
                   min(c.id) AS single_conversation_id,
                   GREATEST(g.created_at, COALESCE(max(c.last_message_at), 0)) AS last_activity_at
            FROM group_members gm
            JOIN groups g ON g.id = gm.group_id
            JOIN rooms r ON r.group_id = g.id
            JOIN conversations c ON c.id = r.conversation_id
            JOIN participants p ON p.conversation_id = c.id AND p.member_id = gm.member_id
            WHERE gm.member_id = ${me} ${groupFilter}
            GROUP BY g.id ORDER BY last_activity_at DESC LIMIT 200`
          for (const g of groups) {
            rows.push({
              at: g.lastActivityAt,
              row: {
                type: "group",
                group: { id: g.id as GroupId, name: g.name, ownerId: g.ownerId as PersonId, createdAt: g.createdAt },
                unreadRooms: g.unreadRooms,
                mentioned: g.mentioned,
                singleRoomConversationId: g.rooms === 1 ? (g.singleConversationId as ConversationId) : null,
                lastActivityAt: g.lastActivityAt,
              },
            })
          }
        }
        return rows.sort((a, b) => b.at - a.at).map((r) => r.row)
      }, Effect.orDie)

      const publishRows = (personIds: ReadonlyArray<PersonId>, conversationId: ConversationId) =>
        Effect.forEach(personIds, (p) =>
          homeRows(p, conversationId).pipe(
            Effect.flatMap(([row]) => (row ? events.publish([p], { _tag: "HomeRowUpserted", row }) : Effect.void)),
          ),
        )

      const exists = Effect.fnUntraced(function* (ids: ReadonlyArray<PersonId>) {
        const rows = yield* sql<{ id: string }>`SELECT id FROM people WHERE ${sql.in("id", ids)}`.pipe(Effect.orDie)
        return rows.length === ids.length
      })

      const openChat = Effect.fn("ConversationService.openChat")(function* (me: PersonId, other: PersonId) {
        if (me === other) return yield* new Invalid({ message: "You can't chat with yourself" })
        if (!(yield* exists([other]))) return yield* new NotFound({ what: "person", id: other })
        const key = [me, other].sort().join(":")
        const t = yield* now
        const created = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const [row] = yield* sql<{ id: string }>`
              INSERT INTO conversations (id, kind, pair_key, created_at) VALUES (${newId("c")}, 'chat', ${key}, ${t})
              ON CONFLICT (pair_key) DO NOTHING RETURNING id`
              if (!row) return null
              yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${row.id}, ${me}), (${row.id}, ${other})`
              return row.id
            }),
          )
          .pipe(Effect.orDie)
        const [row] =
          yield* sql<ConversationRow>`SELECT ${sql.unsafe(CONVERSATION_COLUMNS)} FROM conversations c WHERE c.pair_key = ${key}`.pipe(
            Effect.orDie,
          )
        if (created) yield* publishRows([me, other], created as ConversationId)
        return toConversation(row!)
      })

      const openBotChat = Effect.fn("ConversationService.openBotChat")(function* (me: PersonId, botId: BotId) {
        const key = `${me}:${botId}`
        const t = yield* now
        const created = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const [row] = yield* sql<{ id: string }>`
              INSERT INTO conversations (id, kind, bot_id, pair_key, created_at) VALUES (${newId("c")}, 'bot-chat', ${botId}, ${key}, ${t})
              ON CONFLICT (pair_key) DO NOTHING RETURNING id`
              if (!row) return null
              yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${row.id}, ${me}), (${row.id}, ${botId})`
              return row.id
            }),
          )
          .pipe(Effect.orDie)
        const [row] =
          yield* sql<ConversationRow>`SELECT ${sql.unsafe(CONVERSATION_COLUMNS)} FROM conversations c WHERE c.pair_key = ${key}`.pipe(
            Effect.orDie,
          )
        if (created) yield* publishRows([me], created as ConversationId)
        return toConversation(row!)
      })

      const createGroupChat = Effect.fn("ConversationService.createGroupChat")(function* (
        me: PersonId,
        personIds: ReadonlyArray<PersonId>,
        title: string | null,
      ) {
        const others = dedupe(personIds).filter((p) => p !== me)
        if (others.length < 2) return yield* new Invalid({ message: "A group chat needs at least 3 people" })
        if (others.length > 49) return yield* new Invalid({ message: "A group chat has at most 50 people" })
        if (!(yield* exists(others))) return yield* new NotFound({ what: "person", id: others.join(",") })
        const id = newId("c") as ConversationId
        const t = yield* now
        const all = [me, ...others]
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO conversations (id, kind, title, created_at) VALUES (${id}, 'group-chat', ${title}, ${t})`
              yield* sql`INSERT INTO participants ${sql.insert(nonEmpty(all.map((m) => ({ conversation_id: id, member_id: m }))))}`
            }),
          )
          .pipe(Effect.orDie)
        yield* publishRows(all, id)
        const [row] =
          yield* sql<ConversationRow>`SELECT ${sql.unsafe(CONVERSATION_COLUMNS)} FROM conversations c WHERE c.id = ${id}`.pipe(
            Effect.orDie,
          )
        return toConversation(row!)
      })

      const markRead = Effect.fn("ConversationService.markRead")(function* (
        me: PersonId,
        conversationId: ConversationId,
        seq: number,
      ) {
        yield* require_(conversationId, me)
        const [row] = yield* sql<{ lastReadSeq: number }>`
          UPDATE participants SET last_read_seq = GREATEST(last_read_seq, LEAST(${Math.max(0, Math.floor(seq))}, (SELECT last_seq FROM conversations WHERE id = ${conversationId})))
          WHERE conversation_id = ${conversationId} AND member_id = ${me} RETURNING last_read_seq`.pipe(Effect.orDie)
        // Tell the person's other sessions.
        yield* events.publish([me], {
          _tag: "Read",
          marker: { conversationId, memberId: asMember(me), seq: row!.lastReadSeq },
        })
      })

      return ConversationService.of({
        require: require_,
        participantPersons,
        membersOf,
        get,
        home: (me) => homeRows(me, null),
        groupRow: (me, groupId) => homeRows(me, null, groupId).pipe(Effect.map((rows) => rows[0] ?? null)),
        openChat,
        openBotChat,
        createGroupChat,
        markRead,
      })
    }),
  )
}
