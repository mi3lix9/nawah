import {
  Forbidden,
  Invalid,
  NotFound,
  type BotId,
  type ConnectorId,
  type ConversationId,
  type MessageId,
  type PersonId,
  type TeamLimits,
  type TeamRun,
  type TeamRunId,
  type TeamRunState,
  type TurnId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type SqlError, type Statement } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { MessageService } from "../messages/MessageService.ts"
import { dedupe, newId, now } from "../util.ts"
import type { Origin } from "../bots/threads.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { admit, minLevel, type StepRow, type TurnLevel } from "./limits.ts"
import { type Event, type LastTurn, type Reason, type RequestState, transition } from "./requestMachine.ts"
import { rosterOfTurn } from "./roster.ts"

/** A Bot's reply (or `bots_ask` message) that may hand work on: the message, and the turn that wrote it. */
export interface HandoffInput {
  readonly conversationId: ConversationId
  /** The message whose @mentions are read. */
  readonly messageId: MessageId
  /** The Thread it is in; a main-flow message (a "single" bot-chat) starts no run. */
  readonly threadRootId: MessageId | null
  readonly authorBotId: BotId
  /** The author's turn, and what it ran at. */
  readonly turnId: TurnId
  readonly level: TurnLevel
  readonly askerId: PersonId
  readonly teamRunId: TeamRunId | null
  /** Whose words the author's turn acts on: so does every step after it. */
  readonly origin: Origin
  /** The outside person the author's turn answers; null: members. */
  readonly contactId: string | null
}

/** The turn that asks, and the request it works on itself. `pastLimit`: it is told when the run's steps are used up. */
interface Asks {
  readonly turnId: TurnId
  readonly requestId: string | null
  readonly pastLimit: boolean
}

/** One Bot to wake for a run: `Bot.Trigger` with `team`. */
export interface TeamWake {
  readonly botId: BotId
  readonly conversationId: ConversationId
  readonly messageId: MessageId
  readonly team: {
    readonly runId: TeamRunId
    /** The step reserved for it; the Bot attaches its turn there (or gives it back). null: it is told an answer. */
    readonly step: number | null
    readonly askedBy: BotId
    /** The starter's level: the step runs at most at this. */
    readonly level: TurnLevel
    /** The starter: the turn's asker, for caps, approvals and who may stop it. */
    readonly askerId: PersonId
    readonly origin: Origin
    readonly contactId: string | null
    /** The request between Bots this turn works on; null outside one. */
    readonly requestId: string | null
    /** The request whose outcome it is told; null: it is asked. */
    readonly answers: string | null
  }
}

/** A turn of a run to stop, and its Bot's owner (who may stop any turn of it). */
export interface RunTurn {
  readonly botId: BotId
  readonly turnId: TurnId
  readonly ownerId: PersonId
}

interface RunRow {
  readonly id: string
  readonly conversationId: string
  readonly rootMessageId: string
  readonly starterId: string
  readonly starterLevel: TurnLevel
  readonly origin: Origin
  readonly contactId: string | null
  readonly firstBotId: string
  readonly state: TeamRunState
  readonly limits: TeamLimits
  readonly maxSteps: number
  readonly pairFloor: number
  readonly pending: { messageId: string; authorBotId: string; botIds: ReadonlyArray<string> } | null
  readonly startedAt: number
  readonly endedAt: number | null
}

interface RequestRow {
  readonly id: string
  readonly runId: string
  readonly askerBotId: string
  readonly botId: string
  readonly parentId: string | null
  readonly state: RequestState
  readonly messageId: string
  readonly answerMessageId: string | null
}

export interface RequestOutcome {
  readonly state: RequestState
  readonly reason: Reason | null
  /** The Bot that was asked. */
  readonly name: string
}

/**
 * How long a Bot's computer may be away before whoever asked it is told. As long as `approvals_request` waits: a laptop
 * that sleeps or changes networks is back by then, and the outside person may still be there to be told something. An
 * Approval has no limit: its owner decides when they can.
 */
export const OFFLINE_LIMIT_MS = 10 * 60_000
/** A step between two transactions is over by then. */
const SETTLED_MS = 60_000

const IN_FLIGHT = ["queued", "starting", "running", "awaiting-approval"]

/**
 * Team runs (specs/bot-platform/SPEC.md §4): Bots handing work to each other by @mention in a Thread. This service
 * decides and records; the Bot entity and the handlers wake and stop the Bots it names.
 */
