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
}

export class ApprovalService extends Context.Service<
  ApprovalService,
  {
    create(input: NewApproval): Effect.Effect<Approval>
    /**
     * The approval, who owns its Bot, and who answers it: the person whose computer the turn runs on, else the owner.
     * Null when it doesn't exist.
     */
    find(approvalId: ApprovalId): Effect.Effect<{ approval: Approval; ownerId: PersonId; answererId: PersonId } | null>
    /** Only the one who answers it. */
    get(me: PersonId, approvalId: ApprovalId): Effect.Effect<Approval, NotFound | Forbidden>
    /** Pending approvals I answer: on the Bots I own (turns on my computer) and on my own computer for others' Bots. */
    /** At most 100, newest first; `before` is the last `createdAt` of the previous page. */
    pending(me: PersonId, before?: number | null): Effect.Effect<Array<Approval>>
    /** `allowed` or `denied` (with the answers to a question), once: returns null when it was no longer pending. */
    settle(
      approvalId: ApprovalId,
      state: "allowed" | "denied",
      by: PersonId,
      answers?: Answers,
    ): Effect.Effect<Approval | null>
    /** Pending approvals of a finished turn become `expired`, except Nawah's own (`nawah:…`), decided later. */
    expireForTurn(turnId: TurnId): Effect.Effect<Array<Approval>>
    /** The message in the conversation that shows this approval. */
    messageOf(approvalId: ApprovalId): Effect.Effect<string | null>
    /** True when one of the Bot's Always-allow rules covers the request. */
    isAllowed(botId: BotId, tool: string, summary: string, runnerPersonId: PersonId | null): Effect.Effect<boolean>
    /** `runnerPersonId`: the rule is for that person's computer (null: the owner's). They never apply to each other. */
    addRule(
      botId: BotId,
      tool: string,
      pattern: string,
      by: PersonId,
      runnerPersonId: PersonId | null,
    ): Effect.Effect<void>
    /** The owner's rules for their computer; anyone else who runs the Bot on their own computer, theirs. */
    rules(me: PersonId, botId: BotId): Effect.Effect<Array<ApprovalRule>, NotFound | Forbidden>
    /** The owner removes theirs, a person their own. */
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

      const prefixed = sql.unsafe(
        COLUMNS.split(", ")
          .map((c) => `a.${c}`)
          .join(", "),
      )

      const find = Effect.fn("ApprovalService.find")(function* (approvalId: ApprovalId) {
        const [row] = yield* sql<ApprovalRow & { ownerId: string; answererId: string }>`
          SELECT ${prefixed}, b.owner_id, COALESCE(t.runner_person_id, b.owner_id) AS answerer_id
          FROM approvals a JOIN bots b ON b.id = a.bot_id JOIN bot_turns t ON t.id = a.turn_id
          WHERE a.id = ${approvalId}`
        return row
          ? { approval: toApproval(row), ownerId: asPerson(row.ownerId), answererId: asPerson(row.answererId) }
          : null
      }, Effect.orDie)

      const get = Effect.fn("ApprovalService.get")(function* (me: PersonId, approvalId: ApprovalId) {
        const found = yield* find(approvalId)
        if (!found) return yield* new NotFound({ what: "approval", id: approvalId })
        if (found.answererId !== me)
          return yield* new Forbidden({ message: "Only the person this Bot is waiting for can see its approvals" })
        return found.approval
      })

      const pending = Effect.fn("ApprovalService.pending")(function* (me: PersonId, before: number | null = null) {
        const rows = yield* sql<ApprovalRow>`
          SELECT ${prefixed}
          FROM approvals a JOIN bots b ON b.id = a.bot_id JOIN bot_turns t ON t.id = a.turn_id
          WHERE COALESCE(t.runner_person_id, b.owner_id) = ${me} AND a.state = 'pending'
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
          WHERE id = ${approvalId} AND state = 'pending' RETURNING ${sql.unsafe(COLUMNS)}`
        return row ? toApproval(row) : null
      }, Effect.orDie)

      const expireForTurn = Effect.fn("ApprovalService.expireForTurn")(function* (turnId: TurnId) {
        const t = yield* now
        const rows = yield* sql<ApprovalRow>`
          UPDATE approvals SET state = 'expired', decided_at = ${t}
          WHERE turn_id = ${turnId} AND state = 'pending' AND tool <> ${SEND_OUTSIDE_TOOL}
            -- Nawah's own (a held post, approvals_request) outlive the turn: the owner decides them later.
            AND t3_request_id NOT LIKE 'nawah:%'
          RETURNING ${sql.unsafe(COLUMNS)}`
        return rows.map(toApproval)
      }, Effect.orDie)

      const messageOf = (approvalId: ApprovalId) =>
        sql<{ id: string }>`SELECT id FROM messages WHERE kind = 'approval' AND ref = ${approvalId} LIMIT 1`.pipe(
          Effect.map((rows) => rows[0]?.id ?? null),
          Effect.orDie,
        )

      const isAllowed = Effect.fn("ApprovalService.isAllowed")(function* (
        botId: BotId,
        tool: string,
        summary: string,
        runnerPersonId: PersonId | null,
      ) {
        const rows = yield* sql`
          SELECT 1 FROM approval_rules
          WHERE bot_id = ${botId} AND tool = ${tool} AND (pattern IS NULL OR pattern = ${normalize(summary)})
            AND person_id IS NOT DISTINCT FROM ${runnerPersonId} LIMIT 1`
        return rows.length > 0
      }, Effect.orDie)

      const addRule = Effect.fn("ApprovalService.addRule")(function* (
        botId: BotId,
        tool: string,
        pattern: string,
        by: PersonId,
        runnerPersonId: PersonId | null,
      ) {
        const t = yield* now
        yield* sql`
          INSERT INTO approval_rules (id, bot_id, tool, pattern, created_by, created_at, person_id)
          SELECT ${newId("x")}, ${botId}, ${tool}, ${pattern}, ${by}, ${t}, ${runnerPersonId}
          WHERE NOT EXISTS (
            SELECT 1 FROM approval_rules WHERE bot_id = ${botId} AND tool = ${tool} AND pattern = ${pattern}
              AND person_id IS NOT DISTINCT FROM ${runnerPersonId})`
      }, Effect.orDie)

      const botOwner = (botId: BotId) =>
        sql<{ ownerId: string }>`SELECT owner_id FROM bots WHERE id = ${botId}`.pipe(
          Effect.map((r) => r[0]?.ownerId ?? null),
          Effect.orDie,
        )

      const rules = Effect.fn("ApprovalService.rules")(function* (me: PersonId, botId: BotId) {
        const owner = yield* botOwner(botId)
        if (owner === null) return yield* new NotFound({ what: "bot", id: botId })
        if (owner !== me) {
          const [runner] = yield* sql`SELECT 1 FROM bot_runners WHERE bot_id = ${botId} AND person_id = ${me}`.pipe(
            Effect.orDie,
          )
          if (!runner) return yield* new Forbidden({ message: "Only the Bot's owner can see its rules" })
        }
        const rows = yield* sql<RuleRow>`
          SELECT id, bot_id, tool, pattern, created_by, created_at FROM approval_rules
          WHERE bot_id = ${botId} AND person_id IS NOT DISTINCT FROM ${owner === me ? null : me}
          ORDER BY created_at, id LIMIT 200`.pipe(Effect.orDie)
        return rows.map(toRule)
      })

      const removeRule = Effect.fn("ApprovalService.removeRule")(function* (me: PersonId, ruleId: ApprovalRuleId) {
        const [rule] = yield* sql<{ botId: string; personId: string | null }>`
          SELECT bot_id, person_id FROM approval_rules WHERE id = ${ruleId}`.pipe(Effect.orDie)
        if (!rule) return yield* new NotFound({ what: "rule", id: ruleId })
        const allowed = rule.personId === null ? (yield* botOwner(rule.botId as BotId)) === me : rule.personId === me
        if (!allowed) return yield* new Forbidden({ message: "Only the Bot's owner can remove its rules" })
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
