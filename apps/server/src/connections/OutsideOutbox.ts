import {
  Conflict,
  isOutsideMember,
  type Approval,
  type ApprovalDecision,
  type BotId,
  type ConnectionKind,
  type ConversationId,
  type Message,
  type MessageId,
  type PersonId,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ApprovalService, SEND_OUTSIDE_TOOL } from "../bots/ApprovalService.ts"
import { NO_CARD, postCards, tellOwner } from "../bots/cards.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { ServerConfig } from "../config/ServerConfig.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { asMember, asPerson, newId, now } from "../util.ts"
import { subjectOf } from "./received.ts"
import { BotGates } from "./BotGates.ts"
import { ConnectionService, type ConnectionRow } from "./ConnectionService.ts"
import { EmailSettings, isEmailAddress, sendWithResend } from "./email.ts"
import { OutsideHttp, OutsideHttpError } from "./OutsideHttp.ts"
import { sendMessage } from "./telegramApi.ts"

/** A message that may go out: a reply in an outside person's Thread. */
interface Target {
  readonly id: string
  readonly conversationId: string
  readonly body: string
  readonly kind: string
  readonly authorId: string
  readonly visibility: string
  readonly via: string | null
  readonly deletedAt: number | null
  readonly botTurnId: string | null
  readonly rootId: string
  readonly threadOwner: string | null
  readonly contactId: string
  readonly contactName: string
  readonly externalId: string
  readonly connectionId: string
  /** A Bot reply's turn: who wrote the message that started it, and whether that was an internal note. */
  readonly triggerAuthorId: string | null
  readonly triggerVisibility: string | null
  /** The turn was an automation's (a `connection` run answering in place), not a reply to a message. */
  readonly wake: boolean
  /** The turn worked for another Bot, which answers the outside person itself. */
  readonly forBot: boolean
  /** The turn was told what another Bot answered, or that it can't: it goes on with what the outside person asked. */
  readonly told: boolean
}

const SENDABLE = new Set(["text", "bot-reply"])

/** Goes out at all: said by a member, for everyone, not out yet, with words in it. */
const sendable = (t: Target) =>
  SENDABLE.has(t.kind) &&
  t.visibility === "all" &&
  t.via === null &&
  t.deletedAt === null &&
  !isOutsideMember(t.authorId) &&
  t.body.trim() !== ""

export class OutsideOutbox extends Context.Service<
  OutsideOutbox,
  {
    /** After a member's send: a reply in an outside person's Thread goes out (in the background). */
    afterSend(message: Message): Effect.Effect<void>
    /**
     * After a Bot's reply is final: the Bot becomes the Thread's owner when it has none, and the reply goes out, or,
     * with the `sendOutside always` gate, waits as an Approval for the Bot's owner.
     */
    afterBotReply(botId: BotId, messageId: MessageId): Effect.Effect<void>
    /** The owner's answer to a held reply: allowed sends it, denied keeps it as an internal note. */
    decide(approval: Approval, decision: ApprovalDecision, actor: PersonId): Effect.Effect<Approval, Conflict>
    /** Sends one message now, when it may go out; true when it went (or, for email, was stored). */
    deliver(messageId: MessageId): Effect.Effect<boolean>
  }
