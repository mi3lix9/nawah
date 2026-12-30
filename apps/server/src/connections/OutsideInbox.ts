import {
  Invalid,
  MAX_BODY,
  NotFound,
  RateLimited,
  type BotId,
  type ConnectionId,
  type ConversationId,
  type MemberId,
  type Message,
  type MessageId,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { newId, nonEmpty, now } from "../util.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { InboundSettings } from "./InboundSettings.ts"
import { slidingLimiter } from "./limiter.ts"
import { OutsideHooks } from "./OutsideHooks.ts"

/** One message from outside, as an adapter parsed it. */
export interface Inbound {
  /** Who it is at the service, stable: an email address, a Telegram chat id, a webhook `from`, a visitor token hash. */
  readonly externalId: string
  /** What members see as their address ("ann@acme.com", "@ann", "Web visitor"). */
  readonly address: string
  readonly name: string
  /** An email's subject: names a forum Post. */
  readonly subject?: string | null
  readonly text: string
  /** The Thread it belongs to at the service; the first message with a new key starts a Thread. */
  readonly threadKey: string
  /** Keys tried before `threadKey` (an email's In-Reply-To); used only when one names a Thread already. */
  readonly replyToKeys?: ReadonlyArray<string>
  /** More keys that will name this Thread from now on (the email's own Message-ID). */
  readonly aliasKeys?: ReadonlyArray<string>
  /** The service's id for this message: a resend with the same id is the same message. */
  readonly externalMessageId?: string | null
  /** The AI companies they let the room's Bots send their words to, when they were just asked; replaces what they said before. */
  readonly allows?: ReadonlyArray<string>
}

export interface Received {
  readonly contactId: MemberId
  readonly rootMessageId: MessageId
  readonly message: Message
}

const MAX_TITLE = 100

export class OutsideInbox extends Context.Service<
  OutsideInbox,
  {
    /**
     * Stores a message from outside as its contact (`x_…`, made on first contact) in their Thread (made on the first
     * message of a thread key: a Post in a forum room, a top-level message in a chat room), then wakes the room's Bots
     * and calls `OutsideHooks`. Invalid when the Connection is off; RateLimited past the Connection's messages a
     * minute or new contacts an hour (InboundSettings), whichever service it came through.
     */
    receive(connectionId: ConnectionId, inbound: Inbound): Effect.Effect<Received, NotFound | Invalid | RateLimited>
  }
>()("@nawah/server/connections/OutsideInbox") {
  static readonly layer = Layer.effect(
    OutsideInbox,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const connections = yield* ConnectionService
      const conversation = yield* Conversation.client
      const bot = yield* Bot.client
      const hooks = yield* OutsideHooks
      /**
       * Finding or making a contact's Thread is one step at a time, so two messages with a new key can't start two
       * Threads: a Postgres advisory lock per contact, held until the key is remembered, so it holds across replicas.
       */
      const oneAtATime =
        (contactId: string) =>
        <A, E, R>(eff: Effect.Effect<A, E, R>) =>
          sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`SELECT pg_advisory_xact_lock(hashtext(${`outside:${contactId}`}))`
                return yield* eff
              }),
            )
            .pipe(Effect.catchTag("SqlError", Effect.die))
      const settings = yield* InboundSettings
      const MINUTE = 60_000
      const HOUR = 60 * MINUTE
      const perConnection = slidingLimiter(settings.messagesPerMinute, MINUTE)
      const newContacts = slidingLimiter(settings.newContactsPerHour, HOUR)

      const contactFor = Effect.fnUntraced(function* (connectionId: string, inbound: Inbound) {
        const t = yield* now
        const allows = inbound.allows ?? null
        const [row] = yield* sql<{ id: string; name: string }>`
          INSERT INTO outside_contacts (id, connection_id, external_id, address, name, created_at, ai_companies)
          VALUES (${newId("x")}, ${connectionId}, ${inbound.externalId}, ${inbound.address.slice(0, 200)},
                  ${inbound.name.trim().slice(0, 80) || inbound.address.slice(0, 80)}, ${t}, ${allows ?? []}::text[])
          -- Known already: they keep the name and address they first came with.
          ON CONFLICT (connection_id, external_id) DO UPDATE SET external_id = EXCLUDED.external_id,
            ai_companies = CASE WHEN ${allows === null} THEN outside_contacts.ai_companies ELSE EXCLUDED.ai_companies END
          RETURNING id, name`
        return row!
      })

      /**
       * The Thread a key already names for this contact, when its root still stands in `conversationId`. A key is
       * the contact's own: naming someone else's (a webhook `thread`, an email's In-Reply-To) starts a new Thread.
       */
      const existingRoot = Effect.fnUntraced(function* (
        connectionId: string,
        contactId: string,
        keys: ReadonlyArray<string>,
        conversationId: string,
      ) {
        if (keys.length === 0) return null
        const rows = yield* sql<{ key: string; root: string }>`
          SELECT ot.thread_key AS key, ot.root_message_id AS root FROM outside_threads ot JOIN messages m ON m.id = ot.root_message_id
          WHERE ot.connection_id = ${connectionId} AND ot.contact_id = ${contactId} AND ${sql.in("ot.thread_key", keys)}
            AND m.deleted_at IS NULL AND m.conversation_id = ${conversationId}`
        for (const k of keys) {
          const hit = rows.find((r) => r.key === k)
          if (hit) return hit.root as MessageId
        }
        return null
      })

      const remember = (
        connectionId: string,
        keys: ReadonlyArray<string>,
        contactId: string,
        root: string,
        conversationId: string,
      ) =>
        Effect.gen(function* () {
          if (keys.length === 0) return
          const t = yield* now
          yield* sql`
            INSERT INTO outside_threads ${sql.insert(
              nonEmpty(
                keys.map((k) => ({
                  connection_id: connectionId,
                  thread_key: k,
                  contact_id: contactId,
                  root_message_id: root,
                  created_at: t,
                })),
              ),
            )}
            -- A key whose Thread is gone (deleted, or the Connection moved rooms) names the new one from now on.
            ON CONFLICT (connection_id, contact_id, thread_key) DO UPDATE
              SET root_message_id = EXCLUDED.root_message_id, created_at = EXCLUDED.created_at
              WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.id = outside_threads.root_message_id
                                  AND m.deleted_at IS NULL AND m.conversation_id = ${conversationId})`
        })

      /** Bots that answer here: a Bot owner only; nobody while a person owns it; else every member Bot set to answer replies. */
      const wake = Effect.fnUntraced(function* (conversationId: ConversationId, root: MessageId, message: Message) {
        const [owner] = yield* sql<{
          owner: string | null
        }>`SELECT thread_owner AS owner FROM messages WHERE id = ${root}`
        const ownerId = owner?.owner ?? null
        if (ownerId !== null && ownerId.startsWith("p_")) return [] as Array<BotId>
        const bots = yield* sql<{ id: string }>`
          SELECT b.id FROM participants p JOIN bots b ON b.id = p.member_id
            JOIN conversations c ON c.id = p.conversation_id
            LEFT JOIN bot_places bp ON bp.bot_id = b.id AND bp.group_id = c.group_id
          WHERE p.conversation_id = ${conversationId}
            AND (CASE WHEN ${ownerId}::text IS NULL THEN COALESCE(bp.reply_in, b.reply_in) = 'mention-or-reply' ELSE b.id = ${ownerId} END)`
        yield* Effect.forEach(
          bots,
          (b) => bot(b.id).Trigger({ conversationId, messageId: message.id }).pipe(Effect.ignoreCause),
          { discard: true },
        )
        return bots.map((b) => b.id as BotId)
      })

      const receive = Effect.fn("OutsideInbox.receive")(function* (connectionId: ConnectionId, inbound: Inbound) {
        const c = yield* connections.row(connectionId)
        if (!c) return yield* new NotFound({ what: "connection", id: connectionId })
        if (!c.enabled) return yield* new Invalid({ message: "This Connection is off" })
        const text = inbound.text.trim().slice(0, MAX_BODY)
        if (text === "") return yield* new Invalid({ message: "The message is empty" })
        const [room] = yield* sql<{ conversationId: string; kind: string }>`
          SELECT conversation_id, kind FROM rooms WHERE id = ${c.roomId}`.pipe(Effect.orDie)
        if (!room) return yield* new NotFound({ what: "room", id: c.roomId })
        const conversationId = room.conversationId as ConversationId
        const t = yield* now
        if (!perConnection.hit(c.id, t)) return yield* new RateLimited({ retryAfterMs: MINUTE })
        const [known] = yield* sql`
          SELECT 1 FROM outside_contacts WHERE connection_id = ${c.id} AND external_id = ${inbound.externalId}`.pipe(
          Effect.orDie,
        )
        if (!known && !newContacts.hit(c.id, t)) return yield* new RateLimited({ retryAfterMs: HOUR })
        const contact = yield* contactFor(c.id, inbound).pipe(Effect.orDie)
        const clientId = inbound.externalMessageId ? `ext:${inbound.externalMessageId}`.slice(0, 200) : null

        const { root, message, newThread } = yield* oneAtATime(contact.id)(
          Effect.gen(function* () {
            const found = yield* existingRoot(
              c.id,
              contact.id,
              [...(inbound.replyToKeys ?? []), inbound.threadKey],
              conversationId,
            ).pipe(Effect.orDie)
            const title = (inbound.subject?.trim() || contact.name).slice(0, MAX_TITLE)
            const sent = (yield* conversation(conversationId)
              .Send({
                conversationId,
                authorId: contact.id as PersonId,
                body: text,
                clientId,
                threadRootId: found,
                alsoSentToRoom: false,
                outsideVia: c.kind,
                ...(found === null && room.kind === "forum" ? { post: { title, tagIds: [] } } : {}),
              })
              .pipe(Effect.catch((e) => (e._tag === "Invalid" ? Effect.fail(e as Invalid) : Effect.die(e))))) as Message
            const rootId = (found ?? sent.id) as MessageId
            yield* remember(
              c.id,
              [inbound.threadKey, ...(inbound.aliasKeys ?? [])],
              contact.id,
              rootId,
              conversationId,
            ).pipe(Effect.orDie)
            // A chat room's Thread is named by the subject too: email replies go out as "Re: <it>".
            if (found === null && room.kind !== "forum" && inbound.subject?.trim())
              yield* sql`UPDATE messages SET thread_title = ${title}, thread_title_by = 'member'
                         WHERE id = ${rootId} AND thread_title IS NULL`.pipe(Effect.orDie)
            return { root: rootId, message: sent, newThread: found === null && sent.threadRootId === null }
          }),
        )
        const woken = yield* wake(conversationId, root, message).pipe(Effect.orDie)
        yield* hooks.onOutsideMessage({
          connectionId: c.id as ConnectionId,
          roomId: c.roomId as RoomId,
          conversationId,
          contactId: contact.id as MemberId,
          rootMessageId: root,
          message,
          newThread,
          wokenBotIds: woken,
        })
        return { contactId: contact.id as MemberId, rootMessageId: root, message }
      })

      return OutsideInbox.of({ receive })
    }),
  )
}
