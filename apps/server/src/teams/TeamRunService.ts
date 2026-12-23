import {
  Forbidden,
  Invalid,
  NotFound,
  type BotId,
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
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { MessageService } from "../messages/MessageService.ts"
import { dedupe, newId, now } from "../util.ts"
import type { Origin } from "../bots/threads.ts"
import { admit, minLevel, owedBy, type StepRow, type TurnLevel } from "./limits.ts"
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
  /** The message is the turn's finished reply: for an outside person, it goes back to the Bot that asked for it. */
  readonly finished?: boolean
}

/** One Bot to wake for a run: `Bot.Trigger` with `team`. */
export interface TeamWake {
  readonly botId: BotId
  readonly conversationId: ConversationId
  readonly messageId: MessageId
  readonly team: {
    readonly runId: TeamRunId
    /** The step reserved for it; the Bot attaches its turn there (or gives it back). */
    readonly step: number
    readonly askedBy: BotId
    /** The starter's level: the step runs at most at this. */
    readonly level: TurnLevel
    /** The starter: the turn's asker, for caps, approvals and who may stop it. */
    readonly askerId: PersonId
    readonly origin: Origin
    readonly contactId: string | null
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
    /** A step's turn ended: the run is done when nothing of it is still going. */
    turnEnded(runId: TeamRunId): Effect.Effect<void>
    /** A person wrote in the Thread: its run ends. */
    personSpoke(conversationId: ConversationId, rootMessageId: MessageId): Effect.Effect<void>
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

      const RUN_COLUMNS = sql.unsafe(
        "id, conversation_id, root_message_id, starter_id, starter_level, origin, contact_id, first_bot_id, state, limits, max_steps, pair_floor, pending, started_at, ended_at",
      )

      const row = (runId: string) =>
        sql<RunRow>`SELECT ${RUN_COLUMNS} FROM team_runs WHERE id = ${runId}`.pipe(
          Effect.map((r) => r[0] ?? null),
          Effect.orDie,
        )

      const stepRows = (runId: string) =>
        sql<
          StepRow & { turnId: string | null }
        >`SELECT position, bot_id, asked_by, answers, turn_id FROM team_steps WHERE run_id = ${runId} ORDER BY position`.pipe(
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

      /**
       * Reserves steps for `targets` within the run's limits; at a limit the run waits for Continue with the rest
       * pending, and a system message from the author says so. Runs inside the Thread's lock.
       */
      const admitInto = Effect.fnUntraced(function* (
        r: RunRow,
        author: BotId,
        messageId: MessageId,
        targets: ReadonlyArray<string>,
        /** The request `targets[0]` made that the message answers: it ends work, so no limit holds it back. */
        answers: number | null = null,
      ) {
        const steps = yield* stepRows(r.id)
        const { admitted, held, hit } =
          answers !== null
            ? { admitted: targets, held: [], hit: null }
            : admit({ author, targets, steps, limits: r.limits, maxSteps: r.maxSteps, pairFloor: r.pairFloor })
        // What a Bot hands on goes no higher than its own turns in the run did: another person's Bot, asked by the
        // owner's, has the owner's level nowhere.
        const own = yield* sql<{ level: TurnLevel }>`
          SELECT DISTINCT t.level FROM team_steps s JOIN bot_turns t ON t.id = s.turn_id
          WHERE s.run_id = ${r.id} AND s.bot_id = ${author}`
        const level = own.reduce((lowest, o) => minLevel(lowest, o.level), r.starterLevel)
        const t = yield* now
        const wakes: Array<TeamWake> = admitted.map((botId, i) => ({
          botId: botId as BotId,
          conversationId: r.conversationId as ConversationId,
          messageId,
          team: {
            runId: r.id as TeamRunId,
            step: steps.length + i,
            askedBy: author,
            level,
            askerId: r.starterId as PersonId,
            origin: r.origin,
            contactId: r.contactId,
          },
        }))
        for (const w of wakes)
          yield* sql`INSERT INTO team_steps (run_id, position, bot_id, turn_id, asked_by, answers, started_at)
                     VALUES (${r.id}, ${w.team.step}, ${w.botId}, NULL, ${author}, ${answers}, ${t})`
        if (hit !== null) {
          const pending = { messageId, authorBotId: author, botIds: held }
          yield* sql`UPDATE team_runs SET state = 'limit', pending = ${JSON.stringify(pending)}::jsonb WHERE id = ${r.id}`
        }
        return { wakes, hit }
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

      const handoff = Effect.fn("TeamRunService.handoff")(function* (input: HandoffInput) {
        if (input.threadRootId === null) return []
        const rootId = input.threadRootId
        const [msg] = yield* sql<{ mentions: ReadonlyArray<{ memberId: string; start: number }> }>`
          SELECT mentions FROM messages WHERE id = ${input.messageId} AND deleted_at IS NULL`
        const mentioned = dedupe(
          [...(msg?.mentions ?? [])]
            .sort((a, b) => a.start - b.start)
            .map((m) => m.memberId)
            .filter((id) => id.startsWith("b_") && id !== input.authorBotId),
        )
        // A member reads the answer in the Thread; an outside person gets only what the Bot that asked makes of it.
        const answering = input.finished === true && input.contactId !== null && input.teamRunId !== null
        if (mentioned.length === 0 && !answering) return []
        // Members of the conversation whose askAccess lets the author ask them (the author's roster).
        const askable = new Set(
          (yield* rosterOfTurn(input.turnId).pipe(Effect.provideService(SqlClient.SqlClient, sql))).map((e) => e.botId),
        )
        const targets = mentioned.filter((id) => askable.has(id as BotId))
        if (targets.length === 0 && !answering) return []

        const outcome = yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* lockThread(rootId)
            let r: RunRow | null = input.teamRunId ? yield* row(input.teamRunId) : null
            // A stopped run, or one waiting at its limit, hands nothing on.
            if (r && (r.state === "stopped" || r.state === "limit")) return null
            if (r && r.state === "done") r = null
            const owed = r && answering ? owedBy(yield* stepRows(r.id), input.authorBotId, input.turnId) : null
            const others = targets.filter((id) => id !== owed?.askedBy)
            if (r && owed && others.length === 0)
              return { r, ...(yield* admitInto(r, input.authorBotId, input.messageId, [owed.askedBy!], owed.position)) }
            if (targets.length === 0) return null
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
            const result = yield* admitInto(r, input.authorBotId, input.messageId, targets)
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

      const turnEnded = Effect.fn("TeamRunService.turnEnded")(function* (runId: TeamRunId) {
        yield* settle(runId)
      }, Effect.orDie)

      const personSpoke = Effect.fn("TeamRunService.personSpoke")(function* (
        conversationId: ConversationId,
        rootMessageId: MessageId,
      ) {
        const t = yield* now
        const ended = yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* lockThread(rootMessageId)
            return yield* sql<{ id: string }>`
              UPDATE team_runs SET state = 'done', ended_at = ${t}, pending = NULL
              WHERE conversation_id = ${conversationId} AND root_message_id = ${rootMessageId}
                AND state IN ('running', 'limit')
              RETURNING id`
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
                r.pending.authorBotId as BotId,
                r.pending.messageId as MessageId,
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

      return TeamRunService.of({ handoff, attach, turnEnded, personSpoke, get, stop, ofBot, continue: continue_ })
    }),
  )
}