>()("@nawah/server/connections/OutsideOutbox") {
  static readonly layer = Layer.effect(
    OutsideOutbox,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { rules } = yield* OwnerSettingsRef
      const connections = yield* ConnectionService
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const approvals = yield* ApprovalService
      const inbox = yield* InboxService
      const events = yield* LiveEvents
      const gates = yield* BotGates
      const http = yield* OutsideHttp
      const { resendApiKey } = yield* EmailSettings
      const { publicUrl } = yield* ServerConfig
      const scope = yield* Effect.scope
      const mailHost = (() => {
        try {
          return new URL(publicUrl).hostname || "nawah.local"
        } catch {
          return "nawah.local"
        }
      })()
      /** Deliveries in flight, so a message never goes out twice at once. */
      const sending = new Set<string>()

      const target = (messageId: string) =>
        !rules.connections
          ? Effect.succeed(null)
          : sql<Target>`
          SELECT m.id, m.conversation_id, m.body, m.kind, m.author_id, m.visibility, m.via, m.deleted_at, m.bot_turn_id,
                 r.id AS root_id, r.thread_owner, oc.id AS contact_id, oc.name AS contact_name,
                 oc.external_id, oc.connection_id, tm.author_id AS trigger_author_id,
                 tm.visibility AS trigger_visibility, COALESCE(bt.automation_run_id IS NOT NULL, false) AS wake,
                 bt.request_id IS NOT NULL AS for_bot, bt.answers IS NOT NULL AS told
          FROM messages m JOIN messages r ON r.id = m.thread_root_id
          JOIN outside_contacts oc ON oc.id = r.author_id
          LEFT JOIN bot_turns bt ON bt.id = m.bot_turn_id
          LEFT JOIN messages tm ON tm.id = bt.trigger_message_id
          WHERE m.id = ${messageId}`.pipe(
              Effect.map((rows) => rows[0] ?? null),
              Effect.orDie,
            )

      const sendEmail = Effect.fnUntraced(function* (c: ConnectionRow, t: Target) {
        // Contacts made before the strict check (or by hand) never become a `to` unless they are one plain address.
        if (!isEmailAddress(t.externalId))
          return yield* new OutsideHttpError({ reason: "The contact's address isn't a valid email", status: null })
        const refs = (yield* sql<{ key: string }>`
          SELECT thread_key AS key FROM outside_threads
          WHERE root_message_id = ${t.rootId} AND thread_key LIKE 'mid:%' ORDER BY created_at, thread_key`.pipe(
          Effect.orDie,
        )).map((r) => r.key.slice(4))
        const headerId = `${t.id}@${mailHost}`
        const title = (yield* subjectOf(sql, t.rootId)) ?? c.name
        const email = {
          from: `${c.name} <${c.fromAddress ?? ""}>`,
          to: t.externalId,
          subject: /^re:/i.test(title) ? title : `Re: ${title}`,
          text: t.body,
          messageId: headerId,
          inReplyTo: refs.at(-1) ?? null,
          references: refs,
        }
        const outboxId = newId("eo")
        const at = yield* now
        yield* sql`
          INSERT INTO email_outbox (id, connection_id, message_id, to_address, from_address, subject, body, header_message_id,
                                    in_reply_to, refs, created_at)
          VALUES (${outboxId}, ${c.id}, ${t.id}, ${email.to}, ${email.from}, ${email.subject}, ${email.text}, ${headerId},
                  ${email.inReplyTo}, ${refs.join(" ") || null}, ${at})`.pipe(Effect.orDie)
        // A reply to this email lands in the same Thread.
        yield* sql`
          INSERT INTO outside_threads (connection_id, thread_key, contact_id, root_message_id, created_at)
          VALUES (${c.id}, ${`mid:${headerId}`}, ${t.contactId}, ${t.rootId}, ${at}) ON CONFLICT DO NOTHING`.pipe(
          Effect.orDie,
        )
        if (resendApiKey === null) {
          yield* Effect.logInfo("Email reply stored in the outbox: RESEND_API_KEY is not set").pipe(
            Effect.annotateLogs({ connectionId: c.id, outboxId }),
          )
          return
        }
        const providerId = yield* sendWithResend(resendApiKey, email).pipe(Effect.provideService(OutsideHttp, http))
        yield* sql`UPDATE email_outbox SET provider_id = ${providerId} WHERE id = ${outboxId}`.pipe(Effect.orDie)
      })

      /** Hands the message to the service; fails with the reason in words. */
      const send = (c: ConnectionRow, t: Target): Effect.Effect<void, OutsideHttpError> => {
        switch (c.kind) {
          // Webhook and web chat replies are fetched by the other side: being marked is being sent.
          case "webhook":
          case "web-chat":
            return Effect.void
          case "telegram":
            return sendMessage(c.secret ?? "", t.externalId, t.body).pipe(
              Effect.provideService(OutsideHttp, http),
              Effect.asVoid,
            )
          case "email":
            return sendEmail(c, t)
        }
      }

      const deliverTarget = Effect.fnUntraced(function* (t: Target) {
        if (!sendable(t) || sending.has(t.id)) return false
        const c = yield* connections.row(t.connectionId)
        if (!c || !c.enabled) return false
        sending.add(t.id)
        return yield* Effect.gen(function* () {
          const failed = yield* send(c, t).pipe(
            Effect.as(null),
            Effect.catch((e) => Effect.succeed(e.reason)),
          )
          if (failed !== null) {
            yield* Effect.logWarning("A Connection reply didn't go out").pipe(
              Effect.annotateLogs({ connectionId: c.id, messageId: t.id, reason: failed }),
            )
            yield* connections.setError(c.id, `A reply didn't go out: ${failed}`)
            return false
          }
          // Marked and recorded in one statement: whoever sees `via` also finds the delivery.
          const at = yield* now
          const marked = yield* sql`
            WITH marked AS (UPDATE messages SET via = ${c.kind} WHERE id = ${t.id} AND via IS NULL RETURNING id)
            INSERT INTO outside_deliveries (message_id, connection_id, contact_id, delivered_at)
            SELECT id, ${c.id}, ${t.contactId}, ${at} FROM marked ON CONFLICT DO NOTHING RETURNING message_id`.pipe(
            Effect.orDie,
          )
          if (marked.length > 0) yield* messages.republish(t.id as MessageId).pipe(Effect.ignore)
          yield* connections.setError(c.id, null)
          return true
        }).pipe(Effect.ensuring(Effect.sync(() => sending.delete(t.id))))
      })

      const deliver = Effect.fn("OutsideOutbox.deliver")(function* (messageId: MessageId) {
        const t = yield* target(messageId)
        return t === null ? false : yield* deliverTarget(t)
      })

      const afterSend = Effect.fn("OutsideOutbox.afterSend")(function* (message: Message) {
        if (message.threadRootId === null || !message.authorId.startsWith("p_") || message.visibility !== "all") return
        yield* deliver(message.id).pipe(Effect.ignoreCause, Effect.forkIn(scope))
      })

      /** `sendOutside always`: the reply waits for its Bot's owner, as an Approval card in the Thread. */
      const hold = Effect.fnUntraced(function* (botId: BotId, t: Target) {
        const [bot] = yield* sql<{ ownerId: string; displayName: string }>`
          SELECT b.owner_id, a.display_name FROM bots b JOIN accounts a ON a.id = b.id WHERE b.id = ${botId}`.pipe(
          Effect.orDie,
        )
        if (!bot || t.botTurnId === null) return
        const [already] = yield* sql`
          SELECT 1 FROM approvals WHERE tool = ${SEND_OUTSIDE_TOOL} AND t3_request_id = ${t.id}`.pipe(Effect.orDie)
        if (already) return
        const c = yield* connections.row(t.connectionId)
        const summary = `Send this reply to ${t.contactName}${c ? ` through ${c.name}` : ""}`
        const approval = yield* approvals.create({
          botId,
          turnId: t.botTurnId as TurnId,
          conversationId: t.conversationId as ConversationId,
          // The held message: what an answer sends.
          t3RequestId: t.id as never,
          tool: SEND_OUTSIDE_TOOL,
          summary,
          detail: t.body.slice(0, 4000),
          reason: "gate",
        })
        const owner = bot.ownerId as PersonId
        const shown = yield* postCards({ sql, messages, conversations }, approval, {
          ownerId: owner,
          threadRootId: t.rootId as MessageId,
          guest: true,
        })
        if (!shown) {
          yield* decide(approval, "deny", asPerson(botId)).pipe(Effect.ignore)
          return yield* tellOwner({ inbox, events }, owner, botId, `${bot.displayName}'s reply wasn't sent. ${NO_CARD}`)
        }
        const [item] = yield* inbox.create([
          {
            personId: owner,
            kind: "approval",
            actorId: asMember(botId),
            conversationId: t.conversationId as ConversationId,
            approvalId: approval.id,
            preview: `${bot.displayName} needs approval: ${summary}`.slice(0, 140),
          },
        ])
        if (item) yield* events.publish([owner], { _tag: "InboxCreated", item })
        yield* events.publish([owner], { _tag: "ApprovalUpserted", approval })
      })

      const afterBotReply = Effect.fn("OutsideOutbox.afterBotReply")(function* (botId: BotId, messageId: MessageId) {
        const t = yield* target(messageId)
        if (t === null || t.authorId !== botId || t.forBot) return
        // A person handles this Thread: nothing a Bot says here goes out.
        if (t.threadOwner !== null && !t.threadOwner.startsWith("b_")) return
        const fromContact = t.triggerAuthorId === t.contactId || t.told
        const internalTrigger = t.triggerVisibility === "internal"
        // The first Bot to answer an outside person (or its `connection` automation) handles their Thread from then on.
        // A member's mention there doesn't hand the Thread to the Bot.
        let owner = t.threadOwner
        if (owner === null && (fromContact || (t.wake && !internalTrigger))) {
          const owned = yield* sql`
            UPDATE messages SET thread_owner = ${botId} WHERE id = ${t.rootId} AND thread_owner IS NULL RETURNING id`.pipe(
            Effect.orDie,
          )
          if (owned.length > 0) {
            owner = botId
            yield* messages.republish(t.rootId as MessageId).pipe(Effect.ignore)
          }
        }
        // Out only when it answers the outside person's own message, or when the Bot owns the Thread and wasn't
        // answering an internal note (a member asking it something there is the members' business).
        if (!fromContact && !(owner === botId && !internalTrigger)) return
        if (!sendable(t)) return
        if ((yield* gates.of(botId)).sendOutside === "always") return yield* hold(botId, t)
        yield* deliverTarget(t)
      })

      const decide = Effect.fn("OutsideOutbox.decide")(function* (
        approval: Approval,
        decision: ApprovalDecision,
        actor: PersonId,
      ) {
        const settled = yield* approvals.settle(approval.id, decision === "deny" ? "denied" : "allowed", actor)
        if (!settled) return yield* new Conflict({ message: "This request was already answered or has expired" })
        for (const card of yield* approvals.messagesOf(approval.id))
          yield* messages.setBody(card as MessageId, decision === "deny" ? "Denied" : "Allowed", false)
        const t0 = yield* now
        yield* sql`UPDATE inbox_items SET read_at = ${t0} WHERE approval_id = ${approval.id} AND read_at IS NULL`.pipe(
          Effect.orDie,
        )
        yield* events.publish([actor], { _tag: "ApprovalUpserted", approval: settled })
        const held = approval.t3RequestId as string as MessageId
        if (decision === "deny") {
          // Never sent: it stays in the Thread as a note for the members.
          yield* sql`UPDATE messages SET visibility = 'internal' WHERE id = ${held} AND via IS NULL`.pipe(Effect.orDie)
          yield* messages.republish(held).pipe(Effect.ignore)
        } else {
          yield* deliver(held)
        }
        return settled
      })

      return OutsideOutbox.of({ afterSend, afterBotReply, decide, deliver })
    }),
  )
}

/** The Connection kinds, for adapters that check what reached them. */
export const isKind = (c: ConnectionRow | null, kind: ConnectionKind): c is ConnectionRow =>
  c !== null && c.kind === kind
