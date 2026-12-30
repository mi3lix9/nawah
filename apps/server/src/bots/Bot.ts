import {
  known,
  AiCompany,
  ApiError,
  CONSENT_REF,
  Answers,
  AutomationId as AutomationIdSchema,
  AutomationRunId as AutomationRunIdSchema,
  Approval,
  ApprovalAction,
  ApprovalDecision,
  ConnectorId as ConnectorIdSchema,
  ApprovalId,
  CAPABILITY_BOT_SKILLS,
  CAPABILITY_MODE_CAP,
  CAPABILITY_RESUME,
  Conflict,
  ConversationId,
  DEFAULT_GATES,
  FAILURES,
  inertImports,
  Forbidden,
  Invalid,
  isOutsideMember,
  MessageId,
  NotFound,
  PersonId,
  PrivateMessageId,
  RateLimited,
  ReadingId,
  standInLimit,
  T3Decision,
  T3ProjectId as T3ProjectIdSchema,
  TeamRunId,
  TurnEvent,
  TurnId,
  turnMode,
  BotId as BotIdSchema,
  type ApprovalReason,
  type AutomationId,
  type AutomationRunId,
  type BotId,
  type ConnectorCommand,
  type ConnectorId,
  type Gates,
  type Initiative,
  type Recipe,
  type T3RequestId,
  type T3ThreadId,
} from "@nawah/contracts"
import { Cause, Effect, Schedule, Schema, Semaphore } from "effect"
import { Entity } from "effect/cluster"
import { Rpc } from "effect/rpc"
import { SqlClient } from "effect/sql"
import { asksForOutside, BotGates } from "../connections/BotGates.ts"
import { OutsideOutbox } from "../connections/OutsideOutbox.ts"
import { readableFor, UNKNOWN_CONTACT } from "../connections/received.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { buildFollowUpPrompt, buildWakePrompt } from "../automations/prompt.ts"
import { SKIP_WORDS, skipReason } from "../automations/schedule.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { mayRead, mayReadMessage } from "../consent/mayRead.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { type ContentRow, textOf } from "../messages/content.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { PrivateMessages } from "../summaries/PrivateMessages.ts"
import { ReadingService } from "../summaries/ReadingService.ts"
import { SummaryThreads } from "../summaries/SummaryThreads.ts"
import { SUMMARY_CAPABILITIES, summaryFolder } from "../summaries/shared.ts"
import { readSkillsRow } from "../templates/source.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { asMember, asPerson, newId, now, sha256 } from "../util.ts"
import { ApprovalService, SEND_OUTSIDE_TOOL } from "./ApprovalService.ts"
import { BotPlaces } from "./BotPlaces.ts"
import { BotRequests } from "./BotRequests.ts"
import { BotService, type BotRow } from "./BotService.ts"
import { NO_CARD, postCards, tellOwner } from "./cards.ts"
import { allowedIn, defaultRoom } from "./kinds.ts"
import { isThirdParty, Origin, readsInternal, scratchOf, threadFor, type ThreadSource } from "./threads.ts"
import { TeamRunService, type TeamWake } from "../teams/TeamRunService.ts"
import { REASONS, type Reason } from "../teams/requestMachine.ts"
import { minLevel, type TurnLevel } from "../teams/limits.ts"
import { rosterOfTurn } from "../teams/roster.ts"
import {
  buildPrompt,
  CONTEXT_LIMIT,
  contextBlock,
  LEFT_OUT,
  PIN_LIMIT,
  placeBlock,
  turnText,
  type Line,
} from "./prompt.ts"
import { checkAnswers, prefixOf, wholeText } from "./rules.ts"
import { initial, statusOf, transition, type Effect as MachineEffect, type Event, type Machine } from "./turnMachine.ts"

/**
 * One entity per Bot (key: botId, SPEC §8.2). It keeps a FIFO of triggers and runs one turn at a
 * time. The turn's rules live in `turnMachine.ts`; this file runs the effects it asks for.
 * All state changes happen under one lock, because connector events arrive on other fibers.
 */
export const Bot = Entity.make("Bot", [
  Rpc.make("Trigger", {
    payload: {
      conversationId: ConversationId,
      messageId: MessageId,
      /** The owner let this one turn through (a request answered "once" or "always"): it runs at level `user`. */
      granted: Schema.optionalKey(Schema.Boolean),
      /**
       * A team handoff (SPEC bot-platform §4): another Bot's reply mentioned this one. The turn runs for the run's
       * starter, at most at their level, and fills the step the run reserved for it.
       */
      team: Schema.optionalKey(
        Schema.Struct({
          runId: TeamRunId,
          step: Schema.NullOr(Schema.Int),
          askedBy: BotIdSchema,
          level: Schema.Literals(["owner", "trusted", "user"]),
          askerId: PersonId,
          origin: Origin,
          contactId: Schema.NullOr(Schema.String),
          requestId: Schema.NullOr(Schema.String),
          answers: Schema.NullOr(Schema.String),
        }),
      ),
    },
  }),
  /**
   * An automation fired (specs/bot-platform/SPEC.md §3): a turn with no person's trigger message. It joins the same
   * FIFO as `Trigger`, runs on the owner's computer at owner level, and records its outcome on the run.
   */
  Rpc.make("Wake", {
    payload: {
      automationId: AutomationIdSchema,
      runId: AutomationRunIdSchema,
      reason: Schema.String,
      /** Replaces the run's stored payload (a webhook body, the event's message). */
      payload: Schema.optionalKey(Schema.String),
    },
  }),
  /**
   * A reading is due (specs/bot-summaries/SPEC.md §2). It joins the FIFO as a turn nobody sees: it posts nothing, and
   * the first tool it uses or approval it asks for ends it.
   */
  Rpc.make("Read", { payload: { readingId: ReadingId } }),
  /** A person's private follow-up (§1), run the same way, at their level and within their hourly limit. */
  Rpc.make("PrivateAsk", { payload: { id: PrivateMessageId }, error: ApiError }),
  /** `approvals_request` from the running turn: an Approval for the owner that isn't one of T3's own requests. */
  Rpc.make("Ask", {
    payload: { turnId: TurnId, kind: Schema.String, summary: Schema.String },
    success: ApprovalId,
    error: ApiError,
  }),
  Rpc.make("Stop", { payload: { turnId: TurnId, actor: PersonId }, error: ApiError }),
  Rpc.make("Decide", {
    payload: { approvalId: ApprovalId, decision: ApprovalDecision, actor: PersonId },
    success: Approval,
    error: ApiError,
  }),
  Rpc.make("Answer", {
    payload: { approvalId: ApprovalId, answers: Answers, actor: PersonId },
    success: Approval,
    error: ApiError,
  }),
  /** A "single" bot-chat starts over: the next turn gets a new T3 thread. Owner only, while no turn waits there. */
  Rpc.make("NewConversation", { payload: { conversationId: ConversationId, actor: PersonId }, error: ApiError }),
  /** The Bot is being deleted: stop its running turn and forget its queue. */
  Rpc.make("Retire"),
  /** Moves the Bot to another computer or project, already checked (`BotService.planMove`). */
  Rpc.make("Move", {
    payload: {
      connectorId: ConnectorIdSchema,
      t3ProjectId: Schema.NullOr(T3ProjectIdSchema),
      t3ProjectName: Schema.NullOr(Schema.String),
      keepModel: Schema.Boolean,
      company: AiCompany,
    },
    /** How many Always-allow rules ended with it. */
    success: Schema.Int,
  }),
  /** Its kind changed, or it left a place with its owner: turns where it may not be any more stop. */
  Rpc.make("PlacesChanged"),
  /** The Bot's computer came up (or went down). */
  Rpc.make("ConnectorUp", { payload: { connectorId: Schema.optionalKey(ConnectorIdSchema) } }),
  /** `forGood`: its owner removed the computer. */
  Rpc.make("ConnectorDown", {
    payload: { connectorId: Schema.optionalKey(ConnectorIdSchema), forGood: Schema.optionalKey(Schema.Boolean) },
  }),
  /** `noCard`: the event asks approval for a call of Nawah's own tools that needs none (mcp/cards.ts). */
  Rpc.make("TurnEvent", {
    payload: {
      event: TurnEvent,
      noCard: Schema.optionalKey(Schema.Boolean),
      /** One that asks: what its card says it will do. */
      action: Schema.optionalKey(ApprovalAction),
    },
  }),
])

/** Why a turn didn't run, or a held post can't go out, after the Bot left. */
const NOT_THERE = FAILURES["bot-not-there"]
const HIDDEN = FAILURES["group-hidden"]

type PlaceHere = Effect.Success<ReturnType<BotPlaces["Service"]["at"]>>

/** What a turn nobody sees works for (specs/bot-summaries/SPEC.md §1–2). */
type SummaryTask =
  | {
      readonly kind: "reading"
      readonly id: ReadingId
      /** Set on the second try, after a reply that was no `ReadingDraft`: the T3 thread to go on in. */
      readonly retry?: { readonly t3ThreadId: T3ThreadId; readonly connectorId: ConnectorId }
    }
  | { readonly kind: "ask"; readonly id: PrivateMessageId }

/** A summary turn nobody watches is stopped after this long, so it can't hold up the people waiting for the Bot. */
const SUMMARY_TURN_LIMIT = "10 minutes"

/**
 * The agent did more than write. What a summary turn reads was written by other people, and a read that needs no
 * approval shows only as its step: whatever the turn says after one can't be trusted (specs/bot-summaries/SPEC.md §2).
 */
const actedOn = (event: TurnEvent): boolean =>
  (event._tag === "Step" && event.step.kind !== "error") ||
  event._tag === "ApprovalRequested" ||
  event._tag === "QuestionAsked" ||
  event._tag === "Html"

/** Triggers a Bot keeps waiting; one more gets "busy" instead of a turn. */
export const MAX_QUEUE = 50

interface Queued {
  readonly turnId: TurnId
  readonly conversationId: ConversationId
  readonly triggerMessageId: MessageId
  /**
   * The thread every message of this turn goes in: the trigger itself if it was top-level, else its thread's root.
   * null: the main flow, for a top-level message in a "single" bot-chat.
   */
  readonly threadRootId: MessageId | null
  /** The Bot isn't a participant here: summoned by a mention under its guest access (SPEC §8.2). */
  readonly guest: boolean
  /** Set when the turn was requeued after it had begun: its reply message already exists. */
  readonly replyId: MessageId | null
  /** What the asker was when the turn was queued: its caps apply (the owner's turns have none). */
  readonly level: TurnLevel
  /** The author of the trigger: they may stop the turn. */
  readonly askerId: PersonId
  /** Whose words it acts on. A third party's (`isThirdParty`) runs at level `user`, scoped to where it runs. */
  readonly origin: Origin
  /**
   * The outside person it answers (`UNKNOWN_CONTACT`: nobody can say who); null: it answers members. Whatever such a turn
   * reads, its prompt, T3 thread, title and tools, is held to them. What follows from a turn keeps it.
   */
  readonly contactId: string | null
  /** The team run this turn is a step of, and the Bot whose mention woke it (its reply's "asked by"). */
  readonly teamRunId: TeamRunId | null
  readonly askedBy: BotId | null
  /** The request between Bots it works on, and the one whose outcome it is told (teams/requestMachine.ts). */
  readonly requestId: string | null
  readonly answers: string | null
  /** Set on a wake turn (an automation, or a follow-up after an Approval): there is no person's trigger. */
  readonly wake: WakeInfo | null
  /** The trigger message exists. A deferred wake turn posts its anchor only once it has something to show. */
  readonly anchored: boolean
  /** Set on a reading or a private follow-up: nothing of the turn ever reaches `messages`, the Inbox or an Approval. */
  readonly summary: SummaryTask | null
}

/** What a wake turn needs beyond a normal one (specs/bot-platform/SPEC.md §3). */
interface WakeInfo {
  /** null: a follow-up after an Approval was decided, with no automation behind it. */
  readonly runId: AutomationRunId | null
  readonly automationId: AutomationId | null
  readonly name: string
  /** The trigger's kind, for the reply's chip ("weekly", "check-in", …). */
  readonly kind: string
  readonly reason: string
  /** Nothing is posted until the run has something to say. */
  readonly defer: boolean
  /** `wake_done { notify: false }` keeps the run quiet. */
  readonly silenceable: boolean
  /** Target `quiet`: only the activity list shows the run. */
  readonly quiet: boolean
  /** A new T3 thread each run (`thread: "fresh"`, every check-in). */
  readonly fresh: boolean
  /** The Thread the anchor goes in (an `in-place` event's); null: the anchor starts its own Thread. */
  readonly placeRoot: MessageId | null
  /** proactivePost gate: the post goes here only after the owner's Approval. */
  readonly postTo: { readonly conversationId: ConversationId; readonly placeRoot: MessageId | null } | null
  /** A follow-up: the turn that asked, and its Thread. */
  readonly follows: { readonly turnId: TurnId; readonly threadRootId: MessageId | null } | null
}

/** What a follow-up turn needs of the turn whose Approval was decided. */
interface FollowedTurn extends Pick<
  Queued,
  | "turnId"
  | "triggerMessageId"
  | "threadRootId"
  | "guest"
  | "level"
  | "askerId"
  | "origin"
  | "contactId"
  | "teamRunId"
  | "requestId"
> {
  readonly state: string
  readonly summary: string
  readonly wakeOnDecide: boolean
  readonly quiet: boolean
  /** Its trigger is an internal note in a room with a Connection. */
  readonly internal: boolean
}

/** What a wake's anchor and reply chip show. */
type WakeLabel = Pick<WakeInfo, "automationId" | "name" | "kind" | "reason">

/** Marks an Approval that Nawah asks itself (not one of T3's requests): `nawah:post:<runId>`, `nawah:ask:<id>`. */
const NAWAH_REQUEST = "nawah:"

interface Run extends Queued {
  /** The computer it started on. */
  readonly connectorId: ConnectorId
  /** Why the mode it started in asks (`turnMode`). */
  asks: ApprovalReason
  /**
   * Which of the owner's Always-allow rules may answer for them: "exact" for other people's turns, "none" for an
   * outside person's, for one woken by someone else's payload, and where the mode is a Group's limit.
   */
  rules: "all" | "exact" | "none"
  replyId: MessageId | null
  /** A deferred wake turn's trigger and Thread are set once its anchor is posted. */
  triggerMessageId: MessageId
  threadRootId: MessageId | null
  anchored: boolean
  t3ThreadId: T3ThreadId | null
  /** T3's id of the message that started it. null: its connector can't pick the turn up after a restart. */
  t3MessageId: string | null
  machine: Machine
  /** The reply text so far (T3 sends the whole text each time). */
  text: string
  /** T3 request ids already handled, so a repeated request doesn't ask twice. */
  readonly seen: Set<string>
  /** T3 request id -> the whole text of what it asked, when that is certain: what "Always allow" keeps. */
  readonly texts: Map<string, string>
  /** Its Bot moved to another computer: cut short, not wrong. */
  moved?: true
}

/** What `bot_turns.waiting` keeps of a run that waits for an Approval; the rest is read from its approvals. */
type Waiting = Omit<Run, "machine" | "seen" | "texts">

