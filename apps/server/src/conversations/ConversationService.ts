import {
  Forbidden,
  GROUP_EVENT_REF,
  Invalid,
  NotFound,
  type BotId,
  type Conversation,
  type ConversationId,
  type ConversationMembers,
  type GroupId,
  type HomeRow,
  type NotifyLevel,
  type PersonId,
  type Receipt,
  type RoomId,
  type RoomNotify,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { channelsOff, OwnerSettingsRef } from "../config/ownerSettings.ts"
import { loadBots } from "../bots/rows.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "../messages/rows.ts"
import { accessToConversation } from "../channels/shared.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { asMember, dedupe, newId, now } from "../util.ts"

export interface ConversationRow {
  readonly id: string
  readonly kind: string
  readonly roomId: string | null
  readonly groupId: string | null
  readonly botId: string | null
  readonly channelId: string | null
  readonly lastSeq: number
  readonly lastMainSeq: number
  readonly lastMessageAt: number | null
  readonly createdAt: number
}

export const CONVERSATION_COLUMNS =
  "c.id, c.kind, c.room_id, c.group_id, c.bot_id, c.channel_id, c.last_seq, c.last_main_seq, c.last_message_at, c.created_at"

export const toConversation = (r: ConversationRow): Conversation => ({
  id: r.id as ConversationId,
  kind: r.kind as Conversation["kind"],
  roomId: r.roomId as RoomId | null,
  groupId: r.groupId as GroupId | null,
  botId: r.botId as BotId | null,
  channelId: r.channelId as Conversation["channelId"],
  createdAt: r.createdAt,
})

export const MEMBER_CAP = 500

/** A mute that is still running at `at`; an expired one reads as not muted. */
export const activeMute = (mutedUntil: number | null, at: number): number | null =>
  mutedUntil !== null && mutedUntil > at ? mutedUntil : null

/**
 * How many of the newest covered messages are searched for authors to tell when a mark moves. Only recent
 * authors have a check still on screen, and a first mark from 0 on a huge conversation must not scan it all.
 */
export const AUTHOR_SCAN = 1000

/** A mark change that is committed, ready to be told to the authors it covers. */
export interface MarksMoved {
  readonly receipt: Receipt
  readonly range: { readonly from: number; readonly to: number } | null
}

export class ConversationService extends Context.Service<
  ConversationService,
  {
    /** The conversation, when the member is a participant. NotFound if it doesn't exist or its Group is hidden, Forbidden if not a participant. */
    require(
      conversationId: ConversationId,
      memberId: string,
    ): Effect.Effect<{ conversation: ConversationRow; lastReadSeq: number }, NotFound | Forbidden>
    /** Everyone who sees events of this conversation; nobody while its Group is hidden. */
    participantPersons(conversationId: ConversationId): Effect.Effect<Array<PersonId>>
    /** `viewer` sees each person as they may: their own names for Contacts, no hidden photos, presence as allowed. */
    membersOf(memberIds: ReadonlyArray<string>, viewer: PersonId): Effect.Effect<ConversationMembers>
    get(
      me: PersonId,
      conversationId: ConversationId,
    ): Effect.Effect<
      { conversation: Conversation; members: ConversationMembers; lastReadSeq: number; receipts: Array<Receipt> },
      NotFound | Forbidden
    >
    home(me: PersonId): Effect.Effect<Array<HomeRow>>
    /** The home row of one conversation for one person, if they are in it and it is not a room. */
    conversationRow(me: PersonId, conversationId: ConversationId): Effect.Effect<HomeRow | null>
    /** The home row of one Group for one person, if they are in it. */
    groupRow(me: PersonId, groupId: GroupId): Effect.Effect<HomeRow | null>
    /** The home row that shows this conversation to `me`: its own, or for a Room its Group's. */
    rowOf(me: PersonId, conversationId: ConversationId): Effect.Effect<HomeRow | null>
    /** `groupRow` for several Groups of one person, in one query. The Groups they aren't in are left out. */
    groupRows(me: PersonId, groupIds: ReadonlyArray<GroupId>): Effect.Effect<Array<HomeRow>>
    /** `invited`: `me` came with the other's personal invite link, which stands for their "Who can message me". */
    openChat(
      me: PersonId,
      other: PersonId,
      invited?: boolean,
    ): Effect.Effect<Conversation, NotFound | Invalid | Forbidden>
    /** The 1:1 between a person and a Bot, created on first use. The caller has checked the person may open it. */
    openBotChat(me: PersonId, botId: BotId): Effect.Effect<Conversation>
    markRead(me: PersonId, conversationId: ConversationId, seq: number): Effect.Effect<void, NotFound | Forbidden>
    /** My app has these conversations' messages up to each seq. Conversations I'm not in are skipped. */
    markDelivered(
      me: PersonId,
      marks: ReadonlyArray<{ conversationId: ConversationId; seq: number }>,
    ): Effect.Effect<void>
    /**
     * My app is up to date with every conversation I'm in (every room of every Group): one statement, and the
     * authors of the newly covered messages are told. `memberId` may be a Bot's (its computer came online).
     */
    markAllDelivered(memberId: string): Effect.Effect<void>
    /**
     * Moves a member's (person or Bot) marks forward, clamped to the last seq, and tells the people who wrote
     * the messages it newly covers. Null when the member is not in the conversation.
     */
    advance(
      memberId: string,
      conversationId: ConversationId,
      marks: { readSeq?: number; deliveredSeq?: number },
    ): Effect.Effect<Receipt | null>
    /** The first half of `advance`: the marks and the log, in a transaction (it joins the caller's). Tell with `announce` after the commit. */
    moveMarks(
      memberId: string,
      conversationId: ConversationId,
      marks: { readSeq?: number; deliveredSeq?: number },
    ): Effect.Effect<MarksMoved | null>
    /** The second half: tells the authors of the messages newly covered. Nothing for a mark that didn't move. */
    announce(conversationId: ConversationId, moved: MarksMoved): Effect.Effect<void>
  }
>()("@nawah/server/conversations/ConversationService") {
  static readonly layer = Layer.effect(
    ConversationService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const { rules } = yield* OwnerSettingsRef
      const people = yield* PeopleService
      const privacy = yield* Privacy
      const events = yield* LiveEvents

      const require_ = Effect.fn("ConversationService.require")(function* (
        conversationId: ConversationId,
        memberId: string,
      ) {
        const [row] = yield* sql<ConversationRow & { lastReadSeq: number | null }>`
          SELECT ${sql.unsafe(CONVERSATION_COLUMNS)}, p.last_read_seq
          FROM conversations c LEFT JOIN participants p ON p.conversation_id = c.id AND p.member_id = ${memberId}
          WHERE c.id = ${conversationId} AND ${workspace.groupShown(sql`c.group_id`)}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "conversation", id: conversationId })
        if (row.kind === "channel" && !rules.channels) return yield* channelsOff
        if (row.lastReadSeq === null) {
          // A channel can be read without being in it: a public one, or through a Group it is linked into.
          if (
            row.kind === "channel" &&
            (yield* accessToConversation(sql, conversationId, memberId).pipe(Effect.orDie))?.canRead
          )
            return { conversation: row as ConversationRow, lastReadSeq: 0 }
          return yield* new Forbidden({ message: "Not a member of this conversation" })
        }
        return { conversation: row as ConversationRow, lastReadSeq: row.lastReadSeq }
      })

      const participantPersons = Effect.fn("ConversationService.participantPersons")(function* (
        conversationId: ConversationId,
      ) {
        const rows = yield* sql<{ memberId: string }>`
          SELECT member_id FROM participants WHERE conversation_id = ${conversationId} AND member_id LIKE 'p\\_%'
            AND ${workspace.conversationShown(sql`${conversationId}`)}`
        return rows.map((r) => r.memberId as PersonId)
      }, Effect.orDie)

      const membersOf = Effect.fn("ConversationService.membersOf")(function* (
        memberIds: ReadonlyArray<string>,
        viewer: PersonId,
      ) {
        const ids = dedupe(memberIds)
        const [persons, bots] = yield* Effect.all([
          people.withStatus(ids.filter((m) => m.startsWith("p_")) as Array<PersonId>, viewer),
          loadBots(
            sql,
            ids.filter((m) => m.startsWith("b_")),
            viewer,
          ).pipe(Effect.orDie),
        ])
        return { people: persons, bots, guests: [], former: [] } satisfies ConversationMembers
      })

      /** Bots that answered in each conversation as guests and are not members, the first 20 by id per conversation. */
      const guestsOf = Effect.fn("ConversationService.guestsOf")(function* (
        conversationIds: ReadonlyArray<string>,
        viewer: PersonId,
      ) {
        if (conversationIds.length === 0) return new Map<string, ConversationMembers["guests"]>()
        const rows = yield* sql<{ conversationId: string; botId: string }>`
          SELECT conversation_id, bot_id FROM (
            SELECT g.conversation_id, g.bot_id, row_number() OVER (PARTITION BY g.conversation_id ORDER BY g.bot_id) AS n
            FROM (SELECT DISTINCT t.conversation_id, t.bot_id FROM bot_turns t
                  WHERE t.guest AND ${sql.in("t.conversation_id", conversationIds)}
                    AND NOT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = t.conversation_id AND p.member_id = t.bot_id)) g
          ) x WHERE n <= 20 ORDER BY conversation_id, bot_id`.pipe(Effect.orDie)
        const bots = yield* loadBots(
          sql,
          rows.map((r) => r.botId),
          viewer,
        ).pipe(Effect.orDie)
        const byConversation = new Map<string, ConversationMembers["guests"][number][]>()
        for (const r of rows) {
          const b = bots.find((x) => x.bot.id === r.botId)
          if (b) byConversation.set(r.conversationId, [...(byConversation.get(r.conversationId) ?? []), b])
        }
        return byConversation
      })

      /** People who wrote here and are no longer in it (left or removed), the latest 50 to write. */
      const formerOf = Effect.fn("ConversationService.formerOf")(function* (
        conversationId: ConversationId,
        viewer: PersonId,
      ) {
        const rows = yield* sql<{ authorId: string }>`
          SELECT m.author_id FROM messages m
          WHERE m.conversation_id = ${conversationId} AND m.author_id LIKE 'p\\_%'
            AND NOT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = m.conversation_id AND p.member_id = m.author_id)
          GROUP BY m.author_id ORDER BY max(m.seq) DESC LIMIT 50`.pipe(Effect.orDie)
        return yield* people.withStatus(
          rows.map((r) => r.authorId as PersonId),
          viewer,
        )
      })

      const get = Effect.fn("ConversationService.get")(function* (me: PersonId, conversationId: ConversationId) {
        const { conversation, lastReadSeq } = yield* require_(conversationId, me)
        // A channel's people never see each other: its admins see the admins, everyone else nobody.
        const channelAdmin =
          conversation.kind === "channel"
            ? ((yield* accessToConversation(sql, conversationId, me).pipe(Effect.orDie))?.admin ?? false)
            : null
        const rows = yield* sql<{
          memberId: string
          lastReadSeq: number
          lastDeliveredSeq: number
          readReceipts: boolean | null
        }>`
          SELECT p.member_id, p.last_read_seq, p.last_delivered_seq, pe.read_receipts
          FROM participants p LEFT JOIN people pe ON pe.id = p.member_id
          WHERE p.conversation_id = ${conversationId}
            ${channelAdmin === null ? sql`` : channelAdmin ? sql`AND p.member_id IN (SELECT cm.member_id FROM channel_members cm WHERE cm.channel_id = ${conversation.channelId} AND cm.role IN ('owner', 'admin'))` : sql`AND p.member_id = ${me}`}
          ORDER BY p.member_id LIMIT ${MEMBER_CAP}`.pipe(Effect.orDie)
        // Read receipts work both ways: with mine off I see nobody's reads, and someone with theirs off shows none.
        const myReceipts = rows.find((r) => r.memberId === me)?.readReceipts !== false
        return {
          conversation: toConversation(conversation),
          members: {
            ...(yield* membersOf(
              rows.map((r) => r.memberId),
              me,
            )),
            guests: (yield* guestsOf([conversationId], me)).get(conversationId) ?? [],
            former: channelAdmin === null ? yield* formerOf(conversationId, me) : [],
          },
          lastReadSeq,
          receipts: rows
            .filter((r) => r.memberId !== me && channelAdmin !== false)
            .map((r) => ({
              memberId: asMember(r.memberId),
              deliveredSeq: r.lastDeliveredSeq,
              readSeq: myReceipts && r.readReceipts !== false ? r.lastReadSeq : 0,
            })),
        }
      })

      /** The home row of each Group `me` is in (only `groupIds` when given): one row each, the badge is the number of unread rooms. */
      const groupHomeRows = Effect.fn("ConversationService.groupHomeRows")(function* (
        me: PersonId,
        groupIds: ReadonlyArray<GroupId> | null,
      ) {
        const out: Array<{ at: number; row: HomeRow }> = []
        const at = yield* now
        if (groupIds !== null && groupIds.length === 0) return out
        const groupFilter = groupIds ? sql`AND ${sql.in("g.id", groupIds)}` : sql``
        const groups = yield* sql<{
          id: string
          name: string
          ownerId: string
          photoUpdatedAt: number | null
          createdAt: number
          rooms: number
          unreadRooms: number
          mentioned: boolean
          singleConversationId: string | null
          lastActivityAt: number
          mutedUntil: number | null
          level: NotifyLevel
          badgeRooms: number
          roomNotify: ReadonlyArray<RoomNotify>
        }>`
          SELECT g.id, g.name, g.owner_id, g.photo_updated_at, g.created_at,
                 count(*)::int AS rooms,
                 (count(*) FILTER (WHERE c.last_main_seq > p.last_read_seq))::int AS unread_rooms,
                 COALESCE(bool_or(p.last_mention_seq > p.last_read_seq), false) AS mentioned,
                 min(c.id) AS single_conversation_id,
                 GREATEST(g.created_at, COALESCE(max(c.last_message_at), 0)) AS last_activity_at,
                 cm.muted_until, COALESCE(gl.level, 'all') AS level,
                 (count(*) FILTER (WHERE NOT COALESCE(rm.muted_until > ${at}, false)
                   AND CASE COALESCE(rl.level, gl.level, 'all') WHEN 'all' THEN c.last_main_seq > p.last_read_seq
                     WHEN 'mentions' THEN p.last_mention_seq > p.last_read_seq ELSE false END))::int AS badge_rooms,
                 COALESCE(jsonb_agg(jsonb_build_object('conversationId', c.id, 'level', rl.level,
                     'mutedUntil', CASE WHEN rm.muted_until > ${at} THEN rm.muted_until END) ORDER BY r.position, c.id)
                   FILTER (WHERE rl.level IS NOT NULL OR rm.muted_until > ${at}), '[]') AS room_notify
          FROM group_members gm
          JOIN groups g ON g.id = gm.group_id
          LEFT JOIN chat_mutes cm ON cm.person_id = gm.member_id AND cm.group_id = g.id
          JOIN rooms r ON r.group_id = g.id
          JOIN conversations c ON c.id = r.conversation_id
          JOIN participants p ON p.conversation_id = c.id AND p.member_id = gm.member_id
          LEFT JOIN chat_levels gl ON gl.person_id = gm.member_id AND gl.group_id = g.id
          LEFT JOIN chat_levels rl ON rl.person_id = gm.member_id AND rl.conversation_id = c.id
          LEFT JOIN chat_mutes rm ON rm.person_id = gm.member_id AND rm.conversation_id = c.id
          WHERE gm.member_id = ${me} AND ${workspace.groupShown(sql`g.id`)} ${groupFilter}
          GROUP BY g.id, cm.muted_until, gl.level ORDER BY last_activity_at DESC LIMIT 200`
        for (const g of groups) {
          out.push({
            at: g.lastActivityAt,
            row: {
              type: "group",
              group: {
                id: g.id as GroupId,
                name: g.name,
                ownerId: g.ownerId as PersonId,
                photoUpdatedAt: g.photoUpdatedAt,
                createdAt: g.createdAt,
              },
              unreadRooms: g.unreadRooms,
              mentioned: g.mentioned,
              singleRoomConversationId: g.rooms === 1 ? (g.singleConversationId as ConversationId) : null,
              lastActivityAt: g.lastActivityAt,
              mutedUntil: activeMute(g.mutedUntil, at),
              level: g.level,
              badgeRooms: g.badgeRooms,
              roomNotify: g.roomNotify,
            },
          })
        }
        return out
      }, Effect.orDie)

      /** Home rows for one person; `only` limits it to one conversation (for live row updates). */
      const homeRows = Effect.fn("ConversationService.homeRows")(function* (
        me: PersonId,
        only: ConversationId | null,
        onlyGroup: GroupId | null = null,
      ) {
        const filter = only ? sql`AND c.id = ${only}` : onlyGroup ? sql`AND false` : sql``
        const at = yield* now
        const convs = yield* sql<
          ConversationRow & {
            lastReadSeq: number
            lastMentionSeq: number
            mutedUntil: number | null
            level: NotifyLevel
          }
        >`
          SELECT ${sql.unsafe(CONVERSATION_COLUMNS)}, p.last_read_seq, p.last_mention_seq, cm.muted_until,
                 COALESCE(cl.level, 'all') AS level
          FROM participants p JOIN conversations c ON c.id = p.conversation_id
          LEFT JOIN chat_mutes cm ON cm.person_id = p.member_id AND cm.conversation_id = c.id
          LEFT JOIN chat_levels cl ON cl.person_id = p.member_id AND cl.conversation_id = c.id
          WHERE p.member_id = ${me} AND c.kind NOT IN ('room', 'channel') ${filter}
          ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT 200`
        const ids = convs.map((c) => c.id)
        const last =
          ids.length === 0
            ? []
            : yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM conversations c
          CROSS JOIN LATERAL (
            SELECT * FROM messages x WHERE x.conversation_id = c.id AND (x.thread_root_id IS NULL OR x.also_sent_to_room)
              AND (x.deleted_at IS NULL OR x.reply_count > 0)
            ORDER BY x.seq DESC LIMIT 1
          ) m WHERE ${sql.in("c.id", ids)}`
        const lastMessages = new Map(
          (yield* loadMessages(sql, last, me)).map((m) => [
            m.conversationId as string,
            // The list shows a page by its title; the source stays out of it.
            m.kind === "bot-html" ? { ...m, body: m.ref ?? "", pageImages: [] } : m,
          ]),
        )
        // Chats show the other person, bot-chats the Bot.
        const others =
          ids.length === 0
            ? []
            : yield* sql<{ conversationId: string; memberId: string }>`
          SELECT p.conversation_id, p.member_id FROM participants p JOIN conversations c ON c.id = p.conversation_id
          WHERE ${sql.in("p.conversation_id", ids)} AND c.kind IN ('chat', 'bot-chat') AND p.member_id <> ${me}`
        const members = yield* membersOf(
          others.map((o) => o.memberId),
          me,
        )
        const guests = yield* guestsOf(
          convs.filter((c) => c.kind === "chat").map((c) => c.id),
          me,
        )
        const memberById = new Map<string, ConversationMembers>()
        for (const o of others) {
          const m = memberById.get(o.conversationId) ?? {
            people: [],
            bots: [],
            guests: guests.get(o.conversationId) ?? [],
            former: [],
          }
          memberById.set(o.conversationId, {
            people: [...m.people, ...members.people.filter((p) => p.person.id === o.memberId)],
            bots: [...m.bots, ...members.bots.filter((b) => b.bot.id === o.memberId)],
            guests: m.guests,
            former: m.former,
          })
        }
        const rows: Array<{ at: number; row: HomeRow }> = convs.map((c) => ({
          at: c.lastMessageAt ?? c.createdAt,
          row: {
            type: "conversation",
            conversation: toConversation(c),
            members: memberById.get(c.id) ?? { people: [], bots: [], guests: [], former: [] },
            lastMessage: lastMessages.get(c.id) ?? null,
            unread: c.lastMainSeq > c.lastReadSeq,
            mentioned: c.lastMentionSeq > c.lastReadSeq,
            mutedUntil: activeMute(c.mutedUntil, at),
            level: c.level,
          },
        }))

        // Groups: one row each; the badge is the number of unread rooms (prototype decision 5).
        if (only === null && onlyGroup === null) rows.push(...(yield* groupHomeRows(me, null)))
        else if (onlyGroup !== null) rows.push(...(yield* groupHomeRows(me, [onlyGroup])))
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

      const openChat = Effect.fn("ConversationService.openChat")(function* (
        me: PersonId,
        other: PersonId,
        invited = false,
      ) {
        if (me === other) return yield* new Invalid({ message: "You can't chat with yourself" })
        if (!(yield* exists([other]))) return yield* new NotFound({ what: "person", id: other })
        // A block ends it both ways and says nothing about why.
        if (yield* privacy.isBlocked(me, other))
          return yield* new Forbidden({ message: "You can't message this person" })
        const key = [me, other].sort().join(":")
        // A Chat that exists stays open whatever "Who can message me" says; it only stops a new one.
        const [existing] = yield* sql<{ id: string }>`SELECT id FROM conversations WHERE pair_key = ${key}`.pipe(
          Effect.orDie,
        )
        // In a workspace, new Chats are between its members.
        if (!existing && !(yield* workspace.allowed(other)))
          return yield* new Forbidden({ message: "This person isn't in this workspace" })
        if (!existing && !invited && !(yield* privacy.canSee(me, other, "messages"))) {
          const [who] = yield* people.withStatus([other])
          return yield* new Forbidden({
            message: `${who?.person.displayName ?? "This person"} doesn't accept new Chats`,
          })
        }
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
              if (row) {
                yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${row.id}, ${me}), (${row.id}, ${botId})`
                return row.id
              }
              // One that closed when the Bot became a Group's opens again, with its messages, all read.
              const [reopened] = yield* sql<{ id: string }>`
                INSERT INTO participants (conversation_id, member_id, last_read_seq, last_delivered_seq)
                SELECT c.id, m.id, c.last_seq, c.last_seq FROM conversations c, (VALUES (${me}), (${botId})) AS m (id)
                WHERE c.pair_key = ${key} ON CONFLICT DO NOTHING RETURNING conversation_id AS id`
              return reopened?.id ?? null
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

      const moveMarks = Effect.fn("ConversationService.moveMarks")(function* (
        memberId: string,
        conversationId: ConversationId,
        marks: { readSeq?: number; deliveredSeq?: number },
      ) {
        return yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const [old] = yield* sql<{ lastReadSeq: number; lastDeliveredSeq: number; lastSeq: number }>`
                SELECT p.last_read_seq, p.last_delivered_seq, c.last_seq
                FROM participants p JOIN conversations c ON c.id = p.conversation_id
                WHERE p.conversation_id = ${conversationId} AND p.member_id = ${memberId} FOR UPDATE OF p`
              if (!old) return null
              const clamp = (s: number) => Math.min(Math.max(0, Math.floor(s)), old.lastSeq)
              const readSeq = Math.max(old.lastReadSeq, clamp(marks.readSeq ?? 0))
              // Reading a message means having it.
              const deliveredSeq = Math.max(old.lastDeliveredSeq, readSeq, clamp(marks.deliveredSeq ?? 0))
              const readMoved = readSeq > old.lastReadSeq
              const deliveredMoved = deliveredSeq > old.lastDeliveredSeq
              // When everything up to the mark was last seen, also when it didn't move: a Bot reply that finished since
              // then was only seen half-written, and still notifies (specs/bot-summaries/PUSH.md).
              if (marks.readSeq !== undefined && clamp(marks.readSeq) >= old.lastReadSeq)
                yield* sql`UPDATE participants SET read_at = ${yield* now}
                           WHERE conversation_id = ${conversationId} AND member_id = ${memberId}`
              if (readMoved || deliveredMoved) {
                const t = yield* now
                yield* sql`UPDATE participants SET last_read_seq = ${readSeq}, last_delivered_seq = ${deliveredSeq}
                           WHERE conversation_id = ${conversationId} AND member_id = ${memberId}`
                if (deliveredMoved)
                  yield* sql`INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at)
                             VALUES (${conversationId}, ${memberId}, 'delivered', ${deliveredSeq}, ${t})`
                if (readMoved)
                  yield* sql`INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at)
                             VALUES (${conversationId}, ${memberId}, 'read', ${readSeq}, ${t})`
              }
              // The messages newly covered by a mark that moved.
              const from = Math.min(
                readMoved ? old.lastReadSeq : Infinity,
                deliveredMoved ? old.lastDeliveredSeq : Infinity,
              )
              return {
                receipt: { memberId: asMember(memberId), deliveredSeq, readSeq },
                range: readMoved || deliveredMoved ? { from, to: deliveredSeq } : null,
              } satisfies MarksMoved
            }),
          )
          .pipe(Effect.orDie)
      })

      const announce = Effect.fn("ConversationService.announce")(function* (
        conversationId: ConversationId,
        moved: MarksMoved,
      ) {
        if (!moved.range) return
        // Only authors of main-flow messages in that range have a check to update, and only the newest ones matter.
        const authors = yield* sql<{ authorId: string; readReceipts: boolean; moverReceipts: boolean }>`
          SELECT DISTINCT m.author_id, pe.read_receipts,
                 COALESCE((SELECT read_receipts FROM people WHERE id = ${moved.receipt.memberId}), true) AS mover_receipts
          FROM messages m JOIN people pe ON pe.id = m.author_id
          WHERE m.conversation_id = ${conversationId}
            AND m.seq > ${Math.max(moved.range.from, moved.range.to - AUTHOR_SCAN)} AND m.seq <= ${moved.range.to}
            AND (m.thread_root_id IS NULL OR m.also_sent_to_room) AND m.author_id LIKE 'p\\_%'
            AND m.ref IS DISTINCT FROM ${GROUP_EVENT_REF} AND m.author_id <> ${moved.receipt.memberId}`.pipe(
          Effect.orDie,
        )
        // Reads show only between two people who both have read receipts on; everyone else sees "delivered" at most.
        const sees = authors.filter((a) => a.readReceipts && a.moverReceipts)
        const blind = authors.filter((a) => !(a.readReceipts && a.moverReceipts))
        yield* events.publish(
          sees.map((a) => a.authorId as PersonId),
          { _tag: "ReceiptChanged", conversationId, receipt: moved.receipt },
        )
        yield* events.publish(
          blind.map((a) => a.authorId as PersonId),
          { _tag: "ReceiptChanged", conversationId, receipt: { ...moved.receipt, readSeq: 0 } },
        )
      })

      const advance = Effect.fn("ConversationService.advance")(function* (
        memberId: string,
        conversationId: ConversationId,
        marks: { readSeq?: number; deliveredSeq?: number },
      ) {
        const moved = yield* moveMarks(memberId, conversationId, marks)
        if (!moved) return null
        yield* announce(conversationId, moved)
        return moved.receipt
      })

      const markAllDelivered = Effect.fn("ConversationService.markAllDelivered")(function* (memberId: string) {
        const t = yield* now
        // One statement: lock the rows that are behind, move them to the conversation's last seq, log it.
        const moved = yield* sql<{ conversationId: string; fromSeq: number; toSeq: number; readSeq: number }>`
          WITH behind AS (
            SELECT p.conversation_id, p.last_delivered_seq AS from_seq, c.last_seq AS to_seq
            FROM participants p JOIN conversations c ON c.id = p.conversation_id
            WHERE p.member_id = ${memberId} AND p.last_delivered_seq < c.last_seq
              AND ${workspace.groupShown(sql`c.group_id`)} FOR UPDATE OF p
          ), moved AS (
            UPDATE participants p SET last_delivered_seq = b.to_seq FROM behind b
            WHERE p.conversation_id = b.conversation_id AND p.member_id = ${memberId}
            RETURNING p.conversation_id, b.from_seq, b.to_seq, p.last_read_seq AS read_seq
          ), logged AS (
            INSERT INTO receipt_log (conversation_id, member_id, kind, seq, at)
            SELECT conversation_id, ${memberId}, 'delivered', to_seq, ${t} FROM moved
          )
          SELECT conversation_id, from_seq, to_seq, read_seq FROM moved`
        yield* Effect.forEach(
          moved,
          (m) =>
            announce(m.conversationId as ConversationId, {
              receipt: { memberId: asMember(memberId), deliveredSeq: m.toSeq, readSeq: m.readSeq },
              range: { from: m.fromSeq, to: m.toSeq },
            }),
          { concurrency: 10, discard: true },
        )
      }, Effect.orDie)

      const markRead = Effect.fn("ConversationService.markRead")(function* (
        me: PersonId,
        conversationId: ConversationId,
        seq: number,
      ) {
        const { conversation } = yield* require_(conversationId, me)
        // A reader without a subscription keeps a read mark all the same (views, "read up to here").
        if (conversation.kind === "channel")
          yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${conversationId}, ${me})
                     ON CONFLICT DO NOTHING`.pipe(Effect.orDie)
        const receipt = yield* advance(me, conversationId, { readSeq: seq })
        // Tell the person's other sessions.
        yield* events.publish([me], {
          _tag: "Read",
          marker: { conversationId, memberId: asMember(me), seq: receipt?.readSeq ?? 0 },
        })
      })

      const markDelivered = Effect.fn("ConversationService.markDelivered")(function* (
        me: PersonId,
        marks: ReadonlyArray<{ conversationId: ConversationId; seq: number }>,
      ) {
        yield* Effect.forEach(marks, (m) => advance(me, m.conversationId, { deliveredSeq: m.seq }), { discard: true })
      })

      return ConversationService.of({
        require: require_,
        participantPersons,
        membersOf,
        get,
        home: (me) => homeRows(me, null),
        conversationRow: (me, conversationId) =>
          homeRows(me, conversationId).pipe(Effect.map((rows) => rows[0] ?? null)),
        groupRow: (me, groupId) => groupHomeRows(me, [groupId]).pipe(Effect.map((rows) => rows[0]?.row ?? null)),
        rowOf: Effect.fn("ConversationService.rowOf")(function* (me, conversationId) {
          const [room] = yield* sql<{ groupId: GroupId }>`
            SELECT group_id FROM conversations WHERE id = ${conversationId} AND group_id IS NOT NULL`.pipe(Effect.orDie)
          if (room) return (yield* groupHomeRows(me, [room.groupId]))[0]?.row ?? null
          return (yield* homeRows(me, conversationId))[0] ?? null
        }),
        groupRows: (me, groupIds) => groupHomeRows(me, groupIds).pipe(Effect.map((rows) => rows.map((r) => r.row))),
        openChat,
        openBotChat,
        markRead,
        markDelivered,
        markAllDelivered,
        advance,
        moveMarks,
        announce,
      })
    }),
  )
}
