import {
  Forbidden,
  NotFound,
  type Approval,
  type ApprovalId,
  type ApprovalRule,
  type ApprovalRuleId,
  type Answers,
  type BotId,
  type ConversationId,
  type MemberId,
  type PersonId,
  type Question,
  type T3RequestId,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { asPerson, newId, now } from "../util.ts"
import { normalize } from "./rules.ts"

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
}

const COLUMNS =
  "id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, detail, questions, answers, state, decided_by, decided_at, created_at"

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
})

interface RuleRow {
  readonly id: string
  readonly botId: string
  readonly tool: string
  readonly pattern: string | null
  readonly createdBy: string
  readonly createdAt: number
}

const toRule = (r: RuleRow): ApprovalRule => ({
  id: r.id as ApprovalRuleId,
  botId: r.botId as BotId,
  tool: r.tool,
  pattern: r.pattern,
  createdBy: asPerson(r.createdBy),
  createdAt: r.createdAt,
})

export interface NewApproval {
  readonly botId: BotId
  readonly turnId: TurnId
  readonly conversationId: ConversationId
  readonly t3RequestId: T3RequestId
  readonly tool: string
  readonly summary: string
  readonly detail: string | null
  readonly questions?: ReadonlyArray<Question>
}

export class ApprovalService extends Context.Service<
  ApprovalService,
  {
    create(input: NewApproval): Effect.Effect<Approval>
    /** The approval and who owns its Bot; null when it doesn't exist. */
    find(approvalId: ApprovalId): Effect.Effect<{ approval: Approval; ownerId: PersonId } | null>
    /** Owner only. */
    get(me: PersonId, approvalId: ApprovalId): Effect.Effect<Approval, NotFound | Forbidden>
    /** Pending approvals of the Bots I own. */
    pending(me: PersonId): Effect.Effect<Array<Approval>>
    /** `allowed` or `denied` (with the answers to a question), once: returns null when it was no longer pending. */
    settle(
      approvalId: ApprovalId,
      state: "allowed" | "denied",
      by: PersonId,
      answers?: Answers,
    ): Effect.Effect<Approval | null>
    /** Pending approvals of a finished turn become `expired`. */
    expireForTurn(turnId: TurnId): Effect.Effect<Array<Approval>>
    /** The message in the conversation that shows this approval. */
    messageOf(approvalId: ApprovalId): Effect.Effect<string | null>
    /** True when one of the Bot's Always-allow rules covers the request. */
    isAllowed(botId: BotId, tool: string, summary: string): Effect.Effect<boolean>
    addRule(botId: BotId, tool: string, pattern: string, by: PersonId): Effect.Effect<void>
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

      const create = Effect.fn("ApprovalService.create")(function* (input: NewApproval) {
        const t = yield* now
        const [row] = yield* sql<ApprovalRow>`
          INSERT INTO approvals (id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, detail, questions, state, created_at)
          VALUES (${newId("a")}, ${input.botId}, ${input.turnId}, ${input.conversationId}, ${input.t3RequestId}, ${input.tool},
                  ${input.summary}, ${input.detail}, ${input.questions ? JSON.stringify(input.questions) : null}::jsonb, 'pending', ${t})
          RETURNING ${sql.unsafe(COLUMNS)}`
        return toApproval(row!)
      }, Effect.orDie)

      const find = Effect.fn("ApprovalService.find")(function* (approvalId: ApprovalId) {
        const [row] = yield* sql<ApprovalRow & { ownerId: string }>`
          SELECT ${sql.unsafe(
            COLUMNS.split(", ")
              .map((c) => `a.${c}`)
              .join(", "),
          )}, b.owner_id
          FROM approvals a JOIN bots b ON b.id = a.bot_id WHERE a.id = ${approvalId}`
        return row ? { approval: toApproval(row), ownerId: asPerson(row.ownerId) } : null
      }, Effect.orDie)

      const get = Effect.fn("ApprovalService.get")(function* (me: PersonId, approvalId: ApprovalId) {
        const found = yield* find(approvalId)
        if (!found) return yield* new NotFound({ what: "approval", id: approvalId })
        if (found.ownerId !== me) return yield* new Forbidden({ message: "Only the Bot's owner can see its approvals" })
        return found.approval
      })

      const pending = Effect.fn("ApprovalService.pending")(function* (me: PersonId) {
        const rows = yield* sql<ApprovalRow>`
          SELECT ${sql.unsafe(
            COLUMNS.split(", ")
              .map((c) => `a.${c}`)
              .join(", "),
          )}
          FROM approvals a JOIN bots b ON b.id = a.bot_id
          WHERE b.owner_id = ${me} AND a.state = 'pending' ORDER BY a.created_at DESC, a.id DESC LIMIT 100`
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
          WHERE id = ${approvalId} AND state = 'pending' RETURNING ${sql.unsafe(COLUMNS)}`
        return row ? toApproval(row) : null
      }, Effect.orDie)

      const expireForTurn = Effect.fn("ApprovalService.expireForTurn")(function* (turnId: TurnId) {
        const t = yield* now
        const rows = yield* sql<ApprovalRow>`
          UPDATE approvals SET state = 'expired', decided_at = ${t}
          WHERE turn_id = ${turnId} AND state = 'pending' RETURNING ${sql.unsafe(COLUMNS)}`
        return rows.map(toApproval)
      }, Effect.orDie)

      const messageOf = (approvalId: ApprovalId) =>
        sql<{ id: string }>`SELECT id FROM messages WHERE kind = 'approval' AND ref = ${approvalId} LIMIT 1`.pipe(
          Effect.map((rows) => rows[0]?.id ?? null),
          Effect.orDie,
        )

      const isAllowed = Effect.fn("ApprovalService.isAllowed")(function* (botId: BotId, tool: string, summary: string) {
        const rows = yield* sql`
          SELECT 1 FROM approval_rules
          WHERE bot_id = ${botId} AND tool = ${tool} AND (pattern IS NULL OR pattern = ${normalize(summary)}) LIMIT 1`
        return rows.length > 0
      }, Effect.orDie)

      const addRule = Effect.fn("ApprovalService.addRule")(function* (
        botId: BotId,
        tool: string,
        pattern: string,
        by: PersonId,
      ) {
        const t = yield* now
        yield* sql`
          INSERT INTO approval_rules (id, bot_id, tool, pattern, created_by, created_at)
          SELECT ${newId("x")}, ${botId}, ${tool}, ${pattern}, ${by}, ${t}
          WHERE NOT EXISTS (SELECT 1 FROM approval_rules WHERE bot_id = ${botId} AND tool = ${tool} AND pattern = ${pattern})`
      }, Effect.orDie)

      const botOwner = (botId: BotId) =>
        sql<{ ownerId: string }>`SELECT owner_id FROM bots WHERE id = ${botId}`.pipe(
          Effect.map((r) => r[0]?.ownerId ?? null),
          Effect.orDie,
        )

      const rules = Effect.fn("ApprovalService.rules")(function* (me: PersonId, botId: BotId) {
        const owner = yield* botOwner(botId)
        if (owner === null) return yield* new NotFound({ what: "bot", id: botId })
        if (owner !== me) return yield* new Forbidden({ message: "Only the Bot's owner can see its rules" })
        const rows = yield* sql<RuleRow>`
          SELECT id, bot_id, tool, pattern, created_by, created_at FROM approval_rules
          WHERE bot_id = ${botId} ORDER BY created_at, id LIMIT 200`.pipe(Effect.orDie)
        return rows.map(toRule)
      })

      const removeRule = Effect.fn("ApprovalService.removeRule")(function* (me: PersonId, ruleId: ApprovalRuleId) {
        const [rule] = yield* sql<{ botId: string }>`SELECT bot_id FROM approval_rules WHERE id = ${ruleId}`.pipe(
          Effect.orDie,
        )
        if (!rule) return yield* new NotFound({ what: "rule", id: ruleId })
        if ((yield* botOwner(rule.botId as BotId)) !== me)
          return yield* new Forbidden({ message: "Only the Bot's owner can remove its rules" })
        yield* sql`DELETE FROM approval_rules WHERE id = ${ruleId}`.pipe(Effect.orDie)
      })

      return ApprovalService.of({
        create,
        find,
        get,
        pending,
        settle,
        expireForTurn,
        messageOf,
        isAllowed,
        addRule,
        rules,
        removeRule,
      })
    }),
  )
}
