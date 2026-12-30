import type {
  ApprovalId,
  BotRequestId,
  ConversationId,
  GroupId,
  InboxItem,
  InboxItemId,
  InboxKind,
  MemberId,
  MessageId,
  PersonId,
  ReportNotice,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { PushQueue } from "../push/PushQueue.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { newId, nonEmpty, now } from "../util.ts"

export interface NewInboxItem {
  readonly personId: PersonId
  readonly kind: InboxKind
  readonly actorId: MemberId
  readonly conversationId?: ConversationId | null
  readonly messageId?: MessageId | null
  readonly approvalId?: ApprovalId | null
  readonly requestId?: BotRequestId | null
  readonly groupId?: GroupId | null
  /** A "Notify members" pin notification (kind "mention"). */
  readonly pin?: boolean
  /** A word about a report or a decision (kind "mention", `actorId` the person themself). */
  readonly notice?: ReportNotice | null
  readonly caseId?: string | null
  readonly preview: string
}

interface InboxRow {
  readonly id: string
  readonly personId: string
  readonly kind: string
  readonly actorId: string
  readonly conversationId: string | null
  readonly messageId: string | null
  readonly approvalId: string | null
  readonly requestId: string | null
  readonly groupId: string | null
  readonly pin: boolean
  readonly notice: string | null
  readonly caseId: string | null
  readonly preview: string
  readonly createdAt: number
  readonly readAt: number | null
}

const COLUMNS =
  "id, person_id, kind, actor_id, conversation_id, message_id, approval_id, request_id, group_id, pin, notice, case_id, preview, created_at, read_at"

/** Kinds that name a conversation the person may not be in (guest summons, other people's Bot Chats). */
const EXEMPT = new Set<string>(["bot-request", "approval"])

const toItem = (r: InboxRow): InboxItem => ({
  id: r.id as InboxItemId,
  personId: r.personId as PersonId,
  kind: r.kind as InboxKind,
  actorId: r.actorId as MemberId,
  conversationId: r.conversationId as ConversationId | null,
  messageId: r.messageId as MessageId | null,
  approvalId: r.approvalId as ApprovalId | null,
  requestId: r.requestId as BotRequestId | null,
  groupId: r.groupId as GroupId | null,
  pin: r.pin,
  notice: r.notice,
  caseId: r.caseId,
  preview: r.preview,
  createdAt: r.createdAt,
  readAt: r.readAt,
})

export class InboxService extends Context.Service<
  InboxService,
  {
    /** Stores items (call inside the transaction that caused them); the caller publishes `InboxCreated` after commit. */
    create(items: ReadonlyArray<NewInboxItem>): Effect.Effect<Array<InboxItem>>
    list(me: PersonId, beforeCreatedAt: number | null, limit: number): Effect.Effect<Array<InboxItem>>
    markRead(me: PersonId, ids: ReadonlyArray<InboxItemId>): Effect.Effect<void>
  }
>()("@nawah/server/inbox/InboxService") {
  static readonly layer = Layer.effect(
    InboxService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const push = yield* PushQueue

      const create = Effect.fn("InboxService.create")(function* (all: ReadonlyArray<NewInboxItem>) {
        // Nothing about a conversation reaches someone who can't see it (a private room they lost, or never had).
        // Except the owner's Bot requests and approvals: they concern their own Bot in someone else's conversation,
        // and carry only the preview; the conversation itself stays closed to them.
        const inConversations = all.filter((i) => i.conversationId && !EXEMPT.has(i.kind))
        const seen =
          inConversations.length === 0
            ? new Set<string>()
            : new Set(
                (yield* sql<{ memberId: string; conversationId: string }>`
                  SELECT member_id, conversation_id FROM participants
                  WHERE ${sql.in("conversation_id", [...new Set(inConversations.map((i) => i.conversationId!))])}
                    AND ${sql.in("member_id", [...new Set(inConversations.map((i) => i.personId))])}`).map(
                  (r) => `${r.memberId}|${r.conversationId}`,
                ),
              )
        // A pin can be about an old message, which some may have deleted for themselves.
        const pinned = [...new Set(all.flatMap((i) => (i.pin && i.messageId ? [i.messageId] : [])))]
        const hidden =
          pinned.length === 0
            ? new Set<string>()
            : new Set(
                (yield* sql<{ memberId: string; messageId: string }>`
                  SELECT member_id, message_id FROM message_hides WHERE ${sql.in("message_id", pinned)}`).map(
                  (r) => `${r.memberId}|${r.messageId}`,
                ),
              )
        // A mention, reply or pin by someone they blocked. As one query over the pairs, a Group's worth at a time.
        const said = all.filter((i) => i.kind === "mention" || i.kind === "reply")
        const blocked =
          said.length === 0
            ? new Set<string>()
            : new Set(
                (yield* sql<{ personId: string; blockedId: string }>`
                  SELECT person_id, blocked_id FROM blocks
                  WHERE ${sql.in("person_id", [...new Set(said.map((i) => i.personId))])}
                    AND ${sql.in("blocked_id", [...new Set(said.map((i) => i.actorId))])}`).map(
                  (r) => `${r.personId}|${r.blockedId}`,
                ),
              )
        const items = all.filter(
          (i) =>
            !((i.kind === "mention" || i.kind === "reply") && blocked.has(`${i.personId}|${i.actorId}`)) &&
            (!i.conversationId || EXEMPT.has(i.kind) || seen.has(`${i.personId}|${i.conversationId}`)) &&
            !hidden.has(`${i.personId}|${i.messageId}`),
        )
        if (items.length === 0) return []
        const t = yield* now
        // From a chat whose level is `nothing` a mention or reply is listed, already read: it counts in no badge. Not one
        // without a message: that is a word to a Bot's owner about the Bot (`tellOwner`), which only looks like one.
        const isSaid = (i: NewInboxItem) => (i.kind === "mention" || i.kind === "reply") && i.messageId != null
        const inQuiet = items.filter((i) => i.conversationId && isSaid(i))
        const quiet =
          inQuiet.length === 0
            ? new Set<string>()
            : new Set(
                (yield* sql<{ personId: string; conversationId: string }>`
                  SELECT p.member_id AS person_id, p.conversation_id FROM participants p
                  JOIN conversations c ON c.id = p.conversation_id
                  LEFT JOIN chat_levels lc ON lc.person_id = p.member_id AND lc.conversation_id = c.id
                  LEFT JOIN chat_levels lg ON lg.person_id = p.member_id AND lg.group_id = c.group_id
                  WHERE COALESCE(lc.level, lg.level) = 'nothing'
                    AND ${sql.in("p.conversation_id", [...new Set(inQuiet.map((i) => i.conversationId!))])}
                    AND ${sql.in("p.member_id", [...new Set(inQuiet.map((i) => i.personId))])}`).map(
                  (r) => `${r.personId}|${r.conversationId}`,
                ),
              )
        const isQuiet = (i: NewInboxItem) => isSaid(i) && quiet.has(`${i.personId}|${i.conversationId}`)
        const rows = items.map((i) => ({
          id: newId("i"),
          person_id: i.personId,
          kind: i.kind,
          actor_id: i.actorId,
          conversation_id: i.conversationId ?? null,
          message_id: i.messageId ?? null,
          approval_id: i.approvalId ?? null,
          request_id: i.requestId ?? null,
          group_id: i.groupId ?? null,
          pin: i.pin ?? false,
          notice: i.notice ?? null,
          case_id: i.caseId ?? null,
          preview: i.preview,
          created_at: t,
          read_at: isQuiet(i) ? t : null,
        }))
        const out =
          yield* sql<InboxRow>`INSERT INTO inbox_items ${sql.insert(nonEmpty(rows))} RETURNING ${sql.unsafe(COLUMNS)}`
        const created = out.map(toItem)
        yield* push.inbox(created)
        return created
      }, Effect.orDie)

      const list = Effect.fn("InboxService.list")(function* (me: PersonId, before: number | null, limit: number) {
        const rows = yield* sql<InboxRow>`
          SELECT ${sql.unsafe(COLUMNS)} FROM inbox_items
          WHERE person_id = ${me} AND (${before}::float8 IS NULL OR created_at < ${before})
            AND ${workspace.groupShown(sql`group_id`)}
            AND (conversation_id IS NULL OR ${workspace.conversationShown(sql`conversation_id`)})
            AND (conversation_id IS NULL OR kind IN ('bot-request', 'approval') OR EXISTS (
              SELECT 1 FROM participants p WHERE p.conversation_id = inbox_items.conversation_id AND p.member_id = inbox_items.person_id))
            AND NOT (kind IN ('mention', 'reply') AND EXISTS (
              SELECT 1 FROM blocks b WHERE b.person_id = ${me} AND b.blocked_id = inbox_items.actor_id))
            AND NOT EXISTS (SELECT 1 FROM withheld wh WHERE wh.item_id = inbox_items.message_id)
          ORDER BY created_at DESC, id DESC LIMIT ${Math.min(limit, 100)}`
        return rows.map(toItem)
      }, Effect.orDie)

      const markRead = Effect.fn("InboxService.markRead")(function* (me: PersonId, ids: ReadonlyArray<InboxItemId>) {
        if (ids.length === 0) return
        const t = yield* now
        // Only the person's own items; others' ids are silently ignored.
        yield* sql`UPDATE inbox_items SET read_at = ${t} WHERE person_id = ${me} AND read_at IS NULL AND ${sql.in("id", ids.slice(0, 100))}`
      }, Effect.orDie)

      return InboxService.of({ create, list, markRead })
    }),
  )
}