export class TeamRunService extends Context.Service<
  TeamRunService,
  {
    /** Which mentioned Bots to wake for a finished reply: starts or continues the Thread's run, holds back at a limit. */
    handoff(input: HandoffInput): Effect.Effect<ReadonlyArray<TeamWake>>
    /** A woken Bot queued its turn for a reserved step (`turnId`), or didn't (null). false: the run is over, don't run it. */
    attach(runId: TeamRunId, step: number, turnId: TurnId | null): Effect.Effect<boolean>
    /**
     * A turn ended, or won't come (`reason`: why, where its state doesn't say): its request may close, and the run is
     * done when nothing of it is still going. Answers whom to wake.
     */
    turnEnded(turnId: TurnId, reason?: Reason): Effect.Effect<ReadonlyArray<TeamWake>>
    /** A Bot didn't take the turn it was woken for. Answers whom to wake. */
    refused(team: TeamWake["team"], reason: Reason): Effect.Effect<ReadonlyArray<TeamWake>>
    /** In the transaction that queues the asker's turn: false when it was told already, or a person took over. */
    told(requestId: string): Effect.Effect<boolean>
    /** What became of a request, for the prompt of the turn that is told; null: gone. */
    outcome(requestId: string): Effect.Effect<RequestOutcome | null>
    /** The Bot is being deleted: whoever asked it is told, what it asked for is dropped. Answers whom to wake. */
    botLeaves(botId: BotId): Effect.Effect<ReadonlyArray<TeamWake>>
    /**
     * Requests that no turn's end will close: the Bot's computer has been away for `OFFLINE_LIMIT_MS`, or the server
     * went down in between. Answers whom to wake.
     */
    sweep: Effect.Effect<ReadonlyArray<TeamWake>>
    /**
     * A person wrote in the Thread: its run ends, and what Bots asked each other in it is dropped. `internal`: an
     * outside person doesn't see it, so a run for them goes on.
     */
    personSpoke(conversationId: ConversationId, rootMessageId: MessageId, internal: boolean): Effect.Effect<void>
    /** The Thread's latest run, for a member of the conversation. */
    get(
      actor: PersonId,
      conversationId: ConversationId,
      rootMessageId: MessageId,
    ): Effect.Effect<TeamRun | null, NotFound | Forbidden>
    /** Stops the run (its starter, a Bot owner in it, or an owner or admin of the room's Group): the turns to stop. */
    stop(
      actor: PersonId,
      runId: TeamRunId,
    ): Effect.Effect<{ run: TeamRun; turns: ReadonlyArray<RunTurn> }, NotFound | Forbidden>
    /** A Bot's latest runs (ones with a step by it), newest first, at most `limit`: its activity. No access check. */
    ofBot(botId: BotId, limit?: number): Effect.Effect<ReadonlyArray<TeamRun>>
    /** The starter lets a run past its limit go on: the held-back handoff is woken. */
    continue(
      actor: PersonId,
      runId: TeamRunId,
    ): Effect.Effect<{ run: TeamRun; wakes: ReadonlyArray<TeamWake> }, NotFound | Forbidden | Invalid>
  }
