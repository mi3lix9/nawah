import {
  known,
  Forbidden,
  NotFound,
  type Approval,
  type ApprovalAction,
  type ApprovalId,
  type ApprovalRule,
  type ApprovalReason,
  type ApprovalRuleId,
  type Answers,
  type BotId,
  type ConversationId,
  type GroupId,
  type MemberId,
  type PersonId,
  type Question,
  type T3RequestId,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { asPerson, newId, now } from "../util.ts"

interface ApprovalRow {
  readonly id: string
  readonly botId: string
  readonly turnId: string
  readonly conversationId: string
  readonly t3RequestId: string
  readonly tool: string
  readonly summary: string
  readonly detail: string | null
  readonly questions: ReadonlyArray<Question> | null
  readonly answers: Answers | null
  readonly state: string
  readonly decidedBy: string | null
  readonly decidedAt: number | null
  readonly createdAt: number
  readonly reason: string | null
  readonly similarRule: string | null
  readonly action: string | null
  readonly groupId: string | null
}

const COLUMNS =
  "id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, detail, questions, answers, state, decided_by, decided_at, created_at, reason, similar_rule, action"
/** The Group of its conversation, read beside `COLUMNS`. */
const groupOf = (table: string) =>
  `(SELECT c.group_id FROM conversations c WHERE c.id = ${table}.conversation_id) AS group_id`
const RETURNED = `${COLUMNS}, ${groupOf("approvals")}`

const toApproval = (r: ApprovalRow): Approval => ({
  id: r.id as ApprovalId,
  botId: r.botId as BotId,
  turnId: r.turnId as TurnId,
  conversationId: r.conversationId as ConversationId,
  t3RequestId: r.t3RequestId as T3RequestId,
  tool: r.tool,
  summary: r.summary,
  detail: r.detail,
  questions: r.questions,
  answers: r.answers,
  state: r.state as Approval["state"],
  decidedBy: r.decidedBy as MemberId | null,
  decidedAt: r.decidedAt,
  createdAt: r.createdAt,
  reason: r.reason as ApprovalReason | null,
  similar: r.similarRule,
  action: r.action === null ? null : (JSON.parse(r.action) as ApprovalAction),
  groupId: r.groupId as GroupId | null,
})

interface RuleRow {
  readonly id: string
  readonly botId: string
  readonly tool: string
  readonly pattern: string | null
  readonly match: ApprovalRule["match"]
  readonly createdBy: string
  readonly createdAt: number
}

const toRule = (r: RuleRow): ApprovalRule => ({
  id: r.id as ApprovalRuleId,
  botId: r.botId as BotId,
  tool: r.tool,
  pattern: r.pattern,
  match: r.match,
  createdBy: asPerson(r.createdBy),
  createdAt: r.createdAt,
})

/**
 * The tool name of a Bot reply held for its owner before it leaves through a Connection (`sendOutside always`). Its
 * `t3RequestId` is the held message's id; it outlives its turn, so ending the turn doesn't expire it.
 */
export const SEND_OUTSIDE_TOOL = "send-outside"

export interface NewApproval {
  readonly botId: BotId
  readonly turnId: TurnId
  readonly conversationId: ConversationId
  readonly t3RequestId: T3RequestId
  readonly tool: string
  readonly summary: string
  readonly detail: string | null
  readonly questions?: ReadonlyArray<Question>
  readonly reason: ApprovalReason
  /** The prefix rule `always-allow-similar` would add; left out: none is offered. */
  readonly similar?: string | null
  readonly action?: ApprovalAction | null
}

/** What a rule may match of one request; null: nothing of that kind may. */
export interface RuleRequest {
  readonly tool: string
  readonly exact: string | null
  readonly prefix: string | null
}

export class ApprovalService extends Context.Service<
  ApprovalService,
  {
    create(input: NewApproval): Effect.Effect<Approval>
    /** The approval and its Bot's owner, who answers it. Null when it doesn't exist. */
    find(approvalId: ApprovalId): Effect.Effect<{ approval: Approval; ownerId: PersonId } | null>
    /** Owner only. */
    get(me: PersonId, approvalId: ApprovalId): Effect.Effect<Approval, NotFound | Forbidden>
    /** Pending approvals of the Bots I own. */
    /** At most 100, newest first; `before` is the last `createdAt` of the previous page. */
    pending(me: PersonId, before?: number | null): Effect.Effect<Array<Approval>>
    /** `allowed` or `denied` (with the answers to a question), once: returns null when it was no longer pending. */
    settle(
      approvalId: ApprovalId,
      state: "allowed" | "denied",
      by: PersonId,
      answers?: Answers,
    ): Effect.Effect<Approval | null>
    /**
     * Pending approvals of a finished turn become `expired`, except Nawah's own (`nawah:…`), decided later. `held`: the
     * turn goes on, and these T3 requests still wait.
     */
    expireForTurn(turnId: TurnId, held?: ReadonlyArray<T3RequestId>): Effect.Effect<Array<Approval>>
    /** T3's own requests of a turn: every one it asked, and the ones not answered yet. */
    requestsOf(
      turnId: TurnId,
    ): Effect.Effect<{ readonly all: ReadonlyArray<T3RequestId>; readonly pending: ReadonlyArray<T3RequestId> }>
    /** The messages that show this approval: its cards. */
    messagesOf(approvalId: ApprovalId): Effect.Effect<ReadonlyArray<string>>
    /** True when one of the Bot's Always-allow rules covers the request. */
    isAllowed(botId: BotId, request: RuleRequest): Effect.Effect<boolean>
    addRule(
      botId: BotId,
      tool: string,
      pattern: string,
      match: ApprovalRule["match"],
      by: PersonId,
    ): Effect.Effect<void>
    /** Owner only. */
    rules(me: PersonId, botId: BotId): Effect.Effect<Array<ApprovalRule>, NotFound | Forbidden>
    /** Owner only. */
    removeRule(me: PersonId, ruleId: ApprovalRuleId): Effect.Effect<void, NotFound | Forbidden>
  }
>()("@nawah/server/bots/ApprovalService") {
  static readonly layer = Layer.effect(
    ApprovalService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      /** Nawah's own (a held post, approvals_request) outlive the turn: the owner decides them later. */
      const ofT3 = sql`tool <> ${SEND_OUTSIDE_TOOL} AND t3_request_id NOT LIKE 'nawah:%'`

      const create = Effect.fn("ApprovalService.create")(function* (input: NewApproval) {
        const t = yield* now
        const [row] = yield* sql<ApprovalRow>`
          INSERT INTO approvals (id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, detail, questions, reason, similar_rule, action, state, created_at)
          VALUES (${newId("a")}, ${input.botId}, ${input.turnId}, ${input.conversationId}, ${input.t3RequestId}, ${input.tool},
                  ${input.summary}, ${input.detail}, ${input.questions ? JSON.stringify(input.questions) : null}::jsonb,
                  ${input.reason}, ${input.similar ?? null}, ${input.action ? JSON.stringify(input.action) : null}, 'pending', ${t})
          RETURNING ${sql.unsafe(RETURNED)}`
        return toApproval(row!)
      }, Effect.orDie)

      const prefixed = sql.unsafe(
        COLUMNS.split(", ")
          .map((c) => `a.${c}`)
          .concat(groupOf("a"))
          .join(", "),
      )

      const find = Effect.fn("ApprovalService.find")(function* (approvalId: ApprovalId) {
        const [row] = yield* sql<ApprovalRow & { ownerId: string }>`
          SELECT ${prefixed}, b.owner_id FROM approvals a JOIN bots b ON b.id = a.bot_id WHERE a.id = ${approvalId}`
        return row ? { approval: toApproval(row), ownerId: asPerson(row.ownerId) } : null
      }, Effect.orDie)

      const get = Effect.fn("ApprovalService.get")(function* (me: PersonId, approvalId: ApprovalId) {
        const found = yield* find(approvalId)
        if (!found) return yield* new NotFound({ what: "approval", id: approvalId })
        if (found.ownerId !== me) return yield* new Forbidden(known("approval-not-visible"))
        return found.approval
      })

      const pending = Effect.fn("ApprovalService.pending")(function* (me: PersonId, before: number | null = null) {
        const rows = yield* sql<ApprovalRow>`
          SELECT ${prefixed}
          FROM approvals a JOIN bots b ON b.id = a.bot_id
          WHERE b.owner_id = ${me} AND a.state = 'pending'
            -- Not one from a deleted Group.
            AND NOT EXISTS (SELECT 1 FROM deleted_groups d JOIN conversations c ON c.group_id = d.deleted_group_id
                            WHERE c.id = a.conversation_id)
            AND (${before}::float8 IS NULL OR a.created_at < ${before})
          ORDER BY a.created_at DESC, a.id DESC LIMIT 100`
        return rows.map(toApproval)
      }, Effect.orDie)

      const settle = Effect.fn("ApprovalService.settle")(function* (
        approvalId: ApprovalId,
        state: "allowed" | "denied",
        by: PersonId,
        answers?: Answers,
      ) {
        const t = yield* now
        const [row] = yield* sql<ApprovalRow>`
          UPDATE approvals SET state = ${state}, decided_by = ${by}, decided_at = ${t},
                               answers = ${answers ? JSON.stringify(answers) : null}::jsonb
          WHERE id = ${approvalId} AND state = 'pending' RETURNING ${sql.unsafe(RETURNED)}`
        return row ? toApproval(row) : null
      }, Effect.orDie)

      const expireForTurn = Effect.fn("ApprovalService.expireForTurn")(function* (
        turnId: TurnId,
        held: ReadonlyArray<T3RequestId> = [],
      ) {
        const t = yield* now
        const rows = yield* sql<ApprovalRow>`
          UPDATE approvals SET state = 'expired', decided_at = ${t}
          WHERE turn_id = ${turnId} AND state = 'pending' AND ${ofT3}
            AND NOT ${sql.in("t3_request_id", ["", ...held])}
          RETURNING ${sql.unsafe(RETURNED)}`
        return rows.map(toApproval)
      }, Effect.orDie)

      const requestsOf = Effect.fn("ApprovalService.requestsOf")(function* (turnId: TurnId) {
        const rows = yield* sql<{ id: T3RequestId; pending: boolean }>`
          SELECT t3_request_id AS id, state = 'pending' AS pending FROM approvals WHERE turn_id = ${turnId} AND ${ofT3}`
        return { all: rows.map((r) => r.id), pending: rows.filter((r) => r.pending).map((r) => r.id) }
      }, Effect.orDie)

      const messagesOf = (approvalId: ApprovalId) =>
        sql<{ id: string }>`SELECT id FROM messages WHERE kind = 'approval' AND ref = ${approvalId}`.pipe(
          Effect.map((rows) => rows.map((r) => r.id)),
          Effect.orDie,
        )

      const isAllowed = Effect.fn("ApprovalService.isAllowed")(function* (botId: BotId, request: RuleRequest) {
        const { tool, exact, prefix } = request
        const rows = yield* sql`
          SELECT 1 FROM approval_rules
          WHERE bot_id = ${botId} AND tool = ${tool}
            AND CASE match WHEN 'exact' THEN ${exact}::text IS NOT NULL AND (pattern IS NULL OR pattern = ${exact})
                           ELSE pattern = ${prefix} END LIMIT 1`
        return rows.length > 0
      }, Effect.orDie)

      const addRule = Effect.fn("ApprovalService.addRule")(function* (
        botId: BotId,
        tool: string,
        pattern: string,
        match: ApprovalRule["match"],
        by: PersonId,
      ) {
        const t = yield* now
        yield* sql`
          INSERT INTO approval_rules (id, bot_id, tool, pattern, match, created_by, created_at)
          SELECT ${newId("x")}, ${botId}, ${tool}, ${pattern}, ${match}, ${by}, ${t}
          WHERE NOT EXISTS (
            SELECT 1 FROM approval_rules WHERE bot_id = ${botId} AND tool = ${tool} AND pattern = ${pattern}
              AND match = ${match})`
      }, Effect.orDie)

      const botOwner = (botId: BotId) =>
        sql<{ ownerId: string }>`SELECT owner_id FROM bots WHERE id = ${botId}`.pipe(
          Effect.map((r) => r[0]?.ownerId ?? null),
          Effect.orDie,
        )

      const rules = Effect.fn("ApprovalService.rules")(function* (me: PersonId, botId: BotId) {
        const owner = yield* botOwner(botId)
        if (owner === null) return yield* new NotFound({ what: "bot", id: botId })
        if (owner !== me) return yield* new Forbidden(known("rules-not-yours"))
        const rows = yield* sql<RuleRow>`
          SELECT id, bot_id, tool, pattern, match, created_by, created_at FROM approval_rules
          WHERE bot_id = ${botId} ORDER BY created_at, id LIMIT 200`.pipe(Effect.orDie)
        return rows.map(toRule)
      })

      const removeRule = Effect.fn("ApprovalService.removeRule")(function* (me: PersonId, ruleId: ApprovalRuleId) {
        const [rule] = yield* sql<{ botId: string }>`SELECT bot_id FROM approval_rules WHERE id = ${ruleId}`.pipe(
          Effect.orDie,
        )
        if (!rule) return yield* new NotFound({ what: "rule", id: ruleId })
        if ((yield* botOwner(rule.botId as BotId)) !== me) return yield* new Forbidden(known("rules-not-yours"))
        yield* sql`DELETE FROM approval_rules WHERE id = ${ruleId}`.pipe(Effect.orDie)
      })

      return ApprovalService.of({
        create,
        find,
        get,
        pending,
        settle,
        expireForTurn,
        requestsOf,
        messagesOf,
        isAllowed,
        addRule,
        rules,
        removeRule,
      })
    }),
  )
}
