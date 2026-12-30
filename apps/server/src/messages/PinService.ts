import {
  Forbidden,
  Invalid,
  MAX_PINS,
  NotFound,
  REPLY_EXCERPT,
  type ConversationId,
  type InboxItem,
  type MemberId,
  type MessageId,
  type PersonId,
  type PinnedMessage,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import {
  acceptedFirst,
  CONVERSATION_COLUMNS,
  ConversationService,
  type ConversationRow,
} from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupNotices } from "../groups/GroupNotices.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { requireShown } from "../reports/withheld.ts"
import { asMember, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { contentSummary } from "./content.ts"
import { notHidden } from "./hides.ts"
import { publishPinned } from "./pins.ts"
import { loadMessages, MESSAGE_COLUMNS, type MessageRow } from "./rows.ts"

/** The kinds a pin may point at: what a forward may copy (a person's or a Bot's own words). */
const PINNABLE_KINDS = new Set(["text", "bot-reply"])

type Flow = MessageId | null

export class PinService extends Context.Service<
  PinService,
  {
    /**
     * Pins or unpins a message in its own flow, as `actor` (a person, or a Bot through the MCP tools). Answers the
     * flow's pins as `pinned` would. See `messages.pin` in the contracts for the rules.
     */
    pin(
      actor: PersonId | MemberId,
      messageId: MessageId,
      pinned: boolean,
      forEveryone: boolean,
      notify: boolean,
    ): Effect.Effect<Array<PinnedMessage>, NotFound | Forbidden | Invalid>
    /** The flow's shared pins and my own, newest first. Participants only. */
    pinned(
      me: PersonId | MemberId,
      conversationId: ConversationId,
      threadRootId: Flow,
    ): Effect.Effect<Array<PinnedMessage>, NotFound | Forbidden>
    /** Removes the shared pins I may remove and my own ones. */
    unpinAll(
      me: PersonId | MemberId,
      conversationId: ConversationId,
      threadRootId: Flow,
    ): Effect.Effect<void, NotFound | Forbidden>
  }
>()("@nawah/server/messages/PinService") {
  static readonly layer = Layer.effect(
    PinService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const conversations = yield* ConversationService
      const events = yield* LiveEvents
      const permissions = yield* GroupPermissions
      const inbox = yield* InboxService
      const notices = yield* GroupNotices

      /**
       * The conversation and what `actor` is in it: a participant, or the owner of the Bot in a Bot chat (who may
       * pin there without being a participant of someone else's chat).
       */
      const access = Effect.fnUntraced(function* (actor: string, conversationId: string) {
        const [row] = yield* sql<ConversationRow & { isMember: boolean; botOwnerId: string | null }>`
          SELECT ${sql.unsafe(CONVERSATION_COLUMNS)},
                 EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id = ${actor}) AS is_member,
                 b.owner_id AS bot_owner_id
          FROM conversations c LEFT JOIN bots b ON b.id = c.bot_id
          WHERE c.id = ${conversationId} AND ${workspace.groupShown(sql`c.group_id`)}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "conversation", id: conversationId })
        const ownsBot = row.kind === "bot-chat" && row.botOwnerId === actor
        if (!row.isMember && !ownsBot) return yield* new Forbidden({ message: "Not a member of this conversation" })
        return { conversation: row as ConversationRow, isMember: row.isMember }
      })

      /** May `actor` pin for everyone here, and remove a shared pin? */
      const mayPinShared = Effect.fnUntraced(function* (
        actor: string,
        c: { readonly conversation: ConversationRow; readonly isMember: boolean },
      ) {
        switch (c.conversation.kind) {
          case "chat":
            return c.isMember
          case "bot-chat":
            return true // a participant, or the Bot's owner: `access` let nobody else in
          case "room": {
            if (!c.isMember || c.conversation.roomId === null) return false
            const flags = yield* permissions.forRoom(c.conversation.roomId as RoomId, actor).pipe(Effect.orDie)
            return flags.includes("PinMessages")
          }
          default:
            return false
        }
      })

      const sameFlow = (flow: Flow) => sql`thread_root_id IS NOT DISTINCT FROM ${flow}::text`

      /** The pins `me` sees in a flow: shared ones, plus theirs (a message pinned both ways shows once, shared). */
      const list = Effect.fnUntraced(function* (me: string, conversationId: string, flow: Flow) {
        const rows = yield* sql<MessageRow & { pinnedAt: number; pinnedBy: string; pinMemberId: string | null }>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)}, mp.pinned_at, mp.pinned_by, mp.member_id AS pin_member_id
          FROM message_pins mp JOIN messages m ON m.id = mp.message_id
          WHERE mp.conversation_id = ${conversationId} AND mp.thread_root_id IS NOT DISTINCT FROM ${flow}::text
            AND (mp.member_id IS NULL OR mp.member_id = ${me}) AND m.deleted_at IS NULL AND ${notHidden(sql, me)}
          ORDER BY mp.pinned_at DESC, m.id DESC`.pipe(Effect.orDie)
        const shared = new Set(rows.filter((r) => r.pinMemberId === null).map((r) => r.id))
        const kept = rows.filter((r) => r.pinMemberId === null || !shared.has(r.id))
        const messages = yield* loadMessages(sql, kept, me).pipe(Effect.orDie)
        return kept.map((r, i): PinnedMessage => ({
          message: messages[i]!,
          pinnedAt: r.pinnedAt,
          pinnedBy: r.pinnedBy as MemberId,
          onlyForMe: r.pinMemberId !== null,
        }))
      })

      /**
       * Tells everyone who can see the conversation these messages' shared pin changed (`MessageUpserted`; the
       * message carries `pinnedAt`). A pin for me only publishes nothing: my session gets the list from the RPC.
       */
      const tell = Effect.fnUntraced(function* (
        conversationId: string,
        messageIds: ReadonlyArray<string>,
        actor: string,
      ) {
        if (messageIds.length === 0) return
        const people = yield* conversations.participantPersons(conversationId as ConversationId)
        // The Bot's owner may pin without being a participant: they see the change too.
        const to =
          actor.startsWith("p_") && !people.includes(actor as PersonId) ? [...people, actor as PersonId] : people
        yield* publishPinned(sql, events, to, messageIds)
      })

      const pin = Effect.fn("PinService.pin")(function* (
        actor: string,
        messageId: MessageId,
        pinned: boolean,
        forEveryone: boolean,
        notify: boolean,
      ) {
        const [row] = yield* sql<MessageRow>`
          SELECT ${sql.unsafe(MESSAGE_COLUMNS)} FROM messages m WHERE m.id = ${messageId}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "message", id: messageId })
        const c = yield* access(actor, row.conversationId)
        yield* requireShown(sql, row, actor)
        const conversationId = row.conversationId as ConversationId
        const flow = row.threadRootId as Flow
        const done = () => list(actor, conversationId, flow)

        if (!forEveryone) {
          if (c.conversation.kind !== "chat" || !c.isMember)
            return yield* new Invalid({ message: "A pin for me only is for 1:1 Chats" })
        } else if (!(yield* mayPinShared(actor, c))) {
          return yield* new Forbidden({ message: "You can't pin messages here" })
        }
        if (forEveryone) yield* acceptedFirst(c.conversation, actor)
        const owner = forEveryone ? null : actor

        if (!pinned) {
          const removed = yield* sql`
            DELETE FROM message_pins WHERE message_id = ${messageId} AND member_id IS NOT DISTINCT FROM ${owner}::text
            RETURNING 1`.pipe(Effect.orDie)
          if (removed.length > 0 && owner === null) yield* tell(conversationId, [messageId], actor)
          return yield* done()
        }

        if (row.deletedAt !== null) return yield* new Invalid({ message: "This message was deleted" })
        if (!PINNABLE_KINDS.has(row.kind) || row.streaming)
          return yield* new Invalid({ message: "This message can't be pinned" })

        const t = yield* now
        const key = `pins:${conversationId}:${flow ?? ""}`
        const inserted = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // One pin at a time per flow, so the count and the insert agree.
              yield* sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`
              const [mine] = yield* sql`
                SELECT 1 FROM message_pins WHERE message_id = ${messageId} AND member_id IS NOT DISTINCT FROM ${owner}::text`
              if (mine) return false
              const [{ n }] = (yield* sql<{ n: number }>`
                SELECT count(*)::int AS n FROM message_pins
                WHERE conversation_id = ${conversationId} AND ${sameFlow(flow)} AND member_id IS NOT DISTINCT FROM ${owner}::text`) as [
                { n: number },
              ]
              if (n >= MAX_PINS)
                return yield* new Invalid({ message: `A chat can have ${MAX_PINS} pinned messages at most` })
              yield* sql`
                INSERT INTO message_pins (message_id, conversation_id, thread_root_id, member_id, pinned_by, pinned_at)
                VALUES (${messageId}, ${conversationId}, ${flow}, ${owner}, ${actor}, ${t})`
              return true
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        if (!inserted) return yield* done()

        if (forEveryone) {
          yield* tell(conversationId, [messageId], actor)
          const [message] = yield* loadMessages(sql, [row]).pipe(Effect.orDie)
          const excerpt = (message!.content ? contentSummary(message!.content, row.body) : row.body).slice(
            0,
            REPLY_EXCERPT,
          )
          yield* notices.postIn(conversationId, flow, {
            type: "pinned",
            actor: asMember(actor),
            message: messageId,
            excerpt,
          })
          if (notify && c.conversation.kind === "room") {
            const people = (yield* conversations.participantPersons(conversationId)).filter((p) => p !== actor)
            const items: Array<InboxItem> = yield* inbox.create(
              people.map((personId) => ({
                personId,
                kind: "mention" as const,
                pin: true,
                actorId: asMember(actor),
                conversationId,
                messageId,
                groupId: c.conversation.groupId as never,
                preview: excerpt,
              })),
            )
            for (const item of items) yield* events.publish([item.personId], { _tag: "InboxCreated", item })
          }
        }
        return yield* done()
      })

      const pinned = Effect.fn("PinService.pinned")(function* (me: string, conversationId: ConversationId, flow: Flow) {
        yield* conversations.require(conversationId, me)
        return yield* list(me, conversationId, flow)
      })

      const unpinAll = Effect.fn("PinService.unpinAll")(function* (
        me: string,
        conversationId: ConversationId,
        flow: Flow,
      ) {
        const c = yield* access(me, conversationId)
        const shared = yield* mayPinShared(me, c)
        const removed = yield* sql<{ memberId: string | null; messageId: string }>`
          DELETE FROM message_pins
          WHERE conversation_id = ${conversationId} AND ${sameFlow(flow)}
            AND (member_id = ${me} OR (member_id IS NULL AND ${shared}))
          RETURNING member_id, message_id`.pipe(Effect.orDie)
        yield* tell(
          conversationId,
          removed.filter((r) => r.memberId === null).map((r) => r.messageId),
          me,
        )
      })

      return PinService.of({ pin, pinned, unpinAll })
    }),
  )
}