>()("@nawah/server/teams/TeamRunService") {
  static readonly layer = Layer.effect(
    TeamRunService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const registry = yield* ConnectorRegistry

      const RUN_COLUMNS = sql.unsafe(
        "id, conversation_id, root_message_id, starter_id, starter_level, origin, contact_id, first_bot_id, state, limits, max_steps, pair_floor, pending, started_at, ended_at",
      )

      const row = (runId: string) =>
        sql<RunRow>`SELECT ${RUN_COLUMNS} FROM team_runs WHERE id = ${runId}`.pipe(
          Effect.map((r) => r[0] ?? null),
          Effect.orDie,
        )

      const stepRows = (runId: string) =>
        sql<StepRow>`SELECT position, bot_id, asked_by FROM team_steps WHERE run_id = ${runId} ORDER BY position`.pipe(
          Effect.orDie,
        )

      const view = Effect.fnUntraced(function* (r: RunRow) {
        const steps = yield* sql<{
          botId: string
          turnId: string
          askedBy: string | null
          messageId: string | null
          state: string | null
          startedAt: number
          endedAt: number | null
        }>`
          SELECT s.bot_id, s.turn_id, s.asked_by, t.reply_message_id AS message_id, t.state, s.started_at, t.ended_at
          FROM team_steps s LEFT JOIN bot_turns t ON t.id = s.turn_id
          WHERE s.run_id = ${r.id} AND s.turn_id IS NOT NULL ORDER BY s.position`.pipe(Effect.orDie)
        return {
          id: r.id as TeamRunId,
          conversationId: r.conversationId as ConversationId,
          rootMessageId: r.rootMessageId as MessageId,
          starterId: r.starterId as PersonId,
          state: r.state,
          steps: steps.map((s) => ({
            botId: s.botId as BotId,
            turnId: s.turnId as TurnId,
            askedBy: s.askedBy as BotId | null,
            messageId: s.messageId as MessageId | null,
            state: s.state ?? "queued",
            startedAt: s.startedAt,
            endedAt: s.endedAt,
          })),
          maxSteps: r.maxSteps,
          startedAt: r.startedAt,
          endedAt: r.endedAt,
        } satisfies TeamRun
      })

      /** Tells the conversation's people the run as it is now. */
      const announce = Effect.fnUntraced(function* (runId: string) {
        const r = yield* row(runId)
        if (!r) return null
        const run = yield* view(r)
        const audience = yield* conversations.participantPersons(r.conversationId as ConversationId)
        yield* events.publish(audience, { _tag: "TeamRunUpserted", run })
        return run
      })

      /** What a Bot hands on goes no higher than its own turns in the run did: another person's Bot never gets the owner's. */
      const levelOf = (r: RunRow, botIds: ReadonlyArray<string>) =>
        sql<{ level: TurnLevel }>`
          SELECT DISTINCT level FROM bot_turns WHERE team_run_id = ${r.id} AND ${sql.in("bot_id", botIds)}`.pipe(
          Effect.map((own) => own.reduce((lowest, o) => minLevel(lowest, o.level), r.starterLevel)),
        )

      const wakeFor = (
        r: RunRow,
        level: TurnLevel,
        w: Pick<TeamWake, "botId" | "messageId"> & Pick<TeamWake["team"], "step" | "askedBy" | "requestId" | "answers">,
      ): TeamWake => ({
        botId: w.botId,
        conversationId: r.conversationId as ConversationId,
        messageId: w.messageId,
        team: {
          runId: r.id as TeamRunId,
          step: w.step,
          askedBy: w.askedBy,
          level,
          askerId: r.starterId as PersonId,
          origin: r.origin,
          contactId: r.contactId,
          requestId: w.requestId,
          answers: w.answers,
        },
      })

      // ---- requests between Bots, for an outside person (requestMachine.ts) --------------------------------

      const requestRow = (requestId: string) =>
        sql<RequestRow>`
          SELECT id, run_id, asker_bot_id, bot_id, parent_id, state, message_id, answer_message_id
          FROM team_requests WHERE id = ${requestId}`.pipe(Effect.map((rows) => rows[0] ?? null))

      /** Wakes whoever made a closed request, for whatever it was working on itself. */
      const tell = Effect.fnUntraced(function* (requestId: string) {
        const q = yield* requestRow(requestId)
        const r = q && (yield* row(q.runId))
        if (!q || !r) return []
        const level = yield* levelOf(r, [q.askerBotId, q.botId])
        return [
          wakeFor(r, level, {
            botId: q.askerBotId as BotId,
            messageId: (q.answerMessageId ?? q.messageId) as MessageId,
            step: null,
            askedBy: q.botId as BotId,
            requestId: q.parentId,
            answers: q.id,
          }),
        ]
      })

      /** One transition, with the row locked, so a request closes once. `event` reads its facts under the lock. */
      const move = Effect.fnUntraced(function* (requestId: string, event: Effect.Effect<Event, SqlError.SqlError>) {
        const next = yield* sql.withTransaction(
          Effect.gen(function* () {
            const [q] = yield* sql<{ state: RequestState }>`
              SELECT state FROM team_requests WHERE id = ${requestId} FOR UPDATE`
            const step = q ? transition(q.state, yield* event) : null
            if (step === null) return null
            const t = yield* now
            yield* sql`
              UPDATE team_requests SET state = ${step.state}, answer_message_id = ${step.answer}, reason = ${step.reason},
                closed_at = ${t}, told_at = ${step.tell ? null : t} WHERE id = ${requestId}`
            return step
          }),
        )
        return next?.tell ? yield* tell(requestId) : []
      })

      /** Where the asked Bot's work on a request is. */
      const workOn = (requestId: string, reason?: Reason) =>
        Effect.gen(function* () {
          const [w] = yield* sql<{ going: boolean }>`
            SELECT EXISTS (SELECT 1 FROM bot_turns WHERE request_id = ${requestId} AND ended_at IS NULL)
              OR EXISTS (SELECT 1 FROM team_requests WHERE parent_id = ${requestId} AND told_at IS NULL)
              OR EXISTS (SELECT 1 FROM bot_turns t JOIN approvals a ON a.turn_id = t.id
                         WHERE t.request_id = ${requestId} AND a.state = 'pending' AND a.wake_on_decide) AS going`
          const [last] = yield* sql<LastTurn>`
            SELECT t.state, CASE WHEN m.body <> '' THEN m.id END AS message_id,
                   EXISTS (SELECT 1 FROM team_requests WHERE asked_in = t.id)
                     OR EXISTS (SELECT 1 FROM approvals a WHERE a.turn_id = t.id AND a.wake_on_decide) AS asked
            FROM bot_turns t LEFT JOIN messages m ON m.id = t.reply_message_id AND m.deleted_at IS NULL
            WHERE t.request_id = ${requestId} AND t.ended_at IS NOT NULL ORDER BY t.id DESC LIMIT 1`
          return { _tag: "Worked", going: w!.going, last: last ?? null, reason } satisfies Event
        })

      const check = (requestId: string, reason?: Reason) => move(requestId, workOn(requestId, reason))
      const refuse = (requestId: string, reason: Reason) =>
        move(requestId, Effect.succeed({ _tag: "Refused", reason } as const))

      /** A person took over these runs. An outcome nobody was told yet is dropped too. */
      const dropRequests = Effect.fnUntraced(function* (where: Statement.Fragment) {
        const ids = yield* sql<{ id: string }>`SELECT id FROM team_requests WHERE told_at IS NULL AND ${where}`
        for (const { id } of ids) yield* move(id, Effect.succeed({ _tag: "TakenOver" } as const))
        yield* sql`UPDATE team_requests SET told_at = ${yield* now} WHERE told_at IS NULL AND ${where}`
      })

      /** Nobody is there to be told: what the Bot that asked was asked for itself can't be answered either. */
      const giveUpTelling = Effect.fnUntraced(function* (requestId: string) {
        if (!(yield* told(requestId))) return []
        const q = yield* requestRow(requestId)
        const wakes = q?.parentId ? yield* check(q.parentId) : []
        if (q) yield* settle(q.runId)
        return wakes
      })

      const told = (requestId: string) =>
        Effect.gen(function* () {
          const rows = yield* sql`
            UPDATE team_requests SET told_at = ${yield* now}
            WHERE id = ${requestId} AND told_at IS NULL AND state IN ('answered', 'failed') RETURNING id`
          return rows.length > 0
        }).pipe(Effect.orDie)

      /**
       * Reserves steps for `targets` within the run's limits. For members, at a limit the run waits for Continue with the
       * rest pending, and a system message from the author says so. For an outside person each target gets a request, and
       * the rest are answered at once: nobody there could press Continue. Runs inside the Thread's lock.
       */
      const admitInto = Effect.fnUntraced(function* (
        r: RunRow,
        from: { readonly botId: BotId; readonly messageId: MessageId; readonly asks: Asks | null },
        targets: ReadonlyArray<string>,
      ) {
        const { botId: author, messageId, asks } = from
        const steps = yield* stepRows(r.id)
        const { admitted, held, hit } = admit({
          author,
          targets,
          steps,
          limits: r.limits,
          maxSteps: r.maxSteps,
          pairFloor: r.pairFloor,
        })
        const level = yield* levelOf(r, [author])
        const t = yield* now
        const ask = Effect.fnUntraced(function* (botId: string) {
          if (asks === null) return null
          const id = newId("tq")
          yield* sql`
            INSERT INTO team_requests (id, run_id, asker_bot_id, bot_id, asked_in, parent_id, contact_id, message_id, state, asked_at)
            VALUES (${id}, ${r.id}, ${author}, ${botId}, ${asks.turnId}, ${asks.requestId}, ${r.contactId}, ${messageId}, 'open', ${t})`
          return id
        })
        const wakes: Array<TeamWake> = []
        for (const [i, botId] of admitted.entries()) {
          const step = steps.length + i
          yield* sql`INSERT INTO team_steps (run_id, position, bot_id, turn_id, asked_by, started_at)
                     VALUES (${r.id}, ${step}, ${botId}, NULL, ${author}, ${t})`
          wakes.push(
            wakeFor(r, level, {
              botId: botId as BotId,
              messageId,
              step,
              askedBy: author,
              requestId: yield* ask(botId),
              answers: null,
            }),
          )
        }
        if (asks !== null) {
          if (asks.pastLimit) for (const botId of held) wakes.push(...(yield* refuse((yield* ask(botId))!, "limit")))
        } else if (hit !== null) {
          const pending = { messageId, authorBotId: author, botIds: held }
          yield* sql`UPDATE team_runs SET state = 'limit', pending = ${JSON.stringify(pending)}::jsonb WHERE id = ${r.id}`
        }
        return { wakes, hit: asks === null ? hit : null }
      })

      /** Serializes runs of one Thread (a new run, a handoff, a person's message) for the transaction. */
      const lockThread = (rootMessageId: string) => sql`SELECT pg_advisory_xact_lock(hashtext(${rootMessageId}))`

      /** The system message offering Continue, from the Bot whose handoff hit the limit. */
      const limitNotice = (r: RunRow, author: BotId) =>
        messages
          .send({
            conversationId: r.conversationId as ConversationId,
            authorId: author,
            body: "Bots paused here: this team run reached its limit. The person who started it can let it continue.",
            clientId: null,
            threadRootId: r.rootMessageId as MessageId,
            alsoSentToRoom: false,
            kind: "system",
            ref: `team-limit:${r.id}`,
          })
          .pipe(Effect.ignoreCause)

      /** The turn that asks for an outside person, and which of `targets` it may ask with this message; null: members. */
      const asksOf = Effect.fnUntraced(function* (
        input: HandoffInput,
        targets: ReadonlyArray<string>,
        isReply: boolean,
      ) {
        if (input.contactId === null) return { asks: null, targets }
        const [turn] = yield* sql<{
          requestId: string | null
          state: RequestState | null
          askerBotId: string | null
          toldReason: Reason | null
          asked: ReadonlyArray<string>
        }>`
          SELECT t.request_id, q.state, q.asker_bot_id, a.reason AS told_reason,
                 ARRAY(SELECT bot_id FROM team_requests WHERE asked_in = t.id) AS asked
          FROM bot_turns t LEFT JOIN team_requests q ON q.id = t.request_id LEFT JOIN team_requests a ON a.id = t.answers
          WHERE t.id = ${input.turnId}`
        // A person took over, or whoever asked was told already.
        if (!turn || (turn.requestId !== null && turn.state !== "open")) return { asks: null, targets: [] }
        const asks: Asks = {
          turnId: input.turnId,
          requestId: turn.requestId,
          // Told once that the steps are used up; `bots_ask` says so itself.
          pastLimit: isReply && turn.toldReason !== "limit",
        }
        return {
          asks,
          targets: targets.filter(
            // One request for a Bot and turn; naming whoever asked in the reply is answering them.
            (id) => !turn.asked.includes(id) && !(isReply && id === turn.askerBotId),
          ),
        }
      })

      const handoff = Effect.fn("TeamRunService.handoff")(function* (input: HandoffInput) {
        if (input.threadRootId === null) return []
        const rootId = input.threadRootId
        const [msg] = yield* sql<{ mentions: ReadonlyArray<{ memberId: string; start: number }>; kind: string }>`
          SELECT mentions, kind FROM messages WHERE id = ${input.messageId} AND deleted_at IS NULL`
        const mentioned = dedupe(
          [...(msg?.mentions ?? [])]
            .sort((a, b) => a.start - b.start)
            .map((m) => m.memberId)
            .filter((id) => id.startsWith("b_") && id !== input.authorBotId),
        )
        if (mentioned.length === 0) return []
        // Members of the conversation whose askAccess lets the author ask them (the author's roster).
        const askable = new Set(
          (yield* rosterOfTurn(input.turnId).pipe(Effect.provideService(SqlClient.SqlClient, sql))).map((e) => e.botId),
        )
        const { asks, targets } = yield* asksOf(
          input,
          mentioned.filter((id) => askable.has(id as BotId)),
          msg!.kind === "bot-reply",
        )
        if (targets.length === 0) return []

        const outcome = yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* lockThread(rootId)
            let r: RunRow | null = input.teamRunId ? yield* row(input.teamRunId) : null
            // A stopped run, or one waiting at its limit, hands nothing on.
            if (r && (r.state === "stopped" || r.state === "limit")) return null
            if (r && r.state === "done") r = null
            if (!r) {
              // Two Bots answering the same person's message join one run, never one above this turn's level or with other
              // words in it.
              const [open] = yield* sql<RunRow>`
                SELECT ${RUN_COLUMNS} FROM team_runs
                WHERE conversation_id = ${input.conversationId} AND root_message_id = ${rootId} AND state = 'running'
                  AND starter_id = ${input.askerId} AND origin = ${input.origin}
                  AND contact_id IS NOT DISTINCT FROM ${input.contactId}
                  AND (starter_level = ${input.level} OR starter_level = 'user')
                ORDER BY started_at DESC LIMIT 1`
              r = open ?? null
            }
            const t = yield* now
            if (!r) {
              const [author] = yield* sql<{ teamLimits: TeamLimits }>`
                SELECT team_limits FROM bots WHERE id = ${input.authorBotId}`
              if (!author) return null
              const id = newId("tr")
              const [created] = yield* sql<RunRow>`
                INSERT INTO team_runs (id, conversation_id, root_message_id, starter_id, starter_level, origin, contact_id, first_bot_id, state,
                                       limits, max_steps, started_at)
                VALUES (${id}, ${input.conversationId}, ${rootId}, ${input.askerId}, ${input.level}, ${input.origin}, ${input.contactId}, ${input.authorBotId},
                        'running', ${JSON.stringify(author.teamLimits)}::jsonb, ${author.teamLimits.steps}, ${t})
                RETURNING ${RUN_COLUMNS}`
              r = created!
            }
            // The author's own turn is a step of the run (the first one, when it starts here).
            const [known] = yield* sql`SELECT 1 FROM team_steps WHERE run_id = ${r.id} AND turn_id = ${input.turnId}`
            if (!known) {
              const [{ n }] = (yield* sql<{ n: number }>`
                SELECT count(*)::int AS n FROM team_steps WHERE run_id = ${r.id}`) as [{ n: number }]
              yield* sql`INSERT INTO team_steps (run_id, position, bot_id, turn_id, asked_by, started_at)
                         VALUES (${r.id}, ${n}, ${input.authorBotId}, ${input.turnId}, NULL, ${t})`
              yield* sql`UPDATE bot_turns SET team_run_id = ${r.id} WHERE id = ${input.turnId} AND team_run_id IS NULL`
            }
            const result = yield* admitInto(r, { botId: input.authorBotId, messageId: input.messageId, asks }, targets)
            return { r, ...result }
          }),
        )
        if (outcome === null) return []
        if (outcome.hit !== null) yield* limitNotice(outcome.r, input.authorBotId)
        yield* announce(outcome.r.id)
        return outcome.wakes
      }, Effect.orDie)

      /** Done once nothing of the run is reserved or in flight. */
      const settle = Effect.fnUntraced(function* (runId: string) {
        const t = yield* now
        const ended = yield* sql`
          UPDATE team_runs r SET state = 'done', ended_at = ${t}
          WHERE r.id = ${runId} AND r.state = 'running'
            AND NOT EXISTS (SELECT 1 FROM team_steps s WHERE s.run_id = r.id AND s.turn_id IS NULL)
            AND NOT EXISTS (SELECT 1 FROM bot_turns bt WHERE bt.team_run_id = r.id
                              -- Its state moves on before what it hands on is decided.
                              AND (bt.state IN ${sql.in(IN_FLIGHT)} OR bt.ended_at IS NULL))
            AND NOT EXISTS (SELECT 1 FROM team_requests q WHERE q.run_id = r.id AND q.told_at IS NULL)
          RETURNING id`
        if (ended.length > 0) yield* announce(runId)
        return ended.length > 0
      })

      const attach = Effect.fn("TeamRunService.attach")(function* (
        runId: TeamRunId,
        step: number,
        turnId: TurnId | null,
      ) {
        if (turnId === null) {
          yield* sql`DELETE FROM team_steps WHERE run_id = ${runId} AND position = ${step} AND turn_id IS NULL`
          yield* settle(runId)
          return false
        }
        const live = yield* sql`
          UPDATE team_steps s SET turn_id = ${turnId}
          FROM team_runs r WHERE r.id = s.run_id AND s.run_id = ${runId} AND s.position = ${step}
            AND s.turn_id IS NULL AND r.state = 'running'
          RETURNING s.position`
        if (live.length === 0) return false
        yield* sql`UPDATE bot_turns SET team_run_id = ${runId} WHERE id = ${turnId}`
        yield* announce(runId)
        return true
      }, Effect.orDie)

      const turnEnded = Effect.fn("TeamRunService.turnEnded")(function* (turnId: TurnId, reason?: Reason) {
        const [turn] = yield* sql<{ teamRunId: string | null; requestId: string | null }>`
          SELECT team_run_id, request_id FROM bot_turns WHERE id = ${turnId}`
        const wakes = turn?.requestId ? yield* check(turn.requestId, reason) : []
        if (turn?.teamRunId) yield* settle(turn.teamRunId)
        return wakes
      }, Effect.orDie)

      const refused = Effect.fn("TeamRunService.refused")(function* (team: TeamWake["team"], reason: Reason) {
        if (team.answers !== null) return yield* giveUpTelling(team.answers)
        const wakes = team.requestId === null ? [] : yield* refuse(team.requestId, reason)
        if (team.step !== null) yield* attach(team.runId, team.step, null)
        return wakes
      }, Effect.orDie)

      const outcome = Effect.fn("TeamRunService.outcome")(function* (requestId: string) {
        const [found] = yield* sql<RequestOutcome>`
          SELECT q.state, q.reason, COALESCE(a.display_name, 'The Bot you asked') AS name
          FROM team_requests q LEFT JOIN accounts a ON a.id = q.bot_id WHERE q.id = ${requestId}`
        return found ?? null
      }, Effect.orDie)

      const botLeaves = Effect.fn("TeamRunService.botLeaves")(function* (botId: BotId) {
        yield* dropRequests(sql`asker_bot_id = ${botId}`)
        const asked = yield* sql<{
          id: string
        }>`SELECT id FROM team_requests WHERE bot_id = ${botId} AND state = 'open'`
        const wakes: Array<TeamWake> = []
        for (const { id } of asked) wakes.push(...(yield* refuse(id, "unavailable")))
        return wakes
      }, Effect.orDie)

      const sweep = Effect.gen(function* () {
        const t = yield* now
        const [away, settled] = [t - OFFLINE_LIMIT_MS, t - SETTLED_MS]
        const stale = yield* sql<{ id: string; connectorId: string | null; busy: boolean }>`
          SELECT q.id, b.connector_id, EXISTS (SELECT 1 FROM bot_turns WHERE request_id = q.id AND ended_at IS NULL) AS busy
          FROM team_requests q LEFT JOIN bots b ON b.id = q.bot_id
          WHERE q.state = 'open' AND q.asked_at < ${away}
            -- It waits for others, not for its own computer.
            AND NOT EXISTS (SELECT 1 FROM team_requests c WHERE c.parent_id = q.id AND c.told_at IS NULL)
            AND NOT EXISTS (
              SELECT 1 FROM bot_turns x LEFT JOIN approvals a ON a.turn_id = x.id AND a.wake_on_decide
              WHERE x.request_id = q.id AND (a.state = 'pending' OR a.decided_at > ${settled} OR x.ended_at > ${settled}
                OR (x.ended_at IS NULL AND x.started_at > ${away})))
          LIMIT 100`
        const wakes: Array<TeamWake> = []
        for (const q of stale) {
          const online = q.connectorId !== null && (yield* registry.isOnline(q.connectorId as ConnectorId))
          wakes.push(...(yield* q.busy && !online ? refuse(q.id, "offline") : check(q.id)))
        }
        const untold = yield* sql<{ id: string }>`
          SELECT id FROM team_requests WHERE state IN ('answered', 'failed') AND told_at IS NULL AND closed_at < ${settled}
          LIMIT 100`
        for (const { id } of untold) wakes.push(...(yield* tell(id)))
        return wakes
      }).pipe(Effect.orDie, Effect.withSpan("TeamRunService.sweep"))

      const personSpoke = Effect.fn("TeamRunService.personSpoke")(function* (
        conversationId: ConversationId,
        rootMessageId: MessageId,
        internal: boolean,
      ) {
        const t = yield* now
        const ended = yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* lockThread(rootMessageId)
            const over = yield* sql<{ id: string }>`
              UPDATE team_runs SET state = 'done', ended_at = ${t}, pending = NULL
              WHERE conversation_id = ${conversationId} AND root_message_id = ${rootMessageId}
                AND state IN ('running', 'limit') AND (contact_id IS NULL OR NOT ${internal})
              RETURNING id`
            for (const r of over) yield* dropRequests(sql`run_id = ${r.id}`)
            return over
          }),
        )
        for (const r of ended) yield* announce(r.id)
      }, Effect.orDie)

      /** The run, for someone who may see the conversation. */
      const visible = Effect.fnUntraced(function* (actor: PersonId, runId: TeamRunId) {
        const r = yield* row(runId)
        if (!r) return yield* new NotFound({ what: "team run", id: runId })
        const seen = yield* conversations.require(r.conversationId as ConversationId, actor).pipe(Effect.option)
        if (seen._tag === "None") return yield* new NotFound({ what: "team run", id: runId })
        return r
      })

      const get = Effect.fn("TeamRunService.get")(function* (
        actor: PersonId,
        conversationId: ConversationId,
        rootMessageId: MessageId,
      ) {
        yield* conversations.require(conversationId, actor)
        const [r] = yield* sql<RunRow>`
          SELECT ${RUN_COLUMNS} FROM team_runs
          WHERE conversation_id = ${conversationId} AND root_message_id = ${rootMessageId}
          ORDER BY started_at DESC LIMIT 1`.pipe(Effect.orDie)
        return r ? yield* view(r) : null
      })

      const stop = Effect.fn("TeamRunService.stop")(function* (actor: PersonId, runId: TeamRunId) {
        const r = yield* visible(actor, runId)
        const [may] = yield* sql<{ ok: boolean }>`
          SELECT (
            ${actor} = ${r.starterId}
            OR EXISTS (SELECT 1 FROM team_steps s JOIN bots b ON b.id = s.bot_id WHERE s.run_id = ${runId} AND b.owner_id = ${actor})
            OR EXISTS (SELECT 1 FROM rooms ro JOIN group_members gm ON gm.group_id = ro.group_id
                       WHERE ro.conversation_id = ${r.conversationId} AND gm.member_id = ${actor} AND gm.role IN ('owner', 'admin'))
          ) AS ok`.pipe(Effect.orDie)
        if (!may?.ok)
          return yield* new Forbidden({
            message: "Only who started this, a Bot's owner in it, or a room admin can stop it",
          })
        const t = yield* now
        yield* sql`
          UPDATE team_runs SET state = 'stopped', ended_at = ${t}, pending = NULL
          WHERE id = ${runId} AND state IN ('running', 'limit')`.pipe(Effect.orDie)
        yield* dropRequests(sql`run_id = ${runId}`).pipe(Effect.orDie)
        // Reserved steps no Bot has taken yet are gone: nothing will run them.
        yield* sql`DELETE FROM team_steps WHERE run_id = ${runId} AND turn_id IS NULL`.pipe(Effect.orDie)
        const turns = yield* sql<{ botId: string; turnId: string; ownerId: string }>`
          SELECT t.bot_id, t.id AS turn_id, b.owner_id FROM bot_turns t JOIN bots b ON b.id = t.bot_id
          WHERE t.team_run_id = ${runId} AND t.state IN ${sql.in(IN_FLIGHT)}`.pipe(Effect.orDie)
        const run = (yield* announce(runId).pipe(Effect.orDie))!
        return {
          run,
          turns: turns.map((x) => ({
            botId: x.botId as BotId,
            turnId: x.turnId as TurnId,
            ownerId: x.ownerId as PersonId,
          })),
        }
      })

      const continue_ = Effect.fn("TeamRunService.continue")(function* (actor: PersonId, runId: TeamRunId) {
        const r0 = yield* visible(actor, runId)
        if (r0.starterId !== actor)
          return yield* new Forbidden({ message: "Only the person who started this can let it continue" })
        const outcome = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockThread(r0.rootMessageId)
              const r = yield* row(runId)
              if (!r || r.state !== "limit") return null
              const [{ n }] = (yield* sql<{ n: number }>`
                SELECT count(*)::int AS n FROM team_steps WHERE run_id = ${runId}`) as [{ n: number }]
              // Another full set of steps, and ping-pong counted afresh from here.
              const [next] = yield* sql<RunRow>`
                UPDATE team_runs SET state = 'running', max_steps = ${n + r.limits.steps}, pair_floor = ${n}, pending = NULL
                WHERE id = ${runId} RETURNING ${RUN_COLUMNS}`
              if (!r.pending) return { r: next!, wakes: [] as ReadonlyArray<TeamWake>, hit: null }
              const result = yield* admitInto(
                next!,
                {
                  botId: r.pending.authorBotId as BotId,
                  messageId: r.pending.messageId as MessageId,
                  asks: null,
                },
                r.pending.botIds,
              )
              return { r: next!, ...result }
            }),
          )
          .pipe(Effect.orDie)
        if (outcome === null) return yield* new Invalid({ message: "This team run isn't waiting to continue" })
        if (outcome.hit !== null && r0.pending) yield* limitNotice(outcome.r, r0.pending.authorBotId as BotId)
        // Nothing to wake: the run is over unless something of it still runs.
        if (outcome.wakes.length === 0) yield* settle(runId).pipe(Effect.orDie)
        const run = (yield* announce(runId).pipe(Effect.orDie))!
        return { run, wakes: outcome.wakes }
      })

      const ofBot = Effect.fn("TeamRunService.ofBot")(function* (botId: BotId, limit = 10) {
        const rows = yield* sql<RunRow>`
          SELECT ${RUN_COLUMNS} FROM team_runs r
          WHERE EXISTS (SELECT 1 FROM team_steps s WHERE s.run_id = r.id AND s.bot_id = ${botId})
          ORDER BY started_at DESC, id DESC LIMIT ${limit}`.pipe(Effect.orDie)
        return yield* Effect.forEach(rows, view)
      })

      return TeamRunService.of({
        handoff,
        attach,
        turnEnded,
        refused,
        told,
        outcome,
        botLeaves,
        sweep,
        personSpoke,
        get,
        stop,
        ofBot,
        continue: continue_,
      })
    }),
  )
}