export const BotEntityLayer = Bot.toLayer(
  Effect.gen(function* () {
    const botId = String((yield* Entity.CurrentAddress).entityId) as BotId
    const sql = yield* SqlClient.SqlClient
    const workspace = yield* Workspace
    const { rules } = yield* OwnerSettingsRef
    const bots = yield* BotService
    const approvals = yield* ApprovalService
    const access = yield* BotAccess
    const requests = yield* BotRequests
    const places = yield* BotPlaces
    const registry = yield* ConnectorRegistry
    const messages = yield* MessageService
    const conversations = yield* ConversationService
    const inbox = yield* InboxService
    const events = yield* LiveEvents
    const teams = yield* TeamRunService
    const client = yield* Bot.client
    // Connections (specs/bot-platform/SPEC.md §5–6): gates and replies that go out.
    const gates = yield* BotGates
    const outbox = yield* OutsideOutbox
    const automations = yield* AutomationService
    const readings = yield* ReadingService
    const privateMessages = yield* PrivateMessages
    const summaryThreads = yield* SummaryThreads
    const scope = yield* Effect.scope
    const lock = Semaphore.makeUnsafe(1)

    const queue: Array<Queued> = []
    let current: Run | null = null
    /** The running turn, while its computer was away and it still waits to be picked up; and the one being picked up. */
    let suspended: Run | null = null
    let resuming: Run | null = null
    let online = false
    /** The computer the Bot runs on. */
    let home = "" as ConnectorId
    let lastStatus = ""

    const requireBot = Effect.fnUntraced(function* () {
      const bot = yield* bots.load(botId)
      if (!bot) return yield* Effect.die(new NotFound({ what: "bot", id: botId }))
      return bot
    })

    const refreshStatus = Effect.gen(function* () {
      const s = statusOf({ online, current: current?.machine.state ?? null, waiting: queue.length })
      const key = JSON.stringify(s)
      if (key === lastStatus) return
      lastStatus = key
      yield* bots.setStatus(botId, s)
    })

    // ---- effects -----------------------------------------------------------

    /** Closes an approval's card for everyone and clears the owner's Inbox item. */
    const closeApproval = Effect.fnUntraced(function* (approval: Approval, label: string) {
      const found = yield* approvals.find(approval.id)
      for (const id of yield* approvals.messagesOf(approval.id)) yield* messages.setBody(id as MessageId, label, false)
      const t = yield* now
      yield* sql`UPDATE inbox_items SET read_at = ${t} WHERE approval_id = ${approval.id} AND read_at IS NULL`
      if (found) yield* events.publish([found.ownerId], { _tag: "ApprovalUpserted", approval })
    })

    /** Wakes the Bots a handoff named. Not awaited: each Bot takes its own lock. */
    const wake = (wakes: ReadonlyArray<TeamWake>) =>
      wakes.length === 0
        ? Effect.void
        : Effect.forEach(
            wakes,
            (w) =>
              client(w.botId)
                .Trigger({ conversationId: w.conversationId, messageId: w.messageId, team: w.team })
                .pipe(Effect.ignoreCause),
            { discard: true },
          ).pipe(Effect.forkIn(scope), Effect.asVoid)

    /** A turn of a team ended, or won't come: the Bots that waited for it hear it. */
    const turnEnded = (turnId: TurnId, reason?: Reason) => teams.turnEnded(turnId, reason).pipe(Effect.flatMap(wake))

    /** Turns that are over here while T3 may still run them: no other turn starts before T3 was told to stop. */
    const owed = new Map<TurnId, { readonly connectorId: ConnectorId; readonly t3ThreadId: T3ThreadId }>()
    const stopping = new Set<TurnId>()
    const stopOwedHere = () => [...owed.values()].some((o) => o.connectorId === home)

    /**
     * Stops T3's run of a turn that is over, if its computer is there; else `ConnectorUp` tries again. T3 that refuses
     * for a minute won't be asked again, but no turn goes on in that T3 thread.
     */
    const settleStop = (turnId: TurnId): Effect.Effect<void> =>
      Effect.gen(function* () {
        const { connectorId, t3ThreadId } = owed.get(turnId)!
        const outcome = yield* registry
          .send(connectorId, (commandId) => ({ _tag: "Stop", commandId, turnId, t3ThreadId }), "20 seconds")
          .pipe(
            Effect.flatMap((r) => (r.ok ? Effect.succeed("stopped" as const) : Effect.fail(r))),
            Effect.catchTag("ConnectorOffline", () => Effect.succeed("away" as const)),
            Effect.retry(Schedule.spaced("3 seconds")),
            Effect.timeoutOrElse({ duration: "60 seconds", orElse: () => Effect.succeed("refused" as const) }),
          )
        stopping.delete(turnId)
        if (outcome === "away") {
          // Back already: its `ConnectorUp` saw this one under way.
          return (yield* registry.isOnline(connectorId)) ? yield* settleStops : undefined
        }
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            yield* sql`UPDATE bot_turns SET stop_owed = false WHERE id = ${turnId}`
            if (outcome === "refused")
              yield* sql`UPDATE bot_turns SET moved_away = true WHERE bot_id = ${botId} AND t3_thread_id = ${t3ThreadId}`
            owed.delete(turnId)
            yield* pump
          }),
        )
      }).pipe(
        Effect.catchCause((cause) => {
          stopping.delete(turnId)
          return Effect.logError(`bot ${botId} couldn't stop turn ${turnId}`, cause)
        }),
      )
    const settleStops: Effect.Effect<void> = Effect.suspend(() =>
      Effect.forEach(
        [...owed.keys()].filter((id) => !stopping.has(id)),
        (id) => {
          stopping.add(id)
          return settleStop(id).pipe(Effect.forkIn(scope))
        },
        { discard: true },
      ),
    )
    /** T3's run of this turn must end, now or when its computer is back. */
    const oweStop = Effect.fnUntraced(function* (turnId: TurnId, connectorId: ConnectorId, t3ThreadId: T3ThreadId) {
      yield* sql`UPDATE bot_turns SET stop_owed = true WHERE id = ${turnId}`
      owed.set(turnId, { connectorId, t3ThreadId })
      yield* settleStops
    }, Effect.orDie)

    /** Sends a command nobody waits for (the turn already moved on); a failure only means the computer is gone. */
    const sendQuietly = (connectorId: ConnectorId, build: Parameters<typeof registry.send>[1]) =>
      registry.send(connectorId, build, "20 seconds").pipe(Effect.ignoreCause, Effect.forkIn(scope), Effect.asVoid)

    // ---- summary turns (readings and private follow-ups) ----------------------

    const maySummarize = (task: SummaryTask) =>
      task.kind === "reading" ? readings.mayRun(botId, task.id) : privateMessages.mayRun(botId, task.id)

    /** `Lost`: the turn was cut short, not wrong. */
    const endSummary = (task: SummaryTask, how: "Failed" | "Lost") =>
      task.kind === "reading" ? readings.end(botId, task.id, how) : privateMessages.end(botId, task.id, null)

    /** May this turn run in its conversation now? */
    const mayRun = (q: Queued) =>
      Effect.gen(function* () {
        // A suspended owner's Bots answer nobody.
        if (bot0 && !(yield* workspace.acts(bot0.ownerId))) return false
        return (
          (yield* allowedIn(sql, botId, q.conversationId)) && (q.summary === null || (yield* maySummarize(q.summary)))
        )
      })

    /**
     * Starts a summary turn: always asking, with no notes and no recipe, in a folder that holds nothing of any other chat.
     */
    const startSummary = Effect.fnUntraced(function* (run: Run, task: SummaryTask) {
      const bot = yield* requireBot()
      const folder = summaryFolder(botId, run.conversationId, task.kind === "ask" ? run.askerId : null)
      // Asked again here: the turn may have waited while the computer went back to an older connector. And a Bot from
      // before such handles were reserved may hold this one: then the folder is its own, never ours.
      const [able] = yield* sql`
        SELECT 1 FROM connectors WHERE id = ${run.connectorId} AND capabilities @> ${SUMMARY_CAPABILITIES}::jsonb
          AND NOT EXISTS (SELECT 1 FROM accounts WHERE handle = ${folder})`
      const begun = !able
        ? null
        : task.kind === "ask"
          ? yield* privateMessages.begin(botId, task.id, { id: run.turnId, connectorId: run.connectorId })
          : task.retry === undefined
            ? yield* readings.begin(botId, task.id)
            : task.retry.connectorId === run.connectorId
              ? yield* readings.beginAgain(botId, task.id, task.retry.t3ThreadId)
              : null
      yield* sql`UPDATE bot_turns SET runtime_mode = 'approval-required', t3_thread_id = ${begun?.t3ThreadId ?? null}
                 WHERE id = ${run.turnId}`
      if (begun === null) return yield* Effect.forkIn(startFailed(run, NOT_THERE), scope).pipe(Effect.asVoid)
      yield* launch(
        run,
        {
          projectId: null,
          botHandle: folder,
          t3ThreadId: begun.t3ThreadId as T3ThreadId | null,
          // Other people wrote it: nothing in it may name a file for the agent to read in.
          title: inertImports(begun.title),
          text: inertImports(begun.text),
          runtimeMode: "approval-required",
          model: bot.model,
          // Nobody reads a summary's thread in T3: it holds other people's words, and goes soon.
          hideInT3: true,
        },
        Effect.void,
      )
      yield* Effect.sleep(SUMMARY_TURN_LIMIT).pipe(
        Effect.andThen(
          lock.withPermits(1)(
            Effect.suspend(() => (current === run ? step(run, { _tag: "StopRequested" }) : Effect.void)),
          ),
        ),
        Effect.forkIn(scope),
      )
    })

    /** Puts a summary turn in the queue. It has no trigger message, so its row gets an id that names none. */
    const queueSummary = Effect.fnUntraced(function* (
      task: SummaryTask,
      turn: Pick<Queued, "conversationId" | "askerId" | "level">,
      where: "first" | "last",
    ) {
      const turnId = newId("t") as TurnId
      const triggerMessageId = newId("m") as MessageId
      // Nobody asked for a reading: it works on what others wrote.
      const origin: Origin = task.kind === "reading" ? "event" : "person"
      yield* sql`
        INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, in_flow, guest, state, level, asker_id,
                               connector_id, started_at, summary_kind, summary_id, origin)
        VALUES (${turnId}, ${botId}, ${turn.conversationId}, ${triggerMessageId}, false, false, 'queued', ${turn.level},
                ${turn.askerId}, ${home}, ${yield* now}, ${task.kind}, ${task.id}, ${origin})`
      const queued: Queued = {
        turnId,
        conversationId: turn.conversationId,
        triggerMessageId,
        threadRootId: null,
        guest: false,
        replyId: null,
        level: turn.level,
        askerId: turn.askerId,
        origin,
        contactId: null,
        teamRunId: null,
        askedBy: null,
        requestId: null,
        answers: null,
        wake: null,
        anchored: false,
        summary: task,
      }
      if (where === "first") queue.unshift(queued)
      else queue.push(queued)
    })

    /** The reply of a summary turn that ran to its end without using anything. */
    const finishSummary = Effect.fnUntraced(function* (run: Run, task: SummaryTask, text: string) {
      if (task.kind === "ask") return yield* privateMessages.end(botId, task.id, text)
      const kept = yield* readings.finish(botId, task.id, text, task.retry === undefined && run.t3ThreadId !== null)
      if (kept === "again")
        // It runs next, once this turn has ended.
        yield* queueSummary(
          { kind: "reading", id: task.id, retry: { t3ThreadId: run.t3ThreadId!, connectorId: run.connectorId } },
          run,
          "first",
        )
    })

    /** What a summary turn does with an effect of the machine; null: what every turn does. */
    const summaryEffect = (run: Run, task: SummaryTask, eff: MachineEffect): Effect.Effect<void, unknown> | null => {
      switch (eff._tag) {
        case "SendStart":
          return startSummary(run, task)
        case "Finalize":
          return Effect.suspend(() =>
            eff.outcome === "completed"
              ? finishSummary(run, task, eff.text ?? "")
              : endSummary(task, eff.outcome === "interrupted" || run.moved ? "Lost" : "Failed"),
          )
        case "CreateReply":
        case "SetReplyText":
        // Never reached: `actedOn` ends the turn first.
        case "PostStep":
        case "PostHtml":
        case "CreateApproval":
        case "AutoRespond":
          return Effect.void
        case "SaveThread":
        case "SendStop":
        case "ExpirePending":
        case "EndTurn":
        // Never reached: a lost computer ends the turn (`ConnectorDown`).
        case "Requeue":
          return null
      }
    }

    // ---- wake turns (automations) ---------------------------------------------

    /** The "Scheduled" / "Check-in" chip on a reply an automation started. */
    const setChip = (messageId: MessageId, wake: WakeLabel) =>
      wake.automationId === null
        ? Effect.void
        : sql`UPDATE messages SET automation = ${JSON.stringify({ id: wake.automationId, name: wake.name, kind: wake.kind })}::jsonb
              WHERE id = ${messageId}`.pipe(Effect.orDie, Effect.asVoid)

    /** The system message a wake turn's reply threads under (ref `automation-run`): it stands in for a trigger. */
    const postAnchor = (
      conversationId: ConversationId,
      placeRoot: MessageId | null,
      wake: WakeLabel,
      as: { readonly guest?: boolean; readonly visibility?: "all" | "internal" } = {},
    ) =>
      messages
        .send({
          conversationId,
          authorId: botId,
          body: `${wake.name} · ${wake.reason}`.slice(0, 300),
          clientId: null,
          threadRootId: placeRoot,
          alsoSentToRoom: false,
          kind: "system",
          ref: "automation-run",
          ...as,
        })
        .pipe(Effect.orDie)

    /** A deferred wake turn posts its anchor the first time something must show (a reply, an Approval card). */
    const ensureAnchor = (run: Run): Effect.Effect<void> =>
      Effect.gen(function* () {
        if (run.anchored || run.wake === null) return
        const anchor = yield* postAnchor(run.conversationId, run.wake.placeRoot, run.wake)
        run.triggerMessageId = anchor.id
        run.threadRootId = run.wake.placeRoot ?? anchor.id
        run.anchored = true
        yield* sql`UPDATE bot_turns SET trigger_message_id = ${anchor.id}, thread_root_id = ${run.threadRootId}
                 WHERE id = ${run.turnId}`.pipe(Effect.orDie)
      })

    /** An Approval for the owner: its card, their Inbox, their live event. null: refused, there is nowhere to ask them. */
    const askOwner = (
      run: Run,
      ask: {
        readonly t3RequestId: string
        readonly tool: string
        readonly summary: string
        readonly detail: string | null
        readonly questions?: Approval["questions"] | undefined
        readonly reason: ApprovalReason
        readonly similar?: string | null | undefined
        readonly action?: ApprovalAction | null | undefined
      },
    ): Effect.Effect<Approval | null> =>
      Effect.gen(function* () {
        const bot = yield* requireBot()
        const approval = yield* approvals.create({
          botId,
          turnId: run.turnId,
          conversationId: run.conversationId,
          t3RequestId: ask.t3RequestId as T3RequestId,
          tool: ask.tool,
          summary: ask.summary,
          detail: ask.detail,
          ...(ask.questions ? { questions: ask.questions } : {}),
          reason: ask.reason,
          similar: ask.similar ?? null,
          action: ask.action ?? null,
        })
        const shown = yield* postCards({ sql, messages, conversations }, approval, {
          ownerId: bot.ownerId,
          threadRootId: run.threadRootId,
          guest: run.guest,
        })
        if (!shown) {
          const refused = yield* approvals.settle(approval.id, "denied", asPerson(botId))
          if (refused) yield* closeApproval(refused, "Denied")
          yield* tellOwner({ inbox, events }, bot.ownerId, botId, `${bot.displayName} stopped. ${NO_CARD}`)
          return null
        }
        const [item] = yield* inbox.create([
          {
            personId: bot.ownerId,
            kind: "approval",
            actorId: asMember(botId),
            conversationId: run.conversationId,
            approvalId: approval.id,
            preview: `${bot.displayName} needs approval: ${ask.summary}`.slice(0, 140),
          },
        ])
        yield* events.publish([bot.ownerId], { _tag: "ApprovalUpserted", approval })
        if (item) yield* events.publish([bot.ownerId], { _tag: "InboxCreated", item })
        return approval
      }).pipe(Effect.catchTag("SqlError", Effect.die))

    /** The turn needed an Approval nobody can give: it ends here, on its computer too. */
    const refuse = Effect.fnUntraced(function* (run: Run) {
      if (run.t3ThreadId !== null) yield* oweStop(run.turnId, run.connectorId, run.t3ThreadId)
      yield* apply(run, { _tag: "Failed", reason: NO_CARD })
    })

    /** Of a message `m`: this turn may read it. */
    const readable = ({ origin, contactId }: Run) =>
      sql`(${mayReadMessage(sql, botId)} AND ${
        contactId === null
          ? sql`(${readsInternal(origin)} OR m.visibility <> 'internal')`
          : readableFor(sql, botId, contactId)
      })`

    /**
     * The prompt of a wake turn: "Woken by: …", the automation's prompt, scratch, notes and payload. The notes are the
     * Bot Chat's or the Group's; a payload someone else wrote gets none, as with `notes_read`.
     */
    const wakePromptFor = Effect.fnUntraced(function* (run: Run) {
      const bot = yield* requireBot()
      const wake = run.wake!
      const title = `Nawah · ${wake.name}`
      if (wake.automationId === null || wake.runId === null) {
        const root = wake.follows?.threadRootId ?? null
        const thread = yield* threadOf(run, {
          threadRootId: root,
          follows: wake.follows?.turnId ?? null,
        })
        const [anchor] = yield* sql<{ seq: number }>`SELECT seq FROM messages WHERE id = ${run.triggerMessageId}`
        const { context, leftOut } = run.guest
          ? { context: [], leftOut: false }
          : yield* missed(run, root, thread, thread === null, anchor?.seq ?? 0)
        return {
          bot,
          handle: bot.handle,
          t3ThreadId: thread?.t3ThreadId ?? null,
          title,
          titleSeed: null,
          text: [contextBlock(context), leftOut ? LEFT_OUT : "", buildFollowUpPrompt({ reason: wake.reason })]
            .filter((x) => x !== "")
            .join("\n\n"),
          own: null,
        }
      }
      const thread = wake.fresh
        ? null
        : yield* threadOf(run, { threadRootId: wake.placeRoot, automationId: wake.automationId })
      const own = run.origin === "automation"
      const kept = scratchOf(run)
      const [a] = yield* sql<{ prompt: string; scratch: string | null; notes: string | null }>`
        SELECT au.prompt, ${kept === null ? sql`NULL` : sql(`au.${kept}`)} AS scratch,
               CASE WHEN NOT ${own} THEN NULL WHEN c.kind = 'bot-chat' THEN b.notes ELSE bp.notes END AS notes
        FROM automations au JOIN bots b ON b.id = au.bot_id JOIN conversations c ON c.id = ${run.conversationId}
          LEFT JOIN bot_places bp ON bp.bot_id = b.id AND bp.group_id = c.group_id
        WHERE au.id = ${wake.automationId}`
      // Whoever wrote what it reacts to may have taken their consent back while the run waited.
      const [r] = yield* sql<{ payload: string | null }>`
        SELECT CASE WHEN ar.place_thread_root_id IS NULL OR EXISTS (
          SELECT 1 FROM messages m WHERE m.id = ar.place_thread_root_id AND ${mayReadMessage(sql, botId)})
          THEN ar.payload END AS payload
        FROM automation_runs ar WHERE ar.id = ${wake.runId}`
      if (a?.notes) yield* sql`UPDATE bot_turns SET saw_private = true WHERE id = ${run.turnId}`
      return {
        bot,
        handle: bot.handle,
        t3ThreadId: thread?.t3ThreadId ?? null,
        title,
        titleSeed: null,
        text: buildWakePrompt({
          name: wake.name,
          reason: wake.reason,
          prompt: a?.prompt ?? "",
          scratch: a?.scratch ?? null,
          notes: a?.notes ?? "",
          payload: r?.payload ?? null,
          silenceable: wake.silenceable,
        }),
        own: null,
      }
    })

    /** The proactivePost gate held the post: the owner approves it, then it goes to the room. How the run ends with it. */
    const askToPost = Effect.fnUntraced(function* (run: Run, text: string) {
      const wake = run.wake!
      const [room] = yield* sql<{ name: string | null }>`
        SELECT r.name FROM rooms r WHERE r.conversation_id = ${wake.postTo!.conversationId}`
      const asked = yield* askOwner(run, {
        t3RequestId: `${NAWAH_REQUEST}post:${wake.runId}`,
        tool: "post",
        summary: `Post in #${room?.name ?? "room"}`,
        detail: text,
        reason: "gate",
      })
      return asked === null
        ? { outcome: "failed" as const, summary: NO_CARD }
        : { outcome: "posted" as const, summary: "Waiting for your Approval to post" }
    })

    /**
     * A finished reply goes out through a Connection when its Thread is an outside person's (§6), and hands work to
     * the Bots it mentions (§4). Replies and wake turns' posts alike.
     */
    const afterReply = (run: Run, replyId: MessageId) =>
      outbox.afterBotReply(botId, replyId).pipe(
        Effect.ignoreCause,
        Effect.andThen(
          run.guest
            ? Effect.void
            : teams
                .handoff({
                  conversationId: run.conversationId,
                  messageId: replyId,
                  threadRootId: run.threadRootId,
                  authorBotId: botId,
                  turnId: run.turnId,
                  level: run.level,
                  askerId: run.askerId,
                  teamRunId: run.teamRunId,
                  origin: run.origin,
                  contactId: run.contactId,
                })
                .pipe(Effect.flatMap(wake)),
        ),
      )

    /** A wake turn's end: post the reply (or stay silent) and record the run's outcome. */
    const finishWake = Effect.fnUntraced(function* (run: Run, eff: Extract<MachineEffect, { _tag: "Finalize" }>) {
      const wake = run.wake!
      const runId = wake.runId!
      const text =
        eff.outcome === "completed" ? eff.text || run.text : [run.text, eff.reason].filter((x) => x).join("\n\n")
      if (eff.outcome !== "completed") {
        if (run.replyId !== null) yield* messages.setBody(run.replyId, text, false, eff.outcome !== "failed")
        // The computer went away mid-run: not the automation's failure, so it doesn't count toward turning it off.
        return yield* automations.finishRun(runId, {
          outcome: eff.outcome === "interrupted" ? "skipped" : "failed",
          summary: (eff.reason ?? "Stopped.").slice(0, 500),
        })
      }
      const [r] = yield* sql<{ notify: boolean | null }>`SELECT notify FROM automation_runs WHERE id = ${runId}`
      // Quiet, or nothing worth telling: nothing was shown, nothing is posted.
      const silent =
        run.replyId === null && (wake.quiet || (wake.silenceable && r?.notify === false) || text.trim() === "")
      if (silent) return yield* automations.finishRun(runId, { outcome: "silent" })
      if (wake.postTo?.conversationId === run.conversationId) {
        // Held where it would go (a "group" Bot has no Bot Chat): the room sees the card, only the owner the text.
        yield* ensureAnchor(run)
        const held = yield* askToPost(run, text)
        return yield* automations.finishRun(runId, { ...held, conversationId: run.conversationId })
      }
      let messageId = run.replyId
      if (messageId !== null) yield* messages.setBody(messageId, text, false)
      else {
        yield* ensureAnchor(run)
        const reply = yield* messages.send({
          conversationId: run.conversationId,
          authorId: botId,
          body: text,
          clientId: null,
          threadRootId: run.threadRootId,
          alsoSentToRoom: false,
          replyToId: run.triggerMessageId === run.threadRootId ? null : run.triggerMessageId,
          kind: "bot-reply",
          botTurnId: run.turnId,
        })
        messageId = reply.id
        run.replyId = reply.id
        yield* sql`UPDATE bot_turns SET reply_message_id = ${reply.id} WHERE id = ${run.turnId}`
        yield* setChip(reply.id, wake)
      }
      const held = wake.postTo === null ? { outcome: "posted" as const } : yield* askToPost(run, text)
      // Posted where it was aimed (not held for proactivePost): it goes out and hands off like any reply.
      if (wake.postTo === null) yield* afterReply(run, messageId)
      yield* automations.finishRun(runId, { ...held, messageId, conversationId: run.conversationId })
    })

    /** Queues a wake turn: its anchor now (unless deferred), its row, its place in the FIFO. */
    const enqueueWake = Effect.fnUntraced(function* (
      conversationId: ConversationId,
      wake: WakeInfo,
      /** Whose words it carries, at what level. */
      who: Pick<Queued, "level" | "askerId" | "origin" | "contactId" | "guest" | "teamRunId" | "requestId">,
      /** A follow-up: the Approval it goes on from, and the trigger of a `quiet` turn, which posts no anchor of its own. */
      follows: {
        readonly approvalId: ApprovalId
        readonly quietIn: Pick<FollowedTurn, "triggerMessageId" | "threadRootId"> | null
        /** Its anchor is an internal note, and so its reply. */
        readonly internal: boolean
      } | null = null,
    ) {
      const turnId = newId("t") as TurnId
      // A run handed back to the scheduler (the server restarted while it waited) keeps the anchor it already posted.
      const [kept] =
        wake.defer || wake.runId === null
          ? []
          : yield* sql<{ id: string }>`
              SELECT m.id FROM bot_turns t JOIN messages m ON m.id = t.trigger_message_id
              WHERE t.automation_run_id = ${wake.runId} AND t.bot_id = ${botId} AND t.conversation_id = ${conversationId}
                AND m.author_id = ${botId} AND m.ref = 'automation-run' AND m.deleted_at IS NULL
              ORDER BY t.started_at DESC LIMIT 1`
      const quietIn = follows?.quietIn ?? null
      const anchor = quietIn
        ? { id: quietIn.triggerMessageId }
        : wake.defer
          ? null
          : kept
            ? { id: kept.id as MessageId }
            : yield* postAnchor(conversationId, wake.placeRoot, wake, {
                guest: who.guest,
                visibility: follows?.internal ? "internal" : "all",
              })
      // A deferred turn has no trigger message yet: a placeholder id until its anchor is posted.
      const triggerMessageId = (anchor?.id ?? newId("m")) as MessageId
      const threadRootId = quietIn ? quietIn.threadRootId : anchor ? (wake.placeRoot ?? anchor.id) : null
      const t = yield* now
      const [quiet] = yield* sql<{ inRoom: boolean }>`
        SELECT ${wake.quiet} AND kind <> 'bot-chat' AS in_room FROM conversations WHERE id = ${conversationId}`
      yield* sql`
        INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, thread_root_id, in_flow, guest, state,
                               level, asker_id, connector_id, started_at, automation_run_id, origin, contact_id,
                               quiet, approval_id, team_run_id, request_id)
        VALUES (${turnId}, ${botId}, ${conversationId}, ${triggerMessageId}, ${threadRootId}, false, ${who.guest}, 'queued',
                ${who.level}, ${who.askerId}, ${home}, ${t}, ${wake.runId}, ${who.origin}, ${who.contactId}, ${quiet?.inRoom === true},
                ${follows?.approvalId ?? null}, ${who.teamRunId}, ${who.requestId})`
      queue.push({
        turnId,
        conversationId,
        triggerMessageId,
        threadRootId,
        guest: who.guest,
        replyId: null,
        level: who.level,
        askerId: who.askerId,
        origin: who.origin,
        contactId: who.contactId,
        // Not a team step, unless it goes on with a request; else a Bot it mentions starts a run with its asker as starter.
        teamRunId: who.teamRunId,
        askedBy: null,
        requestId: who.requestId,
        answers: null,
        wake,
        anchored: anchor !== null,
        summary: null,
      })
      if (wake.runId !== null) yield* automations.startRun(wake.runId, turnId)
      yield* pump
    })

    /** The turn that asked a decided Approval: what goes on from it is still its asker's, not the owner's. */
    const followedBy = (approvalId: string) =>
      sql<FollowedTurn>`
        SELECT a.state, a.summary, a.wake_on_decide, t.id AS turn_id, t.trigger_message_id, t.thread_root_id, t.quiet, t.guest, t.level,
               COALESCE(t.asker_id, b.owner_id) AS asker_id, t.origin, t.contact_id,
               t.request_id, CASE WHEN t.request_id IS NOT NULL THEN t.team_run_id END AS team_run_id,
               EXISTS (SELECT 1 FROM messages m JOIN rooms r ON r.conversation_id = m.conversation_id
                         JOIN connections c ON c.room_id = r.id
                       WHERE m.id = t.trigger_message_id AND m.visibility = 'internal') AS internal
        FROM approvals a JOIN bot_turns t ON t.id = a.turn_id JOIN bots b ON b.id = a.bot_id
        WHERE a.id = ${approvalId}`.pipe(
        Effect.map((rows) => rows[0] ?? null),
        Effect.orDie,
      )

    const followUpOf = (f: FollowedTurn): WakeInfo => ({
      runId: null,
      automationId: null,
      name: "Approval",
      kind: "approval",
      reason: `${f.state === "denied" ? "Denied" : "Allowed"}: ${f.summary}`.slice(0, 200),
      defer: f.quiet,
      silenceable: false,
      quiet: f.quiet,
      fresh: false,
      placeRoot: f.threadRootId,
      postTo: null,
      follows: { turnId: f.turnId, threadRootId: f.threadRootId },
    })

    /** An Approval Nawah asked itself was decided: post what it held, or wake the Bot that asked. */
    const decideNawah = Effect.fnUntraced(function* (a: Approval, decision: ApprovalDecision, actor: PersonId) {
      if (a.state !== "pending") return yield* new Conflict(known("approval-closed"))
      const deny = decision === "deny"
      const [, kind, ref] = a.t3RequestId.split(":")
      // A held post goes where it was aimed, wherever it was asked: `postApproved` looks at that place.
      const here = kind === "post" || (yield* allowedIn(sql, botId, a.conversationId))
      if (!here && !deny) return yield* new Invalid(known("bot-not-there"))
      // Before it is settled: a post that can't go out stays held, and the owner hears why.
      if (kind === "post" && !deny && ref) yield* postApproved(ref as AutomationRunId, a.turnId, a.detail ?? "")
      const settled = yield* approvals.settle(a.id, deny ? "denied" : "allowed", actor)
      if (!settled) return yield* new Conflict(known("approval-closed"))
      yield* closeApproval(settled, deny ? "Denied" : "Allowed")
      if (kind === "ask") {
        const followed = here ? yield* followedBy(a.id) : null
        // The tool already answered "pending": the Bot hears the decision in a new turn of the same Thread. The owner
        // decided, but the turn is still its asker's: it never gets more than the turn that asked had.
        if (followed?.wakeOnDecide)
          yield* enqueueWake(a.conversationId, followUpOf(followed), followed, {
            approvalId: a.id,
            quietIn: followed.quiet ? followed : null,
            // What answered an internal note never goes out through a Connection.
            internal: followed.internal,
          })
        else yield* turnEnded(a.turnId)
      }
      return settled
    })

    /** The owner approved a held post: it goes to the room now, under its own anchor. Invalid, with why, when it can't. */
    const postApproved = Effect.fnUntraced(function* (runId: AutomationRunId, turnId: TurnId, text: string) {
      const [r] = yield* sql<{
        automationId: string
        name: string
        kind: string
        targetJson: string
        placeConversationId: string | null
        placeThreadRootId: string | null
        reason: string
      }>`
        SELECT ar.automation_id, au.name, au.when_json ->> '_tag' AS kind, au.target_json::text AS target_json,
               ar.place_conversation_id, ar.place_thread_root_id, ar.reason
        FROM automation_runs ar JOIN automations au ON au.id = ar.automation_id WHERE ar.id = ${runId}`
      if (!r) return yield* new Invalid(known("automation-deleted"))
      const target = JSON.parse(r.targetJson) as { _tag: string; conversationId?: string }
      // Held in the room itself: its anchor is there already.
      const [held] = yield* sql<{ id: MessageId; conversationId: ConversationId; threadRootId: MessageId | null }>`
        SELECT m.id, m.conversation_id, m.thread_root_id FROM bot_turns t JOIN messages m ON m.id = t.trigger_message_id
          JOIN conversations c ON c.id = m.conversation_id
        WHERE t.id = ${turnId} AND c.kind <> 'bot-chat' AND m.ref = 'automation-run' AND m.deleted_at IS NULL`
      const conversationId =
        held?.conversationId ??
        ((target._tag === "conversation" ? target.conversationId : r.placeConversationId) as ConversationId | undefined)
      const [there] = conversationId
        ? yield* sql<{ shown: boolean }>`
            SELECT ${workspace.conversationShown(sql`${conversationId}`)} AS shown
            FROM participants WHERE conversation_id = ${conversationId} AND member_id = ${botId}`
        : []
      if (!conversationId || !there || !(yield* allowedIn(sql, botId, conversationId)))
        return yield* new Invalid(known("bot-not-there"))
      if (!there.shown) return yield* new Invalid(known("group-hidden"))
      const placeRoot = held
        ? held.threadRootId
        : ((target._tag === "in-place" ? r.placeThreadRootId : null) as MessageId | null)
      const wake: WakeLabel = {
        automationId: r.automationId as AutomationId,
        name: r.name,
        kind: r.kind,
        reason: r.reason,
      }
      yield* Effect.gen(function* () {
        const anchor = held ?? (yield* postAnchor(conversationId, placeRoot, wake))
        const reply = yield* messages.send({
          conversationId,
          authorId: botId,
          body: text,
          clientId: null,
          threadRootId: placeRoot ?? anchor.id,
          alsoSentToRoom: false,
          replyToId: placeRoot ? anchor.id : null,
          kind: "bot-reply",
        })
        yield* setChip(reply.id, wake)
        // The owner approved this exact text: in an outside person's Thread it goes out through their Connection.
        yield* outbox.deliver(reply.id).pipe(Effect.ignoreCause)
        yield* sql`UPDATE automation_runs SET message_id = ${reply.id}, conversation_id = ${conversationId},
                     summary = 'Posted after your Approval' WHERE id = ${runId}`
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logError("posting an approved automation post failed", cause).pipe(
            Effect.andThen(new Invalid(known("bot-cant-post"))),
          ),
        ),
      )
    })

    type LineRow = { id: string; name: string; body: string } & ContentRow
    /** Rows of messages as prompt lines: a content message is its summary. */
    const lines = (rows: Effect.Effect<ReadonlyArray<LineRow>, unknown>) =>
      Effect.gen(function* () {
        const found = yield* rows
        const texts = yield* textOf(sql, found)
        return found.map((r): Line => ({ name: r.name, text: texts.get(r.id)! }))
      }).pipe(Effect.orDie)

    const threadOf = (run: Run, from: Pick<ThreadSource, "threadRootId"> & Partial<ThreadSource>) =>
      threadFor(
        sql,
        { botId, connectorId: run.connectorId, level: run.level, origin: run.origin, contactId: run.contactId },
        { conversationId: run.conversationId, follows: null, automationId: null, ...from },
      )

    /**
     * What was said here that the turn's T3 thread doesn't hold: since its last turn there, with what the Bot said in
     * other T3 threads; all of it (`carry`) for one that takes over from another. `root` null: the main flow.
     */
    const missed = Effect.fnUntraced(function* (
      run: Run,
      root: MessageId | null,
      thread: { readonly t3ThreadId: T3ThreadId } | null,
      carry: boolean,
      beforeSeq: number,
    ) {
      const t3 = thread?.t3ThreadId ?? null
      const [conv] = yield* sql<{ botChat: boolean; since: number }>`
        SELECT c.kind = 'bot-chat' AS bot_chat, CASE WHEN ${carry} THEN 0 ELSE (
            SELECT COALESCE(max(m.seq), 0) FROM bot_turns t JOIN messages m ON m.id = t.trigger_message_id
            WHERE t.bot_id = ${botId} AND t.conversation_id = c.id AND t.id < ${run.turnId}
              AND t.reply_message_id IS NOT NULL
              AND (t.t3_thread_id = ${t3} OR (${t3 === null} AND (${root === null} OR t.thread_root_id = ${root})))) END AS since
        FROM conversations c WHERE c.id = ${run.conversationId}`
      const rows = yield* lines(sql<LineRow>`
        SELECT m.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
        FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
        WHERE m.conversation_id = ${run.conversationId} AND m.seq > ${conv?.since ?? 0} AND m.seq < ${beforeSeq}
          AND (CASE WHEN ${root !== null} THEN m.id = ${root} OR m.thread_root_id = ${root}
                    ELSE m.thread_root_id IS NULL OR m.also_sent_to_room END)
          AND m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply') AND (m.body <> '' OR m.content IS NOT NULL)
          AND ${readable(run)}
          -- A Bot Chat's T3 thread has all but what went on in another one; a room's Bot also misses what others said.
          AND (${carry} OR (${conv?.botChat !== true} AND m.author_id <> ${botId}) OR EXISTS (
            SELECT 1 FROM bot_turns o WHERE o.bot_id = ${botId} AND o.conversation_id = m.conversation_id
              AND (o.id = m.bot_turn_id OR o.trigger_message_id = m.id) AND o.t3_thread_id <> ${t3}))
        ORDER BY m.seq DESC LIMIT ${CONTEXT_LIMIT}`)
      const since = conv?.since ?? 0
      return { context: rows.reverse(), leftOut: yield* leftOutOf(run, root, since, beforeSeq) }
    })

    /** Something was written here meanwhile that the Bot may not read: it is told so, or it would answer as if it knew all. */
    const leftOutOf = (run: Run, root: MessageId | null, since: number, beforeSeq: number) =>
      sql<{ any: boolean }>`
        SELECT EXISTS (
          SELECT 1 FROM (
            SELECT m.id, m.author_id, m.conversation_id FROM messages m
            WHERE m.conversation_id = ${run.conversationId} AND m.seq > ${since} AND m.seq < ${beforeSeq}
              AND (CASE WHEN ${root !== null} THEN m.id = ${root} OR m.thread_root_id = ${root}
                        ELSE m.thread_root_id IS NULL OR m.also_sent_to_room END)
              AND m.deleted_at IS NULL AND m.kind = 'text' AND m.visibility <> 'internal'
            ORDER BY m.seq DESC LIMIT ${CONTEXT_LIMIT}) m
          WHERE NOT ${mayReadMessage(sql, botId)}) AS any`.pipe(
        Effect.map((rows) => rows[0]?.any === true && run.contactId === null),
        Effect.orDie,
      )

    const promptFor = Effect.fnUntraced(function* (run: Run) {
      const bot = yield* requireBot()
      const [conv] = yield* sql<{ kind: string; roomName: string | null }>`
        SELECT c.kind, r.name AS room_name FROM conversations c LEFT JOIN rooms r ON r.conversation_id = c.id
        WHERE c.id = ${run.conversationId}`
      const [triggerRow] = yield* sql<
        {
          id: string
          seq: number
          body: string
          name: string
          authorId: string
          forwarded: boolean
        } & ContentRow
      >`
        SELECT m.id, m.seq, CASE WHEN m.kind = 'bot-html' THEN COALESCE(m.ref, '') ELSE m.body END AS body, COALESCE(a.display_name, oc.name, 'Someone') AS name,
               m.author_id, m.content,
               -- Every copy that a forward makes is numbered, also one that names nobody.
               m.forwarded_from IS NOT NULL OR m.forwarded_name IS NOT NULL OR COALESCE(m.client_id ~ ':[0-9]+$', false) AS forwarded, m.poll_closed_at, m.deleted_at
        FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
        WHERE m.id = ${run.triggerMessageId}`
      // Content messages reach the Bot as their one-line summary, then the caption.
      const trigger = triggerRow && { ...triggerRow, body: (yield* textOf(sql, [triggerRow])).get(triggerRow.id)! }
      const botChat = conv?.kind === "bot-chat"
      // A guest sends T3 nothing beyond the trigger and its quote: not the thread root, not the room's name.
      const [root] = run.guest
        ? [trigger]
        : yield* sql<{ body: string }>`
            SELECT CASE WHEN NOT ${mayReadMessage(sql, botId)} THEN '' WHEN m.kind = 'bot-html' THEN COALESCE(m.ref, '') ELSE m.body END AS body
            FROM messages m WHERE m.id = ${run.threadRootId ?? run.triggerMessageId}`
      const snippet = (root?.body ?? "").replace(/\s+/g, " ").trim().slice(0, 60)
      let context: ReadonlyArray<Line> = []
      let leftOut = false
      if (run.guest && trigger) {
        // A guest sees the message that mentions it and the one that message quotes (Telegram's reference_messages).
        context = yield* lines(sql<LineRow>`
          SELECT m.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
          FROM messages t JOIN messages m ON m.id = t.reply_to_id LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
          WHERE t.id = ${run.triggerMessageId} AND m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply') AND (m.body <> '' OR m.content IS NOT NULL)
            AND ${readable(run)}`)
      }
      const thread = yield* threadOf(run, { threadRootId: run.threadRootId })
      // Not allowed on in this conversation's T3 thread: the new one gets what was said here.
      const [before] = yield* sql<{ any: boolean }>`
        SELECT CASE WHEN ${run.threadRootId === null} THEN c.bot_t3_thread_id IS NOT NULL ELSE EXISTS (
          SELECT 1 FROM bot_turns t WHERE t.bot_id = ${botId} AND t.conversation_id = c.id
            AND t.thread_root_id = ${run.threadRootId} AND t.t3_thread_id IS NOT NULL) END AS any
        FROM conversations c WHERE c.id = ${run.conversationId}`
      const carry = thread === null && before?.any === true
      if (!run.guest && trigger) {
        // A message in the main flow starts its own Thread: it follows on from the flow, which no outside person reads.
        const root =
          run.contactId === null && run.threadRootId === run.triggerMessageId && !carry ? null : run.threadRootId
        ;({ context, leftOut } = yield* missed(run, root, thread, carry, trigger.seq))
      }
      // The flow's shared pins ride along as standing context. A turn started in the main flow runs in a new thread
      // of its trigger, but the conversation it answers is the main flow. A guest sees nothing beyond its trigger.
      const pinFlow = run.contactId === null && run.threadRootId === run.triggerMessageId ? null : run.threadRootId
      const pins = run.guest
        ? []
        : yield* lines(sql<LineRow>`
            SELECT m.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
            FROM message_pins mp JOIN messages m ON m.id = mp.message_id LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
            WHERE mp.conversation_id = ${run.conversationId} AND mp.member_id IS NULL
              AND mp.thread_root_id IS NOT DISTINCT FROM ${pinFlow}::text
              AND m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply')
              AND ${readable(run)}
            ORDER BY mp.pinned_at DESC, m.id DESC LIMIT ${PIN_LIMIT}`)
      const told = run.answers === null ? null : yield* teams.outcome(run.answers)
      // An outside person's turn isn't told where in the Group they landed.
      const where = conv?.roomName && !run.guest && run.contactId === null ? `#${conv.roomName} · ` : ""
      // Bots it may hand work to here; a guest and a bot-chat have none.
      const roster =
        run.guest || botChat
          ? []
          : yield* rosterOfTurn(run.turnId).pipe(Effect.provideService(SqlClient.SqlClient, sql))
      return {
        bot,
        handle: bot.handle,
        t3ThreadId: thread?.t3ThreadId ?? null,
        title: `Nawah · ${where}${snippet}`,
        // T3 names the thread from the first message that gets through; until a turn completed it may not have.
        titleSeed: thread?.named ? null : snippet,
        text: buildPrompt({
          context,
          leftOut,
          pins,
          roster,
          // Told that another Bot couldn't, the trigger is what it asked: only the reason counts.
          trigger:
            told?.state === "failed"
              ? { name: told.name, text: `(couldn't answer: ${REASONS[told.reason ?? "failed"]})` }
              : { name: trigger?.name ?? "Someone", text: trigger?.body ?? "" },
        }),
        // Only the owner, on their own turn, may have a file of theirs read in by naming it with @ (`turnText`).
        own:
          triggerRow &&
          run.level === "owner" &&
          triggerRow.authorId === bot.ownerId &&
          run.askerId === triggerRow.authorId &&
          !triggerRow.forwarded &&
          !triggerRow.content
            ? triggerRow.body
            : null,
      }
    })

    /**
     * What makes the agent there this Bot. In its own folder it always comes with all the skills it should have (none:
     * []), if the computer can write them, so nothing of an earlier Bot with this handle is left.
     */
    const recipeFor = Effect.fnUntraced(function* (bot: BotRow, connectorId: ConnectorId) {
      const [row] = yield* sql<{ skills: string; writes: boolean; fromTemplate: boolean }>`
        SELECT b.template_skills::text AS skills, k.capabilities ? ${CAPABILITY_BOT_SKILLS} AS writes,
               b.template_source IS NOT NULL AS from_template
        FROM bots b JOIN connectors k ON k.id = ${connectorId} WHERE b.id = ${botId}`
      const own = row?.writes === true && bot.t3ProjectId === null
      if (!own && bot.soul === "" && bot.instructions === "") return null
      // A template's words are a stranger's, also after the owner edited them. What only the owner wrote may import.
      const words = (text: string) => (row?.fromTemplate ? inertImports(text) : text)
      return {
        version: bot.recipeVersion,
        soul: words(bot.soul),
        instructions: words(bot.instructions),
        ...(own ? { botId, skills: readSkillsRow(row.skills) } : {}),
      } satisfies Recipe
    })

    /** The turn's mode, resolved as it starts, so a change holds from the next turn (specs/bot-model/SPEC.md §1). */
    const modeOf = Effect.fnUntraced(function* (run: Run, bot: BotRow, botGates: Gates, place: PlaceHere) {
      const { mode, reason } = turnMode({
        bot,
        level: run.level,
        place,
        // Someone else's payload always asks before it runs code, whatever the gates say.
        outside: isThirdParty(run.origin) || asksForOutside(botGates, run.askerId),
        outsidePerson: isOutsideMember(run.askerId),
        serverMax: rules.botMaxAccess,
      })
      // The Group's and the server's limit is as far as this turn may go, whether or not the owner's own settings are
      // stricter.
      const cap = standInLimit("owner", place?.limitMode, rules.botMaxAccess)
      const held = cap === mode
      // A provider without Auto runs it with Full access, which only the owner may get and no limit allows.
      const limit = mode === "auto" ? standInLimit(run.level, cap) : cap
      const asked = { mode, reason, held, maxRuntimeMode: limit }
      if (mode !== "auto" || limit === null) return asked
      const [computer] = yield* sql<{ capabilities: ReadonlyArray<string> }>`
        SELECT capabilities FROM connectors WHERE id = ${run.connectorId}`
      if (computer?.capabilities.includes(CAPABILITY_MODE_CAP)) return asked
      // A connector that can't be told so asks instead.
      const why: ApprovalReason =
        cap === null ? "member-mode" : rules.botMaxAccess === "auto" ? "server-limit" : "group-limit"
      return { ...asked, mode: "approval-required" as const, reason: why }
    })

    /**
     * What the owner tells the Bot about this Group, when the T3 thread hasn't got it as it is now ("" when it has).
     * `digest` is kept on the turn once the message got through.
     */
    const placeWords = Effect.fnUntraced(function* (run: Run, place: PlaceHere, t3ThreadId: T3ThreadId | null) {
      if (run.guest) return { digest: null, words: "" }
      const text = place?.instructions.trim() ?? ""
      const digest = text === "" ? "" : sha256(text)
      const [last] =
        t3ThreadId === null
          ? []
          : yield* sql<{ digest: string }>`
              SELECT place_instructions AS digest FROM bot_turns
              WHERE bot_id = ${botId} AND t3_thread_id = ${t3ThreadId} AND place_instructions IS NOT NULL
              ORDER BY id DESC LIMIT 1`
      return { digest, words: digest === (last?.digest ?? "") ? "" : placeBlock(place!.groupName, text) }
    })

    const rulesFor = (run: Run, bot: BotRow): Run["rules"] => {
      if (run.origin !== "person" && run.origin !== "automation") return "none"
      if (run.level === "owner") return "all"
      // The owner below their own level: a step of a run that someone else's words started.
      return run.askerId === bot.ownerId ? "none" : "exact"
    }

    /** The turn's T3 thread; a main-flow turn's is also the bot-chat's, for the next turns there. */
    const saveThread = (run: Run, t3ThreadId: T3ThreadId) =>
      Effect.gen(function* () {
        yield* sql`UPDATE bot_turns SET t3_thread_id = ${t3ThreadId} WHERE id = ${run.turnId}`
        if (run.summary !== null) yield* summaryThreads.remember(run.connectorId, t3ThreadId)
        if (run.wake === null && run.summary === null && run.threadRootId === null)
          yield* sql`UPDATE conversations SET bot_t3_thread_id = ${t3ThreadId} WHERE id = ${run.conversationId}`
      })

    /** The turn couldn't start; for a fiber of its own, since the caller holds the lock. */
    const startFailed = (run: Run, error: string) =>
      lock.withPermits(1)(
        Effect.suspend(() => (current === run ? step(run, { _tag: "StartFailed", error }) : Effect.void)),
      )

    /** Sends StartTurn. The connector answers once; the answer (or its absence) comes back as an event. */
    const launch = (
      run: Run,
      command: Omit<Extract<ConnectorCommand, { _tag: "StartTurn" }>, "_tag" | "commandId" | "turnId">,
      started: Effect.Effect<unknown, unknown>,
    ) =>
      Effect.gen(function* () {
        const outcome = yield* registry
          .send(
            run.connectorId,
            (commandId) => ({ _tag: "StartTurn", commandId, turnId: run.turnId, ...command }),
            "60 seconds",
          )
          .pipe(
            Effect.map((r) => ({
              thread: r.t3ThreadId ?? null,
              message: r.t3MessageId ?? null,
              event: (r.ok && r.t3ThreadId
                ? { _tag: "Started", t3ThreadId: r.t3ThreadId }
                : { _tag: "StartFailed", error: r.error ?? "T3 didn't start the turn" }) as Event,
            })),
            Effect.catchTags({
              CommandTimeout: () =>
                Effect.succeed({
                  thread: null,
                  message: null,
                  event: { _tag: "StartFailed", error: "Your computer didn't answer in time" } as Event,
                }),
              // The socket dropped: `ConnectorDown` decides what happens to the turn.
              ConnectorOffline: () => Effect.succeed(null),
            }),
          )
        if (outcome === null) return
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            if (outcome.thread) yield* saveThread(run, outcome.thread as T3ThreadId)
            if (outcome.event._tag === "Started") yield* started
            run.t3MessageId = outcome.message
            if (current === run) return yield* step(run, outcome.event)
            // The turn was stopped while T3 was still starting it: stop what started.
            if (outcome.event._tag === "Started") yield* oweStop(run.turnId, run.connectorId, outcome.event.t3ThreadId)
          }),
        )
      }).pipe(Effect.ignoreCause, Effect.forkIn(scope), Effect.asVoid)

    const runEffect = (run: Run, eff: MachineEffect): Effect.Effect<void, unknown> => {
      const own = run.summary === null ? null : summaryEffect(run, run.summary, eff)
      if (own !== null) return own
      switch (eff._tag) {
        case "CreateReply":
          return Effect.gen(function* () {
            // A deferred wake turn shows nothing while it works: it may stay silent.
            if (run.wake?.defer) return
            if (run.replyId !== null) return yield* messages.setBody(run.replyId, "", true)
            // A reply to an internal note is one too: it never goes out through a Connection.
            const [trig] = yield* sql<{ visibility: string }>`
              SELECT visibility FROM messages WHERE id = ${run.triggerMessageId}`
            const reply = yield* messages.send({
              conversationId: run.conversationId,
              authorId: botId,
              body: "",
              clientId: null,
              threadRootId: run.threadRootId,
              alsoSentToRoom: false,
              // Quotes the message it answers, unless that message is the thread's root (already on top).
              replyToId: run.triggerMessageId === run.threadRootId ? null : run.triggerMessageId,
              kind: "bot-reply",
              botTurnId: run.turnId,
              streaming: true,
              guest: run.guest,
              askedBy: run.askedBy,
              ...(trig?.visibility === "internal" ? { visibility: "internal" as const } : {}),
            })
            run.replyId = reply.id
            yield* sql`UPDATE bot_turns SET reply_message_id = ${reply.id} WHERE id = ${run.turnId}`
            if (run.wake) yield* setChip(reply.id, run.wake)
          })

        case "SendStart":
          return Effect.gen(function* () {
            const p = run.wake ? yield* wakePromptFor(run) : yield* promptFor(run)
            const projectId = p.bot.t3ProjectId
            const recipe = yield* recipeFor(p.bot, run.connectorId)
            const botGates = yield* gates.of(botId)
            const place = yield* places.at(botId, run.conversationId)
            const { mode, reason, held, maxRuntimeMode } = yield* modeOf(run, p.bot, botGates, place)
            const { digest, words } = yield* placeWords(run, place, p.t3ThreadId)
            run.asks = reason
            run.rules = held ? "none" : rulesFor(run, p.bot)
            // The thread it goes on in is known from here on: its tools answer in that one alone (`findBotThread`).
            yield* sql`UPDATE bot_turns SET runtime_mode = ${mode}, t3_thread_id = ${p.t3ThreadId} WHERE id = ${run.turnId}`
            // Every turn (a reply, a wake, a team step) is told which kinds of action need asking first (§5).
            const text = turnText(
              words === "" ? p.text : `${words}\n\n${p.text}`,
              p.own,
              { gates: botGates, gatesFollowMode: p.bot.gatesFollowMode },
              mode,
            )
            yield* launch(
              run,
              {
                projectId,
                // Its own folder is named by the Bot's handle.
                ...(projectId === null ? { botHandle: p.handle } : {}),
                ...(recipe ? { recipe } : {}),
                t3ThreadId: p.t3ThreadId,
                title: inertImports(p.title),
                ...(p.titleSeed ? { titleSeed: inertImports(p.titleSeed) } : {}),
                text,
                runtimeMode: mode,
                ...(maxRuntimeMode ? { maxRuntimeMode } : {}),
                model: p.bot.model,
                // An older connector leaves it out of the command it reads.
                hideInT3: p.bot.hideInT3,
              },
              sql`UPDATE bot_turns SET place_instructions = ${digest} WHERE id = ${run.turnId}`,
            )
          })

        case "SaveThread":
          return Effect.suspend(() => {
            run.t3ThreadId = eff.t3ThreadId
            return saveThread(run, eff.t3ThreadId)
          })

        case "SetReplyText":
          return Effect.suspend(() => {
            if (run.replyId === null || eff.text === run.text) return Effect.void
            run.text = eff.text
            return messages.setBody(run.replyId, eff.text, true)
          })

        case "PostStep":
          return Effect.gen(function* () {
            if (run.replyId === null) return
            const body = eff.step.detail ? `${eff.step.title}\n${eff.step.detail}` : eff.step.title
            yield* messages.send({
              conversationId: run.conversationId,
              authorId: botId,
              body: body.slice(0, 8000),
              clientId: null,
              threadRootId: run.threadRootId,
              alsoSentToRoom: false,
              kind: "bot-step",
              botTurnId: run.turnId,
              guest: run.guest,
              // The step's kind, for its icon.
              ref: eff.step.kind,
            })
            yield* events.publish(yield* conversations.participantPersons(run.conversationId), {
              _tag: "BotStep",
              botId,
              turnId: run.turnId,
              replyMessageId: run.replyId,
              step: eff.step,
            })
          })

        case "PostHtml":
          return Effect.gen(function* () {
            if (run.replyId === null) return
            // Posted at once; `send` fetches its images in the background, so the turn never waits on another site.
            // Not sliced: the page is whole or nothing (people's messages stay capped by the RPC schema).
            yield* messages.send({
              conversationId: run.conversationId,
              authorId: botId,
              body: eff.page.html,
              clientId: null,
              threadRootId: run.threadRootId,
              alsoSentToRoom: false,
              kind: "bot-html",
              botTurnId: run.turnId,
              guest: run.guest,
              ref: eff.page.title,
            })
          })

        case "CreateApproval":
          return Effect.gen(function* () {
            yield* ensureAnchor(run)
            const asked = yield* askOwner(run, {
              t3RequestId: eff.requestId,
              tool: eff.tool,
              summary: eff.summary,
              detail: eff.detail,
              questions: eff.questions,
              reason: eff.questions ? "question" : run.asks,
              similar: eff.similar,
              action: eff.action,
            })
            if (asked !== null) return
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId !== null)
              yield* sendQuietly(run.connectorId, (commandId) => ({
                _tag: "Respond",
                commandId,
                turnId: run.turnId,
                t3ThreadId,
                requestId: eff.requestId,
                decision: "decline",
              }))
            yield* refuse(run)
          })

        case "AutoRespond":
          return Effect.suspend(() => {
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null) return Effect.void
            return sendQuietly(run.connectorId, (commandId) => ({
              _tag: "Respond",
              commandId,
              turnId: run.turnId,
              t3ThreadId,
              requestId: eff.requestId,
              decision: "accept",
            }))
          })

        case "SendStop":
          return Effect.suspend(() =>
            run.t3ThreadId === null ? Effect.void : oweStop(run.turnId, run.connectorId, run.t3ThreadId),
          )

        case "Finalize":
          return Effect.suspend(() => {
            if (run.wake?.runId) return finishWake(run, eff)
            if (run.replyId === null) return Effect.void
            const body =
              eff.outcome === "completed" ? eff.text || run.text : [run.text, eff.reason].filter((x) => x).join("\n\n")
            const replyId = run.replyId
            return (
              messages
                // Only an answer or a failure notifies. A computer going offline is also how a server restart looks here.
                .setBody(replyId, body, false, eff.outcome === "stopped" || eff.outcome === "interrupted")
                .pipe(Effect.andThen(eff.outcome === "completed" ? afterReply(run, replyId) : Effect.void))
            )
          })

        case "ExpirePending":
          return Effect.gen(function* () {
            for (const a of yield* approvals.expireForTurn(run.turnId)) yield* closeApproval(a, "Expired")
          })

        case "Requeue":
          return Effect.gen(function* () {
            queue.unshift({
              turnId: run.turnId,
              conversationId: run.conversationId,
              triggerMessageId: run.triggerMessageId,
              threadRootId: run.threadRootId,
              guest: run.guest,
              replyId: run.replyId,
              level: run.level,
              askerId: run.askerId,
              origin: run.origin,
              contactId: run.contactId,
              teamRunId: run.teamRunId,
              askedBy: run.askedBy,
              requestId: run.requestId,
              answers: run.answers,
              wake: run.wake,
              anchored: run.anchored,
              summary: run.summary,
            })
            run.t3ThreadId = null
            run.t3MessageId = null
            run.text = ""
            run.seen.clear()
            current = null
            yield* sql`UPDATE bot_turns SET t3_thread_id = NULL, place_instructions = NULL WHERE id = ${run.turnId}`
          })

        case "EndTurn":
          return Effect.gen(function* () {
            const t = yield* now
            yield* sql`UPDATE bot_turns SET ended_at = ${t} WHERE id = ${run.turnId}`
            if (current === run) current = null
            yield* turnEnded(run.turnId)
          })
      }
    }

    /** One transition: persist the state, run its effects. A turn that breaks is failed, never left hanging. */
    const apply = (run: Run, event: Event): Effect.Effect<void> =>
      Effect.gen(function* () {
        const next = transition(run.machine, event)
        const changed = next.machine.state !== run.machine.state
        run.machine = next.machine
        if (changed) yield* sql`UPDATE bot_turns SET state = ${next.machine.state} WHERE id = ${run.turnId}`
        for (const eff of next.effects) yield* runEffect(run, eff)
        if (run.machine.state === "awaiting-approval") {
          const { machine: _, seen: __, texts: ___, ...kept } = run
          yield* sql`UPDATE bot_turns SET waiting = ${JSON.stringify(kept satisfies Waiting)}::jsonb WHERE id = ${run.turnId}`
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logError(`bot ${botId} turn ${run.turnId} broke: ${Cause.pretty(cause)}`).pipe(
            Effect.andThen(
              Effect.gen(function* () {
                const t = yield* now
                run.machine = { ...run.machine, state: "failed", pending: 0 }
                yield* sql`UPDATE bot_turns SET state = 'failed', ended_at = ${t} WHERE id = ${run.turnId}`
                if (run.replyId !== null)
                  yield* messages.setBody(
                    run.replyId,
                    [run.text, "Failed: something went wrong."].filter((x) => x).join("\n\n"),
                    false,
                  )
                if (run.wake?.runId)
                  yield* automations.finishRun(run.wake.runId, { outcome: "failed", summary: "Something went wrong." })
                if (run.summary) yield* endSummary(run.summary, "Failed")
                if (current === run) current = null
                yield* turnEnded(run.turnId)
              }).pipe(Effect.ignoreCause),
            ),
          ),
        ),
      )

    /** Ends a waiting turn that must not run. */
    const drop = Effect.fnUntraced(function* (q: Queued, why: string, reason: Reason = "unavailable") {
      const t = yield* now
      yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${q.turnId}`.pipe(Effect.orDie)
      if (q.replyId !== null) yield* messages.setBody(q.replyId, "Stopped.", false, true).pipe(Effect.ignoreCause)
      yield* turnEnded(q.turnId, reason)
      if (q.wake?.runId) yield* automations.finishRun(q.wake.runId, { outcome: "skipped", summary: why })
      if (q.summary) yield* endSummary(q.summary, "Lost")
    })

    /**
     * The Bot didn't read what this person wrote, because they haven't allowed it: said where it would have answered, once
     * per person and Thread. About an outside person, only the members hear it.
     */
    const tellUnread = Effect.fnUntraced(function* (
      bot: BotRow,
      askerId: string,
      at: Pick<Queued, "conversationId" | "threadRootId" | "guest">,
    ) {
      const ref = `${CONSENT_REF}${askerId}`
      const [told] = yield* sql`
        SELECT 1 FROM messages WHERE conversation_id = ${at.conversationId} AND author_id = ${botId} AND ref = ${ref}
          AND thread_root_id IS NOT DISTINCT FROM ${at.threadRootId}::text AND deleted_at IS NULL LIMIT 1`.pipe(
        Effect.orDie,
      )
      if (told) return
      const outside = isOutsideMember(askerId)
      yield* messages
        .send({
          conversationId: at.conversationId,
          authorId: botId,
          body: outside
            ? `@${bot.handle} didn't read this: the visitor hasn't allowed it. Answer them yourself.`
            : `@${bot.handle} didn't read this: whoever wrote it hasn't allowed it. To choose, mention @${bot.handle} in the newest Nawah.`,
          clientId: null,
          threadRootId: at.threadRootId,
          alsoSentToRoom: false,
          kind: "system",
          ref,
          guest: at.guest,
          ...(outside ? { visibility: "internal" as const } : {}),
        })
        .pipe(Effect.ignoreCause)
    })

    /**
     * What a waiting turn may still do now that it starts: its level, never above the one it was queued at, or null to
     * drop it. Says so where the asker would have been told when they asked.
     */
    const levelNow = Effect.fnUntraced(function* (q: Queued) {
      const bot = yield* requireBot()
      if (q.summary !== null) {
        // Nobody else may learn of it, so it never says why it didn't run. `mayRun` asked the rest.
        if (q.summary.kind === "reading") return q.level
        const [conv] = yield* sql<{ groupId: string | null }>`
          SELECT group_id FROM conversations WHERE id = ${q.conversationId}`
        const own = yield* access.levelOf(botId, q.askerId, "member", conv?.groupId ?? null)
        return own === "none" || own === "blocked" ? null : minLevel(q.level, own)
      }
      // An automation's run, and whatever else stands for the owner.
      if (q.askerId === bot.ownerId && (q.wake !== null || q.teamRunId !== null))
        return q.level !== "owner" && bot.paused ? null : q.level
      const notice = (body: string) =>
        messages
          .send({
            conversationId: q.conversationId,
            authorId: botId,
            body,
            clientId: null,
            threadRootId: q.threadRootId,
            alsoSentToRoom: false,
            kind: "system",
            guest: q.guest,
          })
          .pipe(Effect.ignoreCause, Effect.as(null))
      if (!isOutsideMember(q.askerId)) {
        const seen = yield* conversations.require(q.conversationId, q.askerId).pipe(Effect.option)
        if (seen._tag === "None") return null
      }
      // Taken back while the turn waited, or the Bot moved to another company.
      if (!(yield* mayRead(sql, botId, q.askerId, q.conversationId)))
        return yield* tellUnread(bot, q.askerId, q).pipe(Effect.as(null))
      const [conv] = yield* sql<{ botChat: boolean; groupId: string | null }>`
        SELECT kind = 'bot-chat' AS bot_chat, group_id FROM conversations WHERE id = ${q.conversationId}`
      const level = yield* access.levelOf(
        botId,
        q.askerId,
        conv?.botChat ? "chat" : q.guest ? "guest" : "member",
        conv?.groupId ?? null,
      )
      if (level === "blocked") return null
      if (level === "none") {
        // Let through this once, by the owner's answer to their request; so is the turn after an Approval it asked for.
        const [once] = yield* sql`
          SELECT 1 FROM bot_requests r WHERE r.bot_id = ${botId} AND r.person_id = ${q.askerId} AND r.state = 'allowed'
            AND (r.trigger_message_id = ${q.triggerMessageId} OR (${q.wake !== null} AND EXISTS (
              SELECT 1 FROM bot_turns t WHERE t.bot_id = r.bot_id AND t.trigger_message_id = r.trigger_message_id
                AND t.conversation_id = ${q.conversationId} AND t.thread_root_id = ${q.threadRootId}))) LIMIT 1`
        if (!once)
          return isOutsideMember(q.askerId) ? null : yield* notice(`You don't have access to ${bot.displayName}`)
      }
      const left = level === "none" ? "user" : minLevel(q.level, level)
      return left !== "owner" && bot.paused ? yield* notice(`@${bot.handle} is paused`) : left
    }, Effect.orDie)

    /** Starts queued turns while the Bot is free and its computer is up. */
    const pump: Effect.Effect<void> = Effect.gen(function* () {
      while (current === null && !stopOwedHere() && queue.length > 0 && (yield* registry.isOnline(home))) {
        // Turns wait while the Bot's owner is out of the workspace. Those of a suspended one are dropped by `mayRun`.
        if (bot0 && !(yield* workspace.allowed(bot0.ownerId))) break
        const next = queue.shift()!
        // Whoever asked was removed while the turn waited, or its Group was hidden since.
        if (next.askerId.startsWith("p_") && !(yield* workspace.acts(next.askerId))) {
          yield* drop(next, "Whoever asked isn't in this workspace")
          continue
        }
        const [place] = yield* sql<{ shown: boolean }>`
          SELECT ${workspace.conversationShown(sql`${next.conversationId}`)} AS shown`.pipe(Effect.orDie)
        if (!place!.shown) {
          yield* drop(next, HIDDEN)
          continue
        }
        // The Bot that asked was told already that it can't, or a person took over.
        if (next.requestId !== null && (yield* teams.outcome(next.requestId))?.state !== "open") {
          yield* drop(next, "Nobody waits for it any more")
          continue
        }
        // Its kind may have changed, or it left the Group, while the turn waited; summaries may be off by now.
        if (!(yield* mayRun(next))) {
          yield* drop(next, NOT_THERE)
          continue
        }
        if (next.replyId === null && next.anchored) {
          // A message deleted while its turn waited is not run, and the Bot doesn't answer it.
          const [trigger] = yield* sql<{ deletedAt: number | null }>`
            SELECT deleted_at FROM messages WHERE id = ${next.triggerMessageId}`.pipe(Effect.orDie)
          const [root] = yield* sql<{ deletedAt: number | null }>`
            SELECT deleted_at FROM messages WHERE id = ${next.threadRootId ?? next.triggerMessageId}`.pipe(Effect.orDie)
          if (!trigger || trigger.deletedAt !== null || !root || root.deletedAt !== null) {
            yield* drop(next, "Its message was deleted")
            continue
          }
        }
        const level = yield* levelNow(next)
        if (level === null) {
          yield* drop(next, "Whoever asked can't use the Bot here any more")
          continue
        }
        if (level !== next.level)
          yield* sql`UPDATE bot_turns SET level = ${level} WHERE id = ${next.turnId}`.pipe(Effect.orDie)
        const run: Run = {
          ...next,
          level,
          connectorId: home,
          asks: "mode",
          rules: "none",
          t3ThreadId: null,
          t3MessageId: null,
          machine: initial,
          text: "",
          seen: new Set(),
          texts: new Map(),
        }
        current = run
        if (next.wake?.runId) yield* automations.beginRun(next.wake.runId)
        // The turn includes the trigger: the Bot has read it.
        const [trigger] = yield* sql<{
          seq: number
        }>`SELECT seq FROM messages WHERE id = ${next.triggerMessageId}`.pipe(Effect.orDie)
        if (trigger)
          yield* conversations.advance(botId, next.conversationId, { readSeq: trigger.seq, deliveredSeq: trigger.seq })
        yield* apply(run, { _tag: "Begin" })
      }
      yield* refreshStatus
    })

    const step = (run: Run, event: Event) => apply(run, event).pipe(Effect.andThen(pump))

    /**
     * The computer is back, and the running turn waits for an Approval: its connector follows it again and says which
     * requests T3 still holds. The others are closed: answered in T3, or gone. T3 gives each request an id of its own and
     * takes one answer for it, so a card never answers another request.
     */
    const resume = (run: Run): Effect.Effect<void> =>
      Effect.gen(function* () {
        resuming = run
        const { connectorId, turnId, t3ThreadId, t3MessageId } = run
        const [computer] = yield* sql<{ resumes: boolean }>`
        SELECT capabilities ? ${CAPABILITY_RESUME} AS resumes FROM connectors WHERE id = ${connectorId}`
        const before = yield* approvals.requestsOf(turnId)
        const open =
          t3ThreadId === null || t3MessageId === null || !computer?.resumes
            ? null
            : yield* registry
                .send(
                  connectorId,
                  (commandId) => ({ _tag: "ResumeTurn", commandId, turnId, t3ThreadId, t3MessageId }),
                  "30 seconds",
                )
                .pipe(
                  Effect.map((r) => (r.ok ? (r.openRequests ?? []) : null)),
                  Effect.catchTags({
                    CommandTimeout: () => Effect.succeed(null),
                    // Away again: the next `ConnectorUp` asks.
                    ConnectorOffline: () => Effect.succeed("away" as const),
                  }),
                )
        resuming = null
        if (open === "away") return (yield* registry.isOnline(connectorId)) ? yield* resume(run) : undefined
        suspended = null
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            if (current !== run) return
            if (open === null) return yield* step(run, { _tag: "ConnectorLost", resumable: false })
            // One asked since is in neither list, and waits.
            const { pending } = yield* approvals.requestsOf(turnId)
            const held = pending.filter((id) => open.includes(id) || !before.pending.includes(id))
            for (const gone of yield* approvals.expireForTurn(turnId, held)) {
              yield* closeApproval(gone, "Expired")
              yield* apply(run, { _tag: "Decided" })
            }
            yield* pump
          }),
        )
      }).pipe(
        Effect.ensuring(Effect.sync(() => void (resuming === run && (resuming = null)))),
        Effect.catchCause((cause) => Effect.logError(`bot ${botId} couldn't pick up turn ${run.turnId}`, cause)),
      )

    // ---- start: pick up where the last activation left off -------------------
    const bot0 = yield* bots.load(botId)
    if (bot0) home = bot0.connectorId
    online = yield* registry.isOnline(home)
    const t0 = yield* now
    // In-flight turns lost their follower with the previous activation. One that waits for an Approval goes on once its
    // computer says that T3 still holds the request; T3's run of any other is stopped.
    const [kept] = yield* sql<{ waiting: Waiting }>`
      SELECT waiting FROM bot_turns
      WHERE bot_id = ${botId} AND state = 'awaiting-approval' AND connector_id = ${home}
        AND waiting ->> 't3ThreadId' IS NOT NULL AND waiting ->> 't3MessageId' IS NOT NULL
      ORDER BY id DESC LIMIT 1`
    if (kept) {
      const { all, pending } = yield* approvals.requestsOf(kept.waiting.turnId)
      if (pending.length > 0)
        current = {
          ...kept.waiting,
          machine: { state: "awaiting-approval", pending: pending.length, hasThread: true },
          seen: new Set(all),
          texts: new Map(),
        }
    }
    const lost = yield* sql<{ id: string; replyMessageId: string | null; automationRunId: string | null }>`
      UPDATE bot_turns SET state = 'interrupted', ended_at = ${t0}, stop_owed = t3_thread_id IS NOT NULL
      WHERE bot_id = ${botId} AND state IN ('starting', 'running', 'awaiting-approval')
        AND id IS DISTINCT FROM ${current?.turnId ?? null}
      RETURNING id, reply_message_id, automation_run_id`
    for (const o of yield* sql<{ id: TurnId; connectorId: ConnectorId; t3ThreadId: T3ThreadId }>`
      SELECT id, connector_id, t3_thread_id FROM bot_turns WHERE bot_id = ${botId} AND stop_owed`)
      owed.set(o.id, o)
    for (const turn of lost) {
      for (const a of yield* approvals.expireForTurn(turn.id as TurnId)) yield* closeApproval(a, "Expired")
      if (turn.replyMessageId)
        yield* messages.setBody(turn.replyMessageId as MessageId, "Interrupted: the server restarted.", false, true)
      // A restart isn't the automation's failure: it doesn't count toward turning it off.
      if (turn.automationRunId)
        yield* automations.finishRun(turn.automationRunId as AutomationRunId, {
          outcome: "skipped",
          summary: "Interrupted: the server restarted.",
        })
    }
    for (const turn of lost) yield* turnEnded(turn.id as TurnId)
    // A summary turn isn't taken up again: a reading is due anew, and who asked a question is told it failed.
    yield* sql`
      UPDATE bot_turns SET state = 'stopped', ended_at = ${t0}
      WHERE bot_id = ${botId} AND state = 'queued' AND summary_kind IS NOT NULL`
    for (const task of yield* sql<SummaryTask>`
      SELECT 'reading' AS kind, id FROM readings WHERE bot_id = ${botId} AND (state = 'running' OR EXISTS (
        SELECT 1 FROM bot_turns t WHERE t.bot_id = ${botId} AND t.summary_id = readings.id AND readings.state = 'queued'))
      UNION ALL
      SELECT 'ask' AS kind, p.id FROM private_messages p JOIN bot_turns t ON t.summary_id = p.id AND t.bot_id = p.bot_id
      WHERE p.bot_id = ${botId} AND p.kind = 'answer' AND p.closed_at IS NULL AND p.content ->> 'answer' IS NULL
        AND p.content ->> 'failed' = 'false'`)
      yield* endSummary(task, "Lost")
    // A wake turn still waiting is handed back to the scheduler, which wakes the Bot for it again.
    const waking = yield* sql<{ automationRunId: string }>`
      UPDATE bot_turns SET state = 'stopped', ended_at = ${t0}
      WHERE bot_id = ${botId} AND state = 'queued' AND automation_run_id IS NOT NULL RETURNING automation_run_id`
    if (waking.length > 0)
      yield* sql`UPDATE automation_runs SET turn_id = NULL, dispatched_at = NULL
                 WHERE ${sql.in(
                   "id",
                   waking.map((w) => w.automationRunId),
                 )} AND outcome = 'queued'`
    // A queue past the cap (older versions, or rows added behind our back) is failed, not run.
    const tooMany = yield* sql<{ id: TurnId }>`
      UPDATE bot_turns SET state = 'failed', ended_at = ${t0}
      WHERE bot_id = ${botId} AND state = 'queued' AND id NOT IN (
        SELECT id FROM bot_turns WHERE bot_id = ${botId} AND state = 'queued' ORDER BY id LIMIT ${MAX_QUEUE})
      RETURNING id`
    for (const turn of tooMany) yield* turnEnded(turn.id, "busy")
    for (const q of yield* sql<{
      id: string
      conversationId: string
      triggerMessageId: string
      threadRootId: string | null
      guest: boolean
      replyMessageId: string | null
      level: TurnLevel
      askerId: string | null
      origin: Origin
      contactId: string | null
      approvalId: string | null
      teamRunId: string | null
      askedBy: string | null
      requestId: string | null
      answers: string | null
    }>`SELECT t.id, t.conversation_id, t.trigger_message_id, t.reply_message_id, t.guest, t.level, t.asker_id,
              t.origin, t.contact_id, t.approval_id, t.team_run_id, t.request_id, t.answers,
              CASE WHEN t.team_run_id IS NOT NULL AND t.answers IS NULL AND m.author_id <> t.bot_id AND m.author_id LIKE 'b\\_%' THEN m.author_id END AS asked_by,
              CASE WHEN t.in_flow THEN NULL ELSE COALESCE(t.thread_root_id, m.thread_root_id, m.id) END AS thread_root_id
       FROM bot_turns t JOIN messages m ON m.id = t.trigger_message_id
       WHERE t.bot_id = ${botId} AND t.state = 'queued' AND t.automation_run_id IS NULL ORDER BY t.id`) {
      const followed = q.approvalId === null ? null : yield* followedBy(q.approvalId)
      queue.push({
        turnId: q.id as TurnId,
        conversationId: q.conversationId as ConversationId,
        triggerMessageId: q.triggerMessageId as MessageId,
        threadRootId: q.threadRootId as MessageId | null,
        guest: q.guest,
        replyId: q.replyMessageId as MessageId | null,
        level: q.level,
        askerId: (q.askerId ?? bot0?.ownerId) as PersonId,
        origin: q.origin,
        contactId: q.contactId,
        teamRunId: q.teamRunId as TeamRunId | null,
        askedBy: q.askedBy as BotId | null,
        requestId: q.requestId,
        answers: q.answers,
        wake: followed && followUpOf(followed),
        anchored: true,
        summary: null,
      })
    }
    yield* settleStops
    suspended = current
    if (suspended !== null && online) yield* Effect.forkIn(resume(suspended), scope)
    yield* pump

    /** `approvals_request`: an Approval of the running turn, outside T3's own requests. */
    const askFromTool = (
      turnId: TurnId,
      kind: string,
      summary: string,
    ): Effect.Effect<ApprovalId, Conflict | NotFound | Forbidden | Invalid | RateLimited> =>
      Effect.gen(function* () {
        const run = current
        if (!run || run.turnId !== turnId || run.summary !== null)
          return yield* new Conflict({ message: "Approvals can be asked only during a running turn" })
        yield* ensureAnchor(run)
        const approval = yield* askOwner(run, {
          t3RequestId: `${NAWAH_REQUEST}ask:${newId("k")}`,
          tool: kind,
          summary,
          detail: null,
          reason: "gate",
        })
        if (approval === null) {
          yield* refuse(run)
          yield* pump
          return yield* new Conflict({ message: NO_CARD })
        }
        return approval.id
      })

    // ---- handlers ------------------------------------------------------------
    const locked = <A, E>(self: Effect.Effect<A, E>) => lock.withPermits(1)(self)
    return Bot.of({
      Trigger: ({ payload }) => {
        const team = payload.team
        /** A team step that didn't get a turn gives its reserved step back, so the run can end; so does an answer. */
        let attached = false
        /** What the Bot that asked is told when this one takes no turn. */
        let refusal: Reason = "unavailable"
        return locked(
          Effect.gen(function* () {
            const bot = yield* bots.load(botId)
            if (!bot) return
            const [trigger] = yield* sql<{
              threadRootId: string | null
              botChat: boolean
              groupId: string | null
              guest: boolean
              authorId: string
            }>`
              SELECT m.thread_root_id, c.group_id, c.kind = 'bot-chat' AS bot_chat, m.author_id,
                     NOT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = m.conversation_id AND p.member_id = ${botId}) AS guest
              FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ${payload.messageId}`
            if (!trigger || !(yield* allowedIn(sql, botId, payload.conversationId))) return
            // A "single" bot-chat answers a top-level message in the main flow. A reply in an older thread
            // (from before a switch to "single") still goes to that thread and its T3 thread.
            const inFlow = bot.chatMode === "single" && trigger.botChat && trigger.threadRootId === null
            const threadRootId = inFlow ? null : ((trigger.threadRootId ?? payload.messageId) as MessageId | null)
            /** A short notice from the Bot where it would have answered. */
            const notice = (body: string, ref: string | null = null) =>
              messages.send({
                conversationId: payload.conversationId,
                authorId: botId,
                body,
                clientId: null,
                threadRootId,
                alsoSentToRoom: false,
                kind: "system",
                ...(ref ? { ref } : {}),
                guest: trigger.guest,
              })

            // A handoff reaches only a member Bot: a guest answers people's mentions alone.
            if (team && trigger.guest) return
            // Who may start a turn, at what level (SPEC permissions §C). A team step is the run's starter's turn.
            const askerId = team ? team.askerId : trigger.authorId
            const answers = team?.answers ?? null
            const place = trigger.botChat ? "chat" : trigger.guest ? "guest" : "member"
            const asked = yield* access.levelOf(botId, askerId, place, trigger.groupId)
            if (asked === "blocked") return
            if (team && asked === "none")
              return yield* notice(`@${bot.handle} can't be used by the person who started this`)
            if (asked === "none" && !payload.granted) {
              // An outside person can't ask the owner for access: the Bot just doesn't answer them.
              if (isOutsideMember(askerId)) return
              if (place === "chat") return yield* notice(`You don't have access to ${bot.displayName}`)
              yield* requests.open(botId, askerId as PersonId, {
                conversationId: payload.conversationId,
                triggerMessageId: payload.messageId,
                threadRootId,
                guest: trigger.guest,
              })
              return
            }
            // The one who asks lets this Bot's AI company have their words (a team step's Bot asks for itself).
            if (!(yield* mayRead(sql, botId, askerId, payload.conversationId)))
              return yield* tellUnread(bot, askerId, {
                conversationId: payload.conversationId,
                threadRootId,
                guest: trigger.guest,
              })
            const own: TurnLevel =
              asked === "none" ? "user" : asked === "trusted" ? "trusted" : asked === "user" ? "user" : "owner"
            // Every step runs at the lower of the run's level and the starter's own level with this Bot: a `user`
            // starter can't reach owner level through another Bot, even one they own (SPEC bot-platform §4).
            const level: TurnLevel = team ? minLevel(team.level, own) : own
            if (level !== "owner") {
              if (bot.paused) return yield* notice(`@${bot.handle} is paused`)
              const t0 = yield* now
              const recent = yield* sql<{ startedAt: number }>`
                SELECT started_at FROM bot_turns
                WHERE bot_id = ${botId} AND asker_id = ${askerId} AND started_at > ${t0 - 3_600_000}
                  -- Being told an answer isn't being asked: that turn was counted, and each request has one of these.
                  AND answers IS NULL
                ORDER BY started_at LIMIT 10000`
              const limit = bot.levelCaps[level].turnsPerHour
              if (recent.length >= limit && answers === null) {
                refusal = "busy"
                const oldest = recent[Math.max(0, recent.length - limit)]?.startedAt ?? t0
                const minutes = Math.max(1, Math.ceil((oldest + 3_600_000 - t0) / 60_000))
                return yield* notice(`@${bot.handle} is busy for you. Try again in ${minutes} min`)
              }
            }

            if (queue.length >= MAX_QUEUE && answers === null) {
              refusal = "busy"
              return yield* notice(`${bot.displayName} is busy; try again later`)
            }
            const turnId = newId("t") as TurnId
            const origin: Origin = team?.origin ?? (isOutsideMember(askerId) ? "outside" : "person")
            const contactId = team ? team.contactId : isOutsideMember(askerId) ? askerId : null
            const t = yield* now
            const queued = sql`
              INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, thread_root_id, in_flow, guest, state,
                                     level, asker_id, connector_id, started_at, team_run_id, origin, contact_id,
                                     request_id, answers)
              VALUES (${turnId}, ${botId}, ${payload.conversationId}, ${payload.messageId}, ${threadRootId}, ${inFlow},
                      ${trigger.guest}, 'queued', ${level}, ${askerId}, ${home}, ${t},
                      ${team?.runId ?? null}, ${origin}, ${contactId}, ${team?.requestId ?? null}, ${answers})`
            if (answers !== null) {
              attached = true
              // Told in the same step, so it hears it once, whatever happens in between.
              if (
                !(yield* sql.withTransaction(
                  Effect.andThen(teams.told(answers), (first) =>
                    first ? Effect.as(queued, true) : Effect.succeed(false),
                  ),
                ))
              )
                return
            } else yield* queued
            if (team && team.step !== null) {
              attached = true
              // The run was stopped (or ended) while this Bot was being woken: the turn never runs.
              if (!(yield* teams.attach(team.runId, team.step, turnId))) {
                yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${turnId}`
                yield* turnEnded(turnId)
                return
              }
            }
            queue.push({
              turnId,
              conversationId: payload.conversationId,
              triggerMessageId: payload.messageId,
              threadRootId,
              guest: trigger.guest,
              replyId: null,
              level,
              askerId: askerId as PersonId,
              origin,
              contactId,
              teamRunId: team?.runId ?? null,
              askedBy: answers === null ? (team?.askedBy ?? null) : null,
              requestId: team?.requestId ?? null,
              answers,
              wake: null,
              anchored: true,
              summary: null,
            })
            yield* pump
          }),
        ).pipe(
          Effect.ensuring(
            Effect.suspend(() =>
              team && !attached ? teams.refused(team, refusal).pipe(Effect.flatMap(wake)) : Effect.void,
            ),
          ),
          Effect.orDie,
          Effect.asVoid,
        )
      },

      Wake: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const runId = payload.runId
            const bot = yield* bots.load(botId)
            if (!bot) return
            const automation = yield* automations.load(payload.automationId)
            if (!automation || automation.botId !== botId)
              return yield* automations.finishRun(runId, { outcome: "failed", summary: "The automation was deleted" })
            const [run] = yield* sql<{
              reason: string
              placeConversationId: string | null
              placeThreadRootId: string | null
            }>`
              SELECT reason, place_conversation_id, place_thread_root_id FROM automation_runs
              WHERE id = ${runId} AND ended_at IS NULL AND turn_id IS NULL`
            // Already taken (a second dispatch of the same run).
            if (!run) return
            const skipped = (summary: string) => automations.finishRun(runId, { outcome: "skipped", summary })
            if (!(yield* workspace.acts(bot.ownerId)))
              return yield* skipped("The Bot's owner is suspended or not in this workspace")
            if (payload.payload !== undefined)
              yield* sql`UPDATE automation_runs SET payload = ${payload.payload} WHERE id = ${runId}`
            const [agent] = yield* sql<{ initiative: Initiative; gates: Gates }>`
              SELECT initiative, gates FROM bots WHERE id = ${botId}`
            const gates = { ...DEFAULT_GATES, ...agent?.gates }
            // A `connection` run answers one outside person's message: it waits its turn instead of being skipped
            // while the run for someone else's message is still going.
            const busy =
              automation.when._tag !== "connection" &&
              [current, ...queue].some((q) => q?.wake?.automationId === automation.id)
            // "Run now" is the owner's own test: only a run still going stops it.
            const skip =
              run.reason === "Run now"
                ? busy
                  ? "busy"
                  : null
                : skipReason({
                    paused: bot.paused,
                    initiative: agent?.initiative ?? "schedules",
                    kind: automation.when._tag,
                    createdBy: automation.createdBy,
                    activeHours: automation.activeHours,
                    timeZone: automation.timeZone,
                    now: yield* now,
                    busy,
                  })
            if (skip !== null) return yield* skipped(SKIP_WORDS[skip])
            if (queue.length >= MAX_QUEUE) return yield* skipped("The Bot is busy")

            const target = automation.target
            const fail = (summary: string) => automations.finishRun(runId, { outcome: "failed", summary })
            // Where it posts: the owner's Bot chat unless the target says otherwise. A "group" Bot has none: its
            // Group's default room, but never what was meant for the owner alone.
            const inGroup = bot.kind === "group"
            if (inGroup && target._tag === "bot-chat") return yield* fail("This Bot has no Bot Chat: pick a room")
            const base = inGroup
              ? yield* defaultRoom(sql, botId)
              : (yield* conversations.openBotChat(bot.ownerId, botId)).id
            if (base === null) {
              const why = "The Bot's Group has no room you both see"
              yield* tellOwner({ inbox, events }, bot.ownerId, botId, `"${automation.name}" didn't run. ${why}`)
              return yield* fail(why)
            }
            let conversationId = base
            let placeRoot: MessageId | null = null
            if (target._tag === "conversation" || (target._tag === "in-place" && run.placeConversationId !== null)) {
              const there = (
                target._tag === "conversation" ? target.conversationId : run.placeConversationId!
              ) as ConversationId
              const [member] = yield* sql<{ shown: boolean; channel: boolean }>`
                SELECT ${workspace.conversationShown(sql`${there}`)} AS shown,
                  EXISTS (SELECT 1 FROM conversations WHERE id = ${there} AND kind = 'channel') AS channel
                FROM participants WHERE conversation_id = ${there} AND member_id = ${botId}`
              if (!member || !(yield* allowedIn(sql, botId, there))) return yield* fail(NOT_THERE)
              // Not a failure: it posts again when the server shows that Group again.
              if (!member.shown) return yield* skipped(HIDDEN)
              if (member.channel && !rules.channels) return yield* skipped("Channels are off on this server")
              conversationId = there
              if (target._tag === "in-place") placeRoot = run.placeThreadRootId as MessageId | null
            }
            const quiet = target._tag === "quiet"
            // proactivePost "always": a post in a Group room waits for the owner's Approval; the turn runs in the Bot
            // chat, or for a "group" Bot in the room itself, where only the card shows.
            let postTo: WakeInfo["postTo"] = null
            if ((inGroup ? !quiet : conversationId !== base) && gates.proactivePost === "always") {
              const [room] = yield* sql`SELECT 1 FROM rooms WHERE conversation_id = ${conversationId}`
              if (room) {
                postTo = { conversationId, placeRoot }
                if (!inGroup) {
                  conversationId = base
                  placeRoot = null
                }
              }
            }
            const silenceable = automation.skipIfNothingNew || automation.when._tag === "check-in"
            // Someone but the owner wrote what it reacts to: an event's message, a webhook body, an outside person.
            // The owner's own "Run now" is theirs.
            const { _tag: when } = automation.when
            const origin: Origin =
              run.reason !== "Run now" && (when === "event" || when === "webhook" || when === "connection")
                ? when
                : "automation"
            // A Connection's run answers whoever wrote, wherever it runs or posts; an event's only when it answers in
            // place, in an outside person's Thread.
            const [place] = yield* sql<{ authorId: string }>`
              SELECT author_id FROM messages WHERE id = ${run.placeThreadRootId}`
            const theirs = place && isOutsideMember(place.authorId) ? place.authorId : null
            const contactId =
              origin === "connection"
                ? (theirs ?? UNKNOWN_CONTACT)
                : origin !== "automation" && target._tag === "in-place"
                  ? theirs
                  : null
            const info: WakeInfo = {
              runId,
              automationId: automation.id,
              name: automation.name,
              kind: automation.when._tag,
              reason: payload.reason,
              defer: silenceable || quiet || postTo !== null,
              silenceable,
              quiet,
              fresh: automation.thread === "fresh" || automation.when._tag === "check-in",
              placeRoot,
              postTo,
              follows: null,
            }
            yield* enqueueWake(conversationId, info, {
              level: origin === "automation" ? "owner" : "user",
              askerId: bot.ownerId,
              origin,
              contactId,
              guest: false,
              teamRunId: null,
              requestId: null,
            })
          }),
        ).pipe(Effect.orDie, Effect.asVoid),

      Read: ({ payload: { readingId } }) =>
        locked(
          Effect.gen(function* () {
            // Handed on twice: it is here already.
            if ([current, ...queue].some((q) => q?.summary?.id === readingId)) return
            const reading = yield* readings.queued(readingId)
            if (!reading) return
            const task = { kind: "reading", id: readingId } as const
            if (queue.length >= MAX_QUEUE || !(yield* maySummarize(task)))
              return yield* readings.end(botId, readingId, "Lost")
            // Other people wrote all it reads: never above level `user`, whoever owns the Bot.
            yield* queueSummary(
              task,
              { conversationId: reading.conversationId, askerId: reading.ownerId, level: "user" },
              "last",
            )
            yield* pump
          }),
        ).pipe(Effect.orDie),

      PrivateAsk: ({ payload: { id } }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* requireBot()
            const asked = yield* privateMessages.asked(id)
            const task = { kind: "ask", id } as const
            if (!asked || !(yield* maySummarize(task))) return yield* new NotFound({ what: "private message", id })
            const level = yield* access.levelOf(botId, asked.personId, "member", asked.groupId)
            if (level === "none" || level === "blocked")
              return yield* new Forbidden({ message: "You can't use this Bot here" })
            // An answer is waited for, so nothing queues for a computer that is off.
            const [computer] = yield* sql<{ able: boolean }>`
              SELECT capabilities @> ${SUMMARY_CAPABILITIES}::jsonb AS able FROM connectors WHERE id = ${home}`
            if (!(yield* registry.isOnline(home)))
              return yield* new Invalid({ message: `${bot.displayName}'s computer is off. Try again later` })
            if (!computer?.able)
              return yield* new Invalid({
                message: `${bot.displayName} can't answer yet: its owner has to update nawah-connector on their computer`,
              })
            if (queue.length >= MAX_QUEUE)
              return yield* new Invalid({ message: `${bot.displayName} is busy; try again later` })
            if (level !== "owner") {
              const t = yield* now
              const limit = bot.levelCaps[level].turnsPerHour
              const recent = yield* sql<{ startedAt: number }>`
                SELECT started_at FROM bot_turns
                WHERE bot_id = ${botId} AND asker_id = ${asked.personId} AND started_at > ${t - 3_600_000}
                ORDER BY started_at DESC LIMIT ${Math.max(1, limit)}`
              if (recent.length >= limit)
                return yield* new RateLimited({ retryAfterMs: (recent.at(-1)?.startedAt ?? t) + 3_600_000 - t })
            }
            yield* queueSummary(task, { conversationId: asked.conversationId, askerId: asked.personId, level }, "last")
            yield* pump
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),

      Ask: ({ payload }) => locked(askFromTool(payload.turnId, payload.kind, payload.summary)),

      NewConversation: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* requireBot()
            // Each person's Bot Chat is theirs: they start it over, not the owner.
            const [conv] = yield* sql<{ mine: boolean }>`
              SELECT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id = ${payload.actor}) AS mine
              FROM conversations c WHERE c.id = ${payload.conversationId} AND c.kind = 'bot-chat' AND c.bot_id = ${botId}`
            if (!conv) return yield* new NotFound({ what: "conversation", id: payload.conversationId })
            if (!conv.mine) return yield* new Forbidden(known("chat-not-yours"))
            if (bot.chatMode !== "single")
              return yield* new Invalid({
                message: `${bot.displayName} answers in threads; there is no one conversation to reset`,
              })
            // A waiting turn would land in the old T3 thread, or save its thread over the reset.
            const here = (q: Queued | null) => q?.conversationId === payload.conversationId
            if (here(current) || queue.some(here)) return yield* new Invalid(known("bot-working-here"))
            yield* sql`UPDATE conversations SET bot_t3_thread_id = NULL WHERE id = ${payload.conversationId}`
            yield* messages.send({
              conversationId: payload.conversationId,
              authorId: botId,
              body: "New conversation",
              clientId: null,
              threadRootId: null,
              alsoSentToRoom: false,
              kind: "system",
              ref: "new-conversation",
            })
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),

      Retire: () =>
        locked(
          Effect.gen(function* () {
            yield* teams.botLeaves(botId).pipe(Effect.flatMap(wake))
            queue.length = 0
            const run = current
            current = null
            const bot = yield* bots.load(botId)
            if (!bot) return
            if (!run) return
            if (run.replyId !== null)
              yield* messages.setBody(
                run.replyId,
                [run.text, "Stopped: the Bot was deleted."].filter((x) => x).join("\n\n"),
                false,
                true,
              )
            if (run.t3ThreadId === null) return
            const t3ThreadId = run.t3ThreadId
            // Not awaited: a hung computer must not hold up the delete.
            yield* registry
              .send(
                run.connectorId,
                (commandId) => ({ _tag: "Stop", commandId, turnId: run.turnId, t3ThreadId }),
                "20 seconds",
              )
              .pipe(Effect.ignoreCause, Effect.forkIn(scope))
          }),
        ).pipe(Effect.orDie),

      Move: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const { connectorId, t3ProjectId, t3ProjectName, keepModel, company } = payload
            const removed = yield* sql.withTransaction(
              Effect.gen(function* () {
                yield* sql`
                  UPDATE bots SET connector_id = ${connectorId}, t3_project_id = ${t3ProjectId}, t3_project_name = ${t3ProjectName},
                                  model = CASE WHEN ${keepModel} THEN model END WHERE id = ${botId}`
                yield* bots.setCompany(botId, company)
                yield* sql`UPDATE bot_turns SET connector_id = ${connectorId} WHERE bot_id = ${botId} AND state = 'queued'`
                yield* sql`UPDATE bot_turns SET moved_away = true WHERE bot_id = ${botId} AND state <> 'queued'`
                // What the owner allowed on one computer says nothing about another; a prefix rule, about another folder.
                return yield* sql`
                  DELETE FROM approval_rules WHERE bot_id = ${botId} AND (match = 'prefix' OR ${connectorId !== home})
                  RETURNING id`
              }),
            )
            home = connectorId
            online = yield* registry.isOnline(home)
            // The running turn is stopped on the computer it started on; the next one starts on the new one.
            if (current) {
              current.moved = true
              yield* step(current, { _tag: "StopRequested" })
            } else yield* pump
            return removed.length
          }),
        ).pipe(Effect.orDie),

      PlacesChanged: () =>
        locked(
          Effect.gen(function* () {
            for (const q of queue.splice(0))
              if (yield* mayRun(q)) queue.push(q)
              else yield* drop(q, NOT_THERE)
            if (current && !(yield* mayRun(current))) yield* step(current, { _tag: "StopRequested" })
            else yield* pump
            // A held post may still go out though the Bot Chat with its card closed: its owner gets another card.
            const unseen = yield* sql<{ id: ApprovalId; ownerId: PersonId }>`
              SELECT a.id, b.owner_id FROM approvals a JOIN bots b ON b.id = a.bot_id
              WHERE a.bot_id = ${botId} AND a.state = 'pending' AND a.t3_request_id LIKE 'nawah:post:%'
                AND ${workspace.conversationShown(sql`a.conversation_id`)} AND NOT EXISTS (
                SELECT 1 FROM messages m JOIN participants p ON p.conversation_id = m.conversation_id
                WHERE m.kind = 'approval' AND m.ref = a.id AND p.member_id = b.owner_id)`
            for (const { id, ownerId } of unseen) {
              const found = yield* approvals.find(id)
              if (found)
                yield* postCards({ sql, messages, conversations }, found.approval, {
                  ownerId,
                  threadRootId: null,
                  guest: false,
                })
            }
          }),
        ).pipe(Effect.orDie),

      ConnectorUp: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            yield* settleStops
            // A computer the Bot has since left says nothing else about it.
            if (payload.connectorId !== undefined && payload.connectorId !== home) return
            online = true
            if (suspended !== null && suspended === current && resuming !== current)
              yield* Effect.forkIn(resume(suspended), scope)
            yield* pump
          }),
        ),

      ConnectorDown: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            if (payload.connectorId !== undefined && payload.connectorId !== home) return
            online = false
            if (current) {
              // A summary turn is neither sent again nor picked up: the first may still run there, and what it was given
              // may be deleted by the time the computer is back. It ends as lost, and what comes next is a new turn.
              const forGood = payload.forGood === true || current.summary !== null
              yield* step(current, {
                _tag: "ConnectorLost",
                resumable: !forGood && current.t3MessageId !== null,
                forGood: current.summary !== null,
              })
              suspended = current
            } else yield* refreshStatus
          }),
        ),

      TurnEvent: ({ payload: { event, noCard, action } }) =>
        locked(
          Effect.gen(function* () {
            // T3 names a thread up to ~45 s after the run: the title may come once the turn is over.
            if (event._tag === "ThreadTitled") {
              // An outside person's Thread takes its name only from a turn that answers them: another one's may say what
              // the members wrote about them.
              const [turn] = yield* sql<{ threadRootId: string }>`
                SELECT t.thread_root_id FROM bot_turns t JOIN messages r ON r.id = t.thread_root_id
                WHERE t.id = ${event.turnId} AND t.bot_id = ${botId} AND NOT t.in_flow
                  AND (r.author_id NOT LIKE 'x\\_%' OR r.author_id = t.contact_id)
                  -- An automation's Thread has its task's name: T3 would name it after our own prompt.
                  AND r.ref IS DISTINCT FROM 'automation-run'`
              if (!turn) return
              yield* messages.setThreadTitleFromT3(turn.threadRootId as MessageId, event.title)
              return
            }
            const run = current
            if (!run || run.turnId !== event.turnId) return
            // Stopping also withdraws what it asked for: no Approval, no card, no Always-allow rule.
            if (run.summary !== null && actedOn(event)) return yield* step(run, { _tag: "StopRequested" })
            switch (event._tag) {
              case "ApprovalRequested": {
                if (noCard) return yield* step(run, { _tag: "ToolAllowed", requestId: event.requestId })
                // Asked again after a restart, it brings the text this server never had.
                const text = wholeText(event)
                if (text !== null) run.texts.set(event.requestId, text)
                if (run.seen.has(event.requestId)) return
                run.seen.add(event.requestId)
                const similar = run.rules === "all" ? prefixOf(event) : null
                const allowed = yield* approvals.isAllowed(botId, {
                  tool: event.tool,
                  exact: run.rules === "none" ? null : text,
                  prefix: similar,
                })
                return yield* step(
                  run,
                  allowed
                    ? { _tag: "AutoAllowed", requestId: event.requestId, summary: event.summary }
                    : {
                        _tag: "ApprovalNeeded",
                        requestId: event.requestId,
                        tool: event.tool,
                        summary: event.summary,
                        detail: event.detail,
                        similar,
                        action: action ?? null,
                      },
                )
              }
              case "QuestionAsked": {
                if (run.seen.has(event.requestId)) return
                run.seen.add(event.requestId)
                return yield* step(run, {
                  _tag: "ApprovalNeeded",
                  requestId: event.requestId,
                  tool: "question",
                  summary: (event.questions[0]?.question ?? "Question").replace(/\s+/g, " ").trim(),
                  detail: null,
                  questions: event.questions,
                })
              }
              case "Todos": {
                if (run.replyId === null) return
                const items = event.items
                return yield* events.publish(yield* conversations.participantPersons(run.conversationId), {
                  _tag: "BotTodos",
                  botId,
                  turnId: run.turnId,
                  replyMessageId: run.replyId,
                  items,
                })
              }
              default:
                // Text, Step, Html, Completed, Failed and Stopped are machine events as they come.
                return yield* step(run, event)
            }
          }),
        ).pipe(Effect.orDie),

      Stop: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* requireBot()
            // The owner stops any turn; someone else stops the ones they asked for.
            const mayStop = (q: Queued) => payload.actor === bot.ownerId || payload.actor === q.askerId
            if (current?.turnId === payload.turnId) {
              if (!mayStop(current)) return yield* new Forbidden(known("turn-not-yours"))
              return yield* step(current, { _tag: "StopRequested" })
            }
            const i = queue.findIndex((q) => q.turnId === payload.turnId)
            if (i < 0) {
              // Someone else's guess at a turn id learns nothing.
              if (payload.actor !== bot.ownerId) return yield* new Forbidden(known("turn-not-yours"))
              return yield* new NotFound({ what: "turn", id: payload.turnId })
            }
            if (!mayStop(queue[i]!)) return yield* new Forbidden(known("turn-not-yours"))
            const [stopped] = queue.splice(i, 1)
            const t = yield* now
            yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${payload.turnId}`
            yield* turnEnded(payload.turnId)
            if (stopped?.wake?.runId)
              yield* automations.finishRun(stopped.wake.runId, { outcome: "failed", summary: "Stopped." })
            if (stopped?.summary) yield* endSummary(stopped.summary, "Failed")
            yield* refreshStatus
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),

      Decide: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const found = yield* approvals.find(payload.approvalId)
            if (!found || found.approval.botId !== botId)
              return yield* new NotFound({ what: "approval", id: payload.approvalId })
            if (found.ownerId !== payload.actor) return yield* new Forbidden(known("approval-not-yours"))
            const a = found.approval
            // A reply held before it leaves through a Connection: its turn is long over.
            if (a.tool === SEND_OUTSIDE_TOOL) return yield* outbox.decide(a, payload.decision, payload.actor)
            if (a.t3RequestId.startsWith(NAWAH_REQUEST)) return yield* decideNawah(a, payload.decision, payload.actor)
            if (a.questions) return yield* new Invalid(known("approval-needs-answers"))
            if (payload.decision === "always-allow-similar" && a.similar === null)
              return yield* new Invalid(known("approval-exact-only"))
            const run = current
            if (a.state !== "pending" || !run || run.turnId !== a.turnId)
              return yield* new Conflict(known("approval-closed"))
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null) return yield* new Invalid(known("bot-starting"))
            const text = run.texts.get(a.t3RequestId)
            if (payload.decision === "always-allow" && text === undefined)
              return yield* new Invalid(known("approval-once-only"))
            // T3's Claude adapter knows only accept and acceptForSession: "always" is our own saved rule.
            const decision: T3Decision = payload.decision === "deny" ? "decline" : "accept"
            const result = yield* registry
              .send(
                run.connectorId,
                (commandId) => ({
                  _tag: "Respond",
                  commandId,
                  turnId: run.turnId,
                  t3ThreadId,
                  requestId: a.t3RequestId,
                  decision,
                }),
                "20 seconds",
              )
              .pipe(
                Effect.catchTags({
                  ConnectorOffline: () => Effect.fail(new Invalid(known("computer-offline"))),
                  CommandTimeout: () => Effect.fail(new Invalid(known("computer-silent"))),
                }),
              )
            if (!result.ok)
              return yield* new Invalid(result.error ? { message: result.error } : known("approval-not-taken"))
            const settled = yield* approvals.settle(
              a.id,
              payload.decision === "deny" ? "denied" : "allowed",
              payload.actor,
            )
            if (!settled) return yield* new Conflict(known("approval-closed"))
            if (payload.decision === "always-allow")
              yield* approvals.addRule(botId, a.tool, text!, "exact", payload.actor)
            if (payload.decision === "always-allow-similar")
              yield* approvals.addRule(botId, a.tool, a.similar!, "prefix", payload.actor)
            yield* closeApproval(
              settled,
              payload.decision === "deny" ? "Denied" : payload.decision === "allow-once" ? "Allowed" : "Always allowed",
            )
            yield* step(run, { _tag: "Decided" })
            return settled
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),

      Answer: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const found = yield* approvals.find(payload.approvalId)
            if (!found || found.approval.botId !== botId)
              return yield* new NotFound({ what: "approval", id: payload.approvalId })
            if (found.ownerId !== payload.actor) return yield* new Forbidden(known("approval-not-yours"))
            const a = found.approval
            if (!a.questions) return yield* new Invalid(known("approval-no-questions"))
            const run = current
            if (a.state !== "pending" || !run || run.turnId !== a.turnId)
              return yield* new Conflict(known("approval-closed"))
            const problem = checkAnswers(a.questions, payload.answers)
            if (problem !== null) return yield* new Invalid({ message: problem })
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null) return yield* new Invalid(known("bot-starting"))
            const result = yield* registry
              .send(
                run.connectorId,
                (commandId) => ({
                  _tag: "Answer",
                  commandId,
                  turnId: run.turnId,
                  t3ThreadId,
                  requestId: a.t3RequestId,
                  answers: payload.answers,
                }),
                "20 seconds",
              )
              .pipe(
                Effect.catchTags({
                  ConnectorOffline: () => Effect.fail(new Invalid(known("computer-offline"))),
                  CommandTimeout: () => Effect.fail(new Invalid(known("computer-silent"))),
                }),
              )
            if (!result.ok)
              return yield* new Invalid(result.error ? { message: result.error } : known("approval-not-taken"))
            const settled = yield* approvals.settle(a.id, "allowed", payload.actor, payload.answers)
            if (!settled) return yield* new Conflict(known("approval-closed"))
            yield* closeApproval(settled, "Answered")
            yield* step(run, { _tag: "Decided" })
            return settled
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),
    })
  }).pipe(Effect.orDie),
  // A turn can wait a long time for an approval; the entity must outlive that.
  { maxIdleTime: "12 hours" },
)
