import {
  ApiError,
  Answers,
  Approval,
  ApprovalDecision,
  ConnectorId as ConnectorIdSchema,
  ApprovalId,
  Conflict,
  ConversationId,
  Forbidden,
  Invalid,
  isOutsideMember,
  MessageId,
  NotFound,
  PersonId,
  stricterMode,
  T3Decision,
  TeamRunId,
  TurnEvent,
  TurnId,
  BotId as BotIdSchema,
  type BotId,
  type ConnectorId,
  type LevelCaps,
  type Recipe,
  type RuntimeMode,
  type T3ThreadId,
} from "@nawah/contracts"
import { Cause, Effect, Schema, Semaphore } from "effect"
import { Entity } from "effect/cluster"
import { Rpc } from "effect/rpc"
import { SqlClient } from "effect/sql"
import { BotGates, outsideTurnMode } from "../connections/BotGates.ts"
import { OutsideOutbox } from "../connections/OutsideOutbox.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { type ContentRow, textOf } from "../messages/content.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { BotRunners } from "../permissions/BotRunners.ts"
import { asMember, newId, now } from "../util.ts"
import { ApprovalService, SEND_OUTSIDE_TOOL } from "./ApprovalService.ts"
import { BotRequests } from "./BotRequests.ts"
import { BotService } from "./BotService.ts"
import { TeamRunService, type TeamWake } from "../teams/TeamRunService.ts"
import { minLevel, type TurnLevel } from "../teams/limits.ts"
import { rosterFor } from "../teams/roster.ts"
import { buildPrompt, CONTEXT_LIMIT, PIN_LIMIT, type Line } from "./prompt.ts"
import { checkAnswers, patternFor } from "./rules.ts"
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
          step: Schema.Int,
          askedBy: BotIdSchema,
          level: Schema.Literals(["owner", "trusted", "user"]),
          askerId: PersonId,
        }),
      ),
    },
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
  /** A computer this Bot may run on came up (or went down): the owner's, or a person's who runs it. Left out: the owner's. */
  Rpc.make("ConnectorUp", { payload: { connectorId: Schema.optionalKey(ConnectorIdSchema) } }),
  Rpc.make("ConnectorDown", { payload: { connectorId: Schema.optionalKey(ConnectorIdSchema) } }),
  Rpc.make("TurnEvent", { payload: { event: TurnEvent } }),
])

/** Triggers a Bot keeps waiting; one more gets "busy" instead of a turn. */
export const MAX_QUEUE = 50

/** Start errors the server words itself; any other `StartFailed` text came from a person's computer. */
const OWN_START_ERRORS = new Set([
  "Your computer setup for this Bot changed. Ask again",
  "Your computer didn't answer in time",
  "T3 didn't start the turn",
])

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
  /** The author of the trigger: the one who may stop the turn, and whose computer it runs on when `runnerPersonId` is set. */
  readonly askerId: PersonId
  /** The computer the turn runs on. */
  readonly connectorId: ConnectorId
  /** Whose computer that is when it isn't the owner's: they answer its approvals, and see its steps. */
  readonly runnerPersonId: PersonId | null
  /** The team run this turn is a step of, and the Bot whose mention woke it (its reply's "asked by"). */
  readonly teamRunId: TeamRunId | null
  readonly askedBy: BotId | null
}

interface Run extends Queued {
  replyId: MessageId | null
  t3ThreadId: T3ThreadId | null
  machine: Machine
  /** The reply text so far (T3 sends the whole text each time). */
  text: string
  /** T3 request ids already handled, so a repeated request doesn't ask twice. */
  readonly seen: Set<string>
}

export const BotEntityLayer = Bot.toLayer(
  Effect.gen(function* () {
    const botId = String((yield* Entity.CurrentAddress).entityId) as BotId
    const sql = yield* SqlClient.SqlClient
    const bots = yield* BotService
    const approvals = yield* ApprovalService
    const access = yield* BotAccess
    const requests = yield* BotRequests
    const runners = yield* BotRunners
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
    const scope = yield* Effect.scope
    const lock = Semaphore.makeUnsafe(1)

    const queue: Array<Queued> = []
    let current: Run | null = null
    let online = false
    let lastStatus = ""

    const requireBot = Effect.fnUntraced(function* () {
      const bot = yield* bots.load(botId)
      if (!bot) return yield* Effect.die(new NotFound({ what: "bot", id: botId }))
      return bot
    })

    /** Last status told to each person who runs this Bot on their own computer. */
    const runnerKeys = new Map<string, string>()

    /**
     * The Bot's status is its owner's computer: a turn on someone else's computer doesn't show in it. Each person with
     * a turn on their own computer gets that computer's state in `RunnerStatusChanged`, and an idle one when it's over.
     */
    const refreshStatus = Effect.gen(function* () {
      const ownerRun = current?.runnerPersonId === null ? current : null
      const s = statusOf({
        online,
        current: ownerRun?.machine.state ?? null,
        waiting: queue.filter((q) => q.runnerPersonId === null).length,
      })
      const key = JSON.stringify(s)
      if (key !== lastStatus) {
        lastStatus = key
        yield* bots.setStatus(botId, s)
      }
      const involved = new Map<string, ConnectorId>()
      for (const q of current ? [current, ...queue] : queue)
        if (q.runnerPersonId !== null) involved.set(q.runnerPersonId, q.connectorId)
      for (const person of new Set([...involved.keys(), ...runnerKeys.keys()])) {
        const connectorId = involved.get(person)
        const status =
          connectorId === undefined
            ? ({ state: "idle", detail: null } as const)
            : statusOf({
                online: yield* registry.isOnline(connectorId),
                current: current?.runnerPersonId === person ? current.machine.state : null,
                waiting: queue.filter((q) => q.runnerPersonId === person).length,
              })
        const runnerKey = JSON.stringify(status)
        if (runnerKeys.get(person) === runnerKey) continue
        if (connectorId === undefined) runnerKeys.delete(person)
        else runnerKeys.set(person, runnerKey)
        yield* events.publish([person as PersonId], { _tag: "RunnerStatusChanged", status: { botId, ...status } })
      }
    })

    // ---- effects -----------------------------------------------------------

    /** Closes an approval's card for everyone and clears the Inbox item of the person who answers it. */
    const closeApproval = Effect.fnUntraced(function* (approval: Approval, label: string) {
      const found = yield* approvals.find(approval.id)
      const messageId = yield* approvals.messageOf(approval.id)
      if (messageId) yield* messages.setBody(messageId as MessageId, label, false)
      const t = yield* now
      yield* sql`UPDATE inbox_items SET read_at = ${t} WHERE approval_id = ${approval.id} AND read_at IS NULL`
      if (found) yield* events.publish([found.answererId], { _tag: "ApprovalUpserted", approval })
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

    /** Sends a command nobody waits for (the turn already moved on); a failure only means the computer is gone. */
    const sendQuietly = (connectorId: ConnectorId, build: Parameters<typeof registry.send>[1]) =>
      registry.send(connectorId, build, "20 seconds").pipe(Effect.ignoreCause, Effect.forkIn(scope), Effect.asVoid)

    type LineRow = { id: string; name: string; body: string } & ContentRow
    /** Rows of messages as prompt lines: a content message is its summary. */
    const lines = (rows: Effect.Effect<ReadonlyArray<LineRow>, unknown>) =>
      Effect.gen(function* () {
        const found = yield* rows
        const texts = yield* textOf(sql, found)
        return found.map((r): Line => ({ name: r.name, text: texts.get(r.id)! }))
      }).pipe(Effect.orDie)

    const promptFor = Effect.fnUntraced(function* (run: Run) {
      const bot = yield* requireBot()
      const [conv] = yield* sql<{ kind: string; roomName: string | null }>`
        SELECT c.kind, r.name AS room_name FROM conversations c LEFT JOIN rooms r ON r.conversation_id = c.id
        WHERE c.id = ${run.conversationId}`
      const [triggerRow] = yield* sql<{ id: string; seq: number; body: string; name: string } & ContentRow>`
        SELECT m.id, m.seq, CASE WHEN m.kind = 'bot-html' THEN COALESCE(m.ref, '') ELSE m.body END AS body, COALESCE(a.display_name, oc.name, 'Someone') AS name,
               m.content, m.poll_closed_at, m.deleted_at
        FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
        WHERE m.id = ${run.triggerMessageId}`
      // Content messages reach the Bot as their one-line summary, then the caption.
      const trigger = triggerRow && { ...triggerRow, body: (yield* textOf(sql, [triggerRow])).get(triggerRow.id)! }
      const botChat = conv?.kind === "bot-chat"
      // A guest sends T3 nothing beyond the trigger and its quote: not the thread root, not the room's name.
      const [root] = run.guest
        ? [trigger]
        : yield* sql<{ body: string }>`
            SELECT CASE WHEN kind = 'bot-html' THEN COALESCE(ref, '') ELSE body END AS body FROM messages WHERE id = ${run.threadRootId ?? run.triggerMessageId}`
      const snippet = (root?.body ?? "").replace(/\s+/g, " ").trim().slice(0, 60)
      let context: ReadonlyArray<Line> = []
      if (run.guest && trigger) {
        // A guest sees the message that mentions it and the one that message quotes (Telegram's reference_messages).
        context = yield* lines(sql<LineRow>`
          SELECT q.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, q.body, q.content, q.poll_closed_at, q.deleted_at
          FROM messages m JOIN messages q ON q.id = m.reply_to_id LEFT JOIN accounts a ON a.id = q.author_id LEFT JOIN outside_contacts oc ON oc.id = q.author_id
          WHERE m.id = ${run.triggerMessageId} AND q.deleted_at IS NULL AND q.kind IN ('text', 'bot-reply') AND (q.body <> '' OR q.content IS NOT NULL)`)
      } else if (!botChat && trigger) {
        const inThread = run.threadRootId !== run.triggerMessageId
        // What the Bot missed: since the message that triggered its previous turn here (in this thread, for a thread).
        const [prev] = yield* sql<{ seq: number }>`
          SELECT COALESCE(max(m.seq), 0) AS seq FROM bot_turns t JOIN messages m ON m.id = t.trigger_message_id
          WHERE t.bot_id = ${botId} AND t.conversation_id = ${run.conversationId} AND t.id < ${run.turnId}
            AND t.reply_message_id IS NOT NULL
            AND (${!inThread} OR t.thread_root_id = ${run.threadRootId})`
        const rows = yield* lines(sql<LineRow>`
          SELECT m.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
          FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
          WHERE m.conversation_id = ${run.conversationId} AND m.seq > ${prev?.seq ?? 0} AND m.seq < ${trigger.seq}
            AND (CASE WHEN ${inThread} THEN m.id = ${run.threadRootId} OR m.thread_root_id = ${run.threadRootId}
                      ELSE m.thread_root_id IS NULL OR m.also_sent_to_room END)
            AND m.deleted_at IS NULL
            AND m.kind IN ('text', 'bot-reply') AND m.author_id <> ${botId} AND (m.body <> '' OR m.content IS NOT NULL)
          ORDER BY m.seq DESC LIMIT ${CONTEXT_LIMIT}`)
        context = [...rows].reverse()
      }
      // One T3 thread per Nawah thread; a "single" bot-chat keeps its one T3 thread on the conversation.
      // A T3 thread lives on one computer: a Nawah thread that continues on another starts a new one.
      const [thread] =
        run.threadRootId === null
          ? yield* sql<{ t3ThreadId: string; named: boolean; connectorId: string }>`
              SELECT c.bot_t3_thread_id AS t3_thread_id, true AS named,
                     COALESCE((SELECT t.connector_id FROM bot_turns t WHERE t.t3_thread_id = c.bot_t3_thread_id
                               ORDER BY t.id DESC LIMIT 1), ${run.connectorId}) AS connector_id
              FROM conversations c WHERE c.id = ${run.conversationId} AND c.bot_t3_thread_id IS NOT NULL`
          : yield* sql<{ t3ThreadId: string; named: boolean; connectorId: string }>`
              SELECT t3_thread_id, bool_or(state = 'completed') OVER () AS named, connector_id FROM bot_turns
              WHERE bot_id = ${botId} AND conversation_id = ${run.conversationId}
                AND thread_root_id = ${run.threadRootId} AND t3_thread_id IS NOT NULL
              ORDER BY id DESC LIMIT 1`
      const moved = thread !== undefined && thread.connectorId !== run.connectorId
      const reuse = thread !== undefined && !moved ? thread : null
      if (moved && trigger && !run.guest) {
        // The new T3 thread has not seen this conversation: it gets the last messages of this thread (or flow).
        const inThread = run.threadRootId !== null
        const rows = yield* lines(sql<LineRow>`
          SELECT m.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
          FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
          WHERE m.conversation_id = ${run.conversationId} AND m.seq < ${trigger.seq}
            AND (CASE WHEN ${inThread} THEN m.id = ${run.threadRootId} OR m.thread_root_id = ${run.threadRootId}
                      ELSE m.thread_root_id IS NULL OR m.also_sent_to_room END)
            AND m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply') AND (m.body <> '' OR m.content IS NOT NULL)
          ORDER BY m.seq DESC LIMIT ${CONTEXT_LIMIT}`)
        context = [...rows].reverse()
      }
      // The flow's shared pins ride along as standing context. A turn started in the main flow runs in a new thread
      // of its trigger, but the conversation it answers is the main flow. A guest sees nothing beyond its trigger.
      const pinFlow = run.threadRootId === run.triggerMessageId ? null : run.threadRootId
      const pins = run.guest
        ? []
        : yield* lines(sql<LineRow>`
            SELECT m.id, COALESCE(a.display_name, oc.name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
            FROM message_pins mp JOIN messages m ON m.id = mp.message_id LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
            WHERE mp.conversation_id = ${run.conversationId} AND mp.member_id IS NULL
              AND mp.thread_root_id IS NOT DISTINCT FROM ${pinFlow}::text
              AND m.deleted_at IS NULL AND m.kind IN ('text', 'bot-reply')
            ORDER BY mp.pinned_at DESC, m.id DESC LIMIT ${PIN_LIMIT}`)
      const where = conv?.roomName && !run.guest ? `#${conv.roomName} · ` : ""
      // Bots it may hand work to here; a guest and a bot-chat have none.
      const roster =
        run.guest || botChat
          ? []
          : yield* rosterFor(botId, run.conversationId).pipe(Effect.provideService(SqlClient.SqlClient, sql))
      return {
        bot,
        handle: bot.handle,
        t3ThreadId: (reuse?.t3ThreadId ?? null) as T3ThreadId | null,
        title: `Nawah · ${where}${snippet}`,
        // T3 names the thread from the first message that gets through; until a turn completed it may not have.
        titleSeed: reuse?.named ? null : snippet,
        text: buildPrompt({
          botChat,
          carryContext: moved,
          context,
          pins,
          roster,
          trigger: { name: trigger?.name ?? "Someone", text: trigger?.body ?? "" },
        }),
      }
    })

    /** The mode a turn runs in: the Bot's, or a level's cap when that is stricter. The owner's turns have no cap. */
    const modeFor = (bot: { runtimeMode: RuntimeMode; levelCaps: LevelCaps }, level: TurnLevel): RuntimeMode => {
      const cap = level === "owner" ? null : bot.levelCaps[level].runtimeMode
      return cap === null ? bot.runtimeMode : stricterMode(bot.runtimeMode, cap)
    }

    /** The turn's T3 thread; a main-flow turn's is also the bot-chat's, for the next turns there. */
    const saveThread = (run: Run, t3ThreadId: T3ThreadId) =>
      Effect.gen(function* () {
        yield* sql`UPDATE bot_turns SET t3_thread_id = ${t3ThreadId} WHERE id = ${run.turnId}`
        if (run.threadRootId === null)
          yield* sql`UPDATE conversations SET bot_t3_thread_id = ${t3ThreadId} WHERE id = ${run.conversationId}`
      })

    const runEffect = (run: Run, eff: MachineEffect): Effect.Effect<void, unknown> => {
      switch (eff._tag) {
        case "CreateReply":
          return Effect.gen(function* () {
            if (run.replyId !== null) return yield* messages.setBody(run.replyId, "", true)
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
            })
            run.replyId = reply.id
            yield* sql`UPDATE bot_turns SET reply_message_id = ${reply.id} WHERE id = ${run.turnId}`
          })

        case "SendStart":
          return Effect.gen(function* () {
            const p = yield* promptFor(run)
            // On the asker's computer, what they chose; their setup may have changed since the turn was queued.
            const runner = run.runnerPersonId === null ? null : yield* runners.mine(run.runnerPersonId, botId)
            const refusal =
              run.runnerPersonId !== null && (runner === null || runner.connectorId !== run.connectorId)
                ? "Your computer setup for this Bot changed. Ask again"
                : null
            const recipe: Recipe | null =
              p.bot.soul === "" && p.bot.instructions === ""
                ? null
                : { version: p.bot.recipeVersion, soul: p.bot.soul, instructions: p.bot.instructions }
            const projectId = runner ? runner.t3ProjectId : p.bot.t3ProjectId
            const runtimeMode = outsideTurnMode(
              yield* gates.of(botId),
              run.askerId,
              runner ? runner.runtimeMode : modeFor(p.bot, run.level),
            )
            // The connector answers once; the answer (or its absence) comes back as an event.
            yield* Effect.gen(function* () {
              if (refusal !== null) {
                yield* lock.withPermits(1)(
                  Effect.suspend(() =>
                    current === run ? step(run, { _tag: "StartFailed", error: refusal }) : Effect.void,
                  ),
                )
                return
              }
              const outcome = yield* registry
                .send(
                  run.connectorId,
                  (commandId) => ({
                    _tag: "StartTurn",
                    commandId,
                    turnId: run.turnId,
                    projectId,
                    // Its own folder on the person's computer is named by the Bot's handle.
                    ...(projectId === null ? { botHandle: p.handle } : {}),
                    ...(recipe ? { recipe } : {}),
                    t3ThreadId: p.t3ThreadId,
                    title: p.title,
                    ...(p.titleSeed ? { titleSeed: p.titleSeed } : {}),
                    text: p.text,
                    // A person's own computer: their mode, and no level cap (it is their machine).
                    runtimeMode,
                    model: runner ? runner.model : p.bot.model,
                    ...(runner && runner.model === null && p.bot.model ? { preferModel: p.bot.model } : {}),
                  }),
                  "60 seconds",
                )
                .pipe(
                  Effect.map((r) => ({
                    thread: r.t3ThreadId ?? null,
                    event: (r.ok && r.t3ThreadId
                      ? { _tag: "Started", t3ThreadId: r.t3ThreadId }
                      : { _tag: "StartFailed", error: r.error ?? "T3 didn't start the turn" }) as Event,
                  })),
                  Effect.catchTags({
                    CommandTimeout: () =>
                      Effect.succeed({
                        thread: null,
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
                  if (current === run) return yield* step(run, outcome.event)
                  // The turn was stopped while T3 was still starting it: stop what started.
                  if (outcome.event._tag === "Started") {
                    const t3ThreadId = outcome.event.t3ThreadId
                    yield* sendQuietly(run.connectorId, (commandId) => ({
                      _tag: "Stop",
                      commandId,
                      turnId: run.turnId,
                      t3ThreadId,
                    }))
                  }
                }),
              )
            }).pipe(Effect.ignoreCause, Effect.forkIn(scope))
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
            // On a person's own computer the steps (commands, files) are theirs alone: not stored in the room.
            if (run.runnerPersonId === null) {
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
            }
            yield* events.publish(
              run.runnerPersonId ? [run.runnerPersonId] : yield* conversations.participantPersons(run.conversationId),
              {
                _tag: "BotStep",
                botId,
                turnId: run.turnId,
                replyMessageId: run.replyId,
                step: eff.step,
              },
            )
          })

        case "PostHtml":
          return Effect.gen(function* () {
            if (run.replyId === null) return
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
            const bot = yield* requireBot()
            const approval = yield* approvals.create({
              botId,
              turnId: run.turnId,
              conversationId: run.conversationId,
              t3RequestId: eff.requestId,
              tool: eff.tool,
              summary: eff.summary,
              detail: eff.detail,
              ...(eff.questions ? { questions: eff.questions } : {}),
            })
            // Everyone in the conversation sees that the Bot is waiting; only the owner gets the details.
            yield* messages.send({
              conversationId: run.conversationId,
              authorId: botId,
              // The web and mobile read these exact words while the card is open.
              body: eff.questions ? "Asks a question" : "Needs approval",
              clientId: null,
              threadRootId: run.threadRootId,
              alsoSentToRoom: false,
              kind: "approval",
              botTurnId: run.turnId,
              guest: run.guest,
              ref: approval.id,
              deciderId: asMember(run.runnerPersonId ?? bot.ownerId),
            })
            const answerer = run.runnerPersonId ?? bot.ownerId
            const [item] = yield* inbox.create([
              {
                personId: answerer,
                kind: "approval",
                actorId: asMember(botId),
                conversationId: run.conversationId,
                approvalId: approval.id,
                preview: `${bot.displayName} needs approval: ${eff.summary}`.slice(0, 140),
              },
            ])
            yield* events.publish([answerer], { _tag: "ApprovalUpserted", approval })
            if (item) yield* events.publish([answerer], { _tag: "InboxCreated", item })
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
          return Effect.suspend(() => {
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null) return Effect.void
            return sendQuietly(run.connectorId, (commandId) => ({
              _tag: "Stop",
              commandId,
              turnId: run.turnId,
              t3ThreadId,
            }))
          })

        case "Finalize":
          return Effect.suspend(() => {
            if (run.replyId === null) return Effect.void
            const body =
              eff.outcome === "completed" ? eff.text || run.text : [run.text, eff.reason].filter((x) => x).join("\n\n")
            const replyId = run.replyId
            return messages.setBody(replyId, body, false).pipe(
              // A finished reply goes out through a Connection when its Thread is an outside person's (§6),
              // and hands work to the Bots it mentions (§4).
              Effect.andThen(
                eff.outcome === "completed"
                  ? outbox.afterBotReply(botId, replyId).pipe(Effect.ignoreCause)
                  : Effect.void,
              ),
              Effect.andThen(
                eff.outcome === "completed" && !run.guest
                  ? teams
                      .handoff({
                        conversationId: run.conversationId,
                        messageId: replyId,
                        threadRootId: run.threadRootId,
                        authorBotId: botId,
                        turnId: run.turnId,
                        level: run.level,
                        askerId: run.askerId,
                        teamRunId: run.teamRunId,
                      })
                      .pipe(Effect.flatMap(wake))
                  : Effect.void,
              ),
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
              connectorId: run.connectorId,
              runnerPersonId: run.runnerPersonId,
              teamRunId: run.teamRunId,
              askedBy: run.askedBy,
            })
            run.t3ThreadId = null
            run.text = ""
            run.seen.clear()
            current = null
            yield* sql`UPDATE bot_turns SET t3_thread_id = NULL WHERE id = ${run.turnId}`
          })

        case "EndTurn":
          return Effect.gen(function* () {
            const t = yield* now
            yield* sql`UPDATE bot_turns SET ended_at = ${t} WHERE id = ${run.turnId}`
            if (current === run) current = null
            if (run.teamRunId !== null) yield* teams.turnEnded(run.teamRunId)
          })
      }
    }

    /** One transition: persist the state, run its effects. A turn that breaks is failed, never left hanging. */
    const apply = (run: Run, raw: Event): Effect.Effect<void> =>
      Effect.gen(function* () {
        // What a person's own computer reports (paths, commands) never reaches the room: only a generic reason.
        const event: Event =
          run.runnerPersonId === null
            ? raw
            : raw._tag === "Failed"
              ? { ...raw, reason: "something went wrong." }
              : raw._tag === "StartFailed" && !OWN_START_ERRORS.has(raw.error)
                ? { ...raw, error: "T3 didn't start the turn" }
                : raw
        const next = transition(run.machine, event)
        const changed = next.machine.state !== run.machine.state
        run.machine = next.machine
        if (changed) yield* sql`UPDATE bot_turns SET state = ${next.machine.state} WHERE id = ${run.turnId}`
        for (const eff of next.effects) yield* runEffect(run, eff)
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
                if (current === run) current = null
              }).pipe(Effect.ignoreCause),
            ),
          ),
        ),
      )

    /** The first waiting turn whose computer is up, or -1. A turn for a computer that is off waits; the others go on. */
    const nextRunnable = Effect.gen(function* () {
      for (let i = 0; i < queue.length; i++) if (yield* registry.isOnline(queue[i]!.connectorId)) return i
      return -1
    })

    /** Starts queued turns while the Bot is free and a waiting turn's computer is up. */
    const pump: Effect.Effect<void> = Effect.gen(function* () {
      while (current === null && queue.length > 0) {
        const at = yield* nextRunnable
        if (at < 0) break
        const next = queue.splice(at, 1)[0]!
        if (next.replyId === null) {
          // A message deleted while its turn waited is not run, and the Bot doesn't answer it.
          const [trigger] = yield* sql<{ deletedAt: number | null }>`
            SELECT deleted_at FROM messages WHERE id = ${next.triggerMessageId}`.pipe(Effect.orDie)
          const [root] = yield* sql<{ deletedAt: number | null }>`
            SELECT deleted_at FROM messages WHERE id = ${next.threadRootId ?? next.triggerMessageId}`.pipe(Effect.orDie)
          if (!trigger || trigger.deletedAt !== null || !root || root.deletedAt !== null) {
            const t = yield* now
            yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${next.turnId}`.pipe(
              Effect.orDie,
            )
            if (next.teamRunId !== null) yield* teams.turnEnded(next.teamRunId)
            continue
          }
        }
        const run: Run = { ...next, t3ThreadId: null, machine: initial, text: "", seen: new Set() }
        current = run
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

    // ---- start: pick up where the last activation left off -------------------
    const bot0 = yield* bots.load(botId)
    online = bot0 ? yield* registry.isOnline(bot0.connectorId) : false
    const t0 = yield* now
    // In-flight turns lost their follower with the previous activation.
    const lost = yield* sql<{ id: string; replyMessageId: string | null }>`
      UPDATE bot_turns SET state = 'interrupted', ended_at = ${t0}
      WHERE bot_id = ${botId} AND state IN ('starting', 'running', 'awaiting-approval')
      RETURNING id, reply_message_id`
    for (const turn of lost) {
      for (const a of yield* approvals.expireForTurn(turn.id as TurnId)) yield* closeApproval(a, "Expired")
      if (turn.replyMessageId)
        yield* messages.setBody(turn.replyMessageId as MessageId, "Interrupted: the server restarted.", false)
    }
    // A queue past the cap (older versions, or rows added behind our back) is failed, not run.
    yield* sql`
      UPDATE bot_turns SET state = 'failed', ended_at = ${t0}
      WHERE bot_id = ${botId} AND state = 'queued' AND id NOT IN (
        SELECT id FROM bot_turns WHERE bot_id = ${botId} AND state = 'queued' ORDER BY id LIMIT ${MAX_QUEUE})`
    for (const q of yield* sql<{
      id: string
      conversationId: string
      triggerMessageId: string
      threadRootId: string | null
      guest: boolean
      replyMessageId: string | null
      level: TurnLevel
      askerId: string | null
      connectorId: string
      runnerPersonId: string | null
      teamRunId: string | null
      askedBy: string | null
    }>`SELECT t.id, t.conversation_id, t.trigger_message_id, t.reply_message_id, t.guest, t.level, t.asker_id,
              t.connector_id, t.runner_person_id, t.team_run_id,
              CASE WHEN t.team_run_id IS NOT NULL AND m.author_id LIKE 'b\\_%' THEN m.author_id END AS asked_by,
              CASE WHEN t.in_flow THEN NULL ELSE COALESCE(t.thread_root_id, m.thread_root_id, m.id) END AS thread_root_id
       FROM bot_turns t JOIN messages m ON m.id = t.trigger_message_id
       WHERE t.bot_id = ${botId} AND t.state = 'queued' ORDER BY t.id`)
      queue.push({
        turnId: q.id as TurnId,
        conversationId: q.conversationId as ConversationId,
        triggerMessageId: q.triggerMessageId as MessageId,
        threadRootId: q.threadRootId as MessageId | null,
        guest: q.guest,
        replyId: q.replyMessageId as MessageId | null,
        level: q.level,
        askerId: (q.askerId ?? bot0?.ownerId) as PersonId,
        connectorId: q.connectorId as ConnectorId,
        runnerPersonId: q.runnerPersonId as PersonId | null,
        teamRunId: q.teamRunId as TeamRunId | null,
        askedBy: q.askedBy as BotId | null,
      })
    yield* pump

    // ---- handlers ------------------------------------------------------------
    const locked = <A, E>(self: Effect.Effect<A, E>) => lock.withPermits(1)(self)
    return Bot.of({
      Trigger: ({ payload }) => {
        const team = payload.team
        /** A team step that didn't get a turn gives its reserved step back, so the run can end. */
        let attached = false
        return locked(
          Effect.gen(function* () {
            const bot = yield* bots.load(botId)
            if (!bot) return
            const [trigger] = yield* sql<{
              threadRootId: string | null
              botChat: boolean
              guest: boolean
              authorId: string
            }>`
              SELECT m.thread_root_id, c.kind = 'bot-chat' AS bot_chat, m.author_id,
                     NOT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = m.conversation_id AND p.member_id = ${botId}) AS guest
              FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ${payload.messageId}`
            if (!trigger) return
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
            const place = trigger.botChat ? "chat" : trigger.guest ? "guest" : "member"
            const asked = yield* access.levelOf(botId, askerId, place)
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
            const own: TurnLevel =
              asked === "none" ? "user" : asked === "trusted" ? "trusted" : asked === "user" ? "user" : "owner"
            // Every step runs at the starter's level, never above the one the run started at (a Bot's owner is
            // still its owner): a guest can't reach the owner's rights through another Bot (SPEC bot-platform §4).
            const level: TurnLevel = team && own !== "owner" ? minLevel(team.level, own) : own
            if (level !== "owner") {
              if (bot.paused) return yield* notice(`@${bot.handle} is paused`)
              const t0 = yield* now
              const recent = yield* sql<{ startedAt: number }>`
                SELECT started_at FROM bot_turns
                WHERE bot_id = ${botId} AND asker_id = ${askerId} AND started_at > ${t0 - 3_600_000}
                ORDER BY started_at LIMIT 10000`
              const limit = bot.levelCaps[level].turnsPerHour
              if (recent.length >= limit) {
                const oldest = recent[Math.max(0, recent.length - limit)]?.startedAt ?? t0
                const minutes = Math.max(1, Math.ceil((oldest + 3_600_000 - t0) / 60_000))
                return yield* notice(`@${bot.handle} is busy for you. Try again in ${minutes} min`)
              }
            }

            // Whose computer: the owner's, or the asker's own when the Bot runs there (SPEC permissions §D).
            const choice = yield* runners
              .pick(botId, askerId)
              .pipe(
                Effect.catchTag("RunnerRequired", () =>
                  notice(`Set up @${bot.handle} on your computer to use it`, "runner-setup").pipe(Effect.as(null)),
                ),
              )
            if (choice === null) return

            if (queue.length >= MAX_QUEUE) return yield* notice(`${bot.displayName} is busy; try again later`)
            const turnId = newId("t") as TurnId
            const t = yield* now
            yield* sql`
              INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, thread_root_id, in_flow, guest, state,
                                     level, asker_id, connector_id, runner_person_id, started_at, team_run_id)
              VALUES (${turnId}, ${botId}, ${payload.conversationId}, ${payload.messageId}, ${threadRootId}, ${inFlow},
                      ${trigger.guest}, 'queued', ${level}, ${askerId}, ${choice.connectorId}, ${choice.runnerPersonId}, ${t},
                      ${team?.runId ?? null})`
            if (team) {
              attached = true
              // The run was stopped (or ended) while this Bot was being woken: the turn never runs.
              if (!(yield* teams.attach(team.runId, team.step, turnId))) {
                yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${turnId}`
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
              connectorId: choice.connectorId,
              runnerPersonId: choice.runnerPersonId,
              teamRunId: team?.runId ?? null,
              askedBy: team?.askedBy ?? null,
            })
            yield* pump
          }),
        ).pipe(
          Effect.ensuring(
            Effect.suspend(() => (team && !attached ? teams.attach(team.runId, team.step, null) : Effect.void)),
          ),
          Effect.orDie,
          Effect.asVoid,
        )
      },

      NewConversation: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* requireBot()
            // Each person's Bot Chat is theirs: they start it over, not the owner.
            const [conv] = yield* sql<{ mine: boolean }>`
              SELECT EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id = ${payload.actor}) AS mine
              FROM conversations c WHERE c.id = ${payload.conversationId} AND c.kind = 'bot-chat' AND c.bot_id = ${botId}`
            if (!conv) return yield* new NotFound({ what: "conversation", id: payload.conversationId })
            if (!conv.mine) return yield* new Forbidden({ message: "This isn't your chat" })
            if (bot.chatMode !== "single")
              return yield* new Invalid({
                message: `${bot.displayName} answers in threads; there is no one conversation to reset`,
              })
            // A waiting turn would land in the old T3 thread, or save its thread over the reset.
            const here = (q: Queued | null) => q?.conversationId === payload.conversationId
            if (here(current) || queue.some(here))
              return yield* new Invalid({ message: `${bot.displayName} is still working here; stop it first` })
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

      ConnectorUp: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* bots.load(botId)
            if (!bot) return
            if (payload.connectorId === undefined || payload.connectorId === bot.connectorId) online = true
            yield* pump
            // The people who run the Bot on that computer see it come back.
            if (payload.connectorId !== undefined && payload.connectorId !== bot.connectorId)
              for (const person of yield* runners.peopleOn(botId, payload.connectorId))
                if (!runnerKeys.has(person))
                  yield* events.publish([person], {
                    _tag: "RunnerStatusChanged",
                    status: { botId, state: "idle", detail: null },
                  })
          }),
        ).pipe(Effect.orDie),

      ConnectorDown: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* bots.load(botId)
            if (!bot) return
            const ownerComputer = payload.connectorId === undefined || payload.connectorId === bot.connectorId
            if (ownerComputer) online = false
            if (current && (payload.connectorId === undefined || current.connectorId === payload.connectorId))
              yield* step(current, { _tag: "ConnectorLost" })
            else yield* refreshStatus
            if (!ownerComputer)
              for (const person of yield* runners.peopleOn(botId, payload.connectorId!))
                yield* events.publish([person], {
                  _tag: "RunnerStatusChanged",
                  status: { botId, state: "off", detail: "off, messages wait" },
                })
          }),
        ).pipe(Effect.orDie),

      TurnEvent: ({ payload: { event } }) =>
        locked(
          Effect.gen(function* () {
            // T3 names a thread up to ~45 s after the run: the title may come once the turn is over.
            if (event._tag === "ThreadTitled") {
              const [turn] = yield* sql<{ threadRootId: string | null }>`
                SELECT thread_root_id FROM bot_turns WHERE id = ${event.turnId} AND bot_id = ${botId} AND NOT in_flow`
              if (turn?.threadRootId) yield* messages.setThreadTitleFromT3(turn.threadRootId as MessageId, event.title)
              return
            }
            const run = current
            if (!run || run.turnId !== event.turnId) return
            switch (event._tag) {
              case "ApprovalRequested": {
                if (run.seen.has(event.requestId)) return
                run.seen.add(event.requestId)
                const allowed = yield* approvals.isAllowed(botId, event.tool, event.summary, run.runnerPersonId)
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
                // The agent's to-do list on a person's own computer is theirs alone.
                const audience = run.runnerPersonId
                  ? [run.runnerPersonId]
                  : yield* conversations.participantPersons(run.conversationId)
                return yield* events.publish(audience, {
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
            const mayStop = (q: Queued) =>
              payload.actor === bot.ownerId || payload.actor === q.askerId || payload.actor === q.runnerPersonId
            if (current?.turnId === payload.turnId) {
              if (!mayStop(current)) return yield* new Forbidden({ message: "This isn't your turn" })
              return yield* step(current, { _tag: "StopRequested" })
            }
            const i = queue.findIndex((q) => q.turnId === payload.turnId)
            if (i < 0) {
              // Someone else's guess at a turn id learns nothing.
              if (payload.actor !== bot.ownerId) return yield* new Forbidden({ message: "This isn't your turn" })
              return yield* new NotFound({ what: "turn", id: payload.turnId })
            }
            if (!mayStop(queue[i]!)) return yield* new Forbidden({ message: "This isn't your turn" })
            const [stopped] = queue.splice(i, 1)
            const t = yield* now
            yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${payload.turnId}`
            if (stopped?.teamRunId) yield* teams.turnEnded(stopped.teamRunId)
            yield* refreshStatus
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),

      Decide: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const found = yield* approvals.find(payload.approvalId)
            if (!found || found.approval.botId !== botId)
              return yield* new NotFound({ what: "approval", id: payload.approvalId })
            // Whose computer the turn runs on answers: the owner for theirs, the asker for their own.
            if (found.answererId !== payload.actor)
              return yield* new Forbidden({ message: "Only the person this Bot is waiting for can answer" })
            const a = found.approval
            // A reply held before it leaves through a Connection: its turn is long over.
            if (a.tool === SEND_OUTSIDE_TOOL) return yield* outbox.decide(a, payload.decision, payload.actor)
            if (a.questions) return yield* new Invalid({ message: "This request needs answers, not a decision" })
            const run = current
            if (a.state !== "pending" || !run || run.turnId !== a.turnId)
              return yield* new Conflict({ message: "This request was already answered or has expired" })
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null)
              return yield* new Invalid({ message: "The Bot is still starting, try again in a moment" })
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
                  ConnectorOffline: () => Effect.fail(new Invalid({ message: "Your computer is offline" })),
                  CommandTimeout: () => Effect.fail(new Invalid({ message: "Your computer didn't answer" })),
                }),
              )
            if (!result.ok) return yield* new Invalid({ message: result.error ?? "T3 didn't take the answer" })
            const settled = yield* approvals.settle(
              a.id,
              payload.decision === "deny" ? "denied" : "allowed",
              payload.actor,
            )
            if (!settled) return yield* new Conflict({ message: "This request was already answered or has expired" })
            if (payload.decision === "always-allow")
              yield* approvals.addRule(botId, a.tool, patternFor(a.summary), payload.actor, run.runnerPersonId)
            yield* closeApproval(
              settled,
              payload.decision === "deny"
                ? "Denied"
                : payload.decision === "always-allow"
                  ? "Always allowed"
                  : "Allowed",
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
            if (found.answererId !== payload.actor)
              return yield* new Forbidden({ message: "Only the person this Bot is waiting for can answer" })
            const a = found.approval
            if (!a.questions) return yield* new Invalid({ message: "This request has no questions to answer" })
            const run = current
            if (a.state !== "pending" || !run || run.turnId !== a.turnId)
              return yield* new Conflict({ message: "This request was already answered or has expired" })
            const problem = checkAnswers(a.questions, payload.answers)
            if (problem !== null) return yield* new Invalid({ message: problem })
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null)
              return yield* new Invalid({ message: "The Bot is still starting, try again in a moment" })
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
                  ConnectorOffline: () => Effect.fail(new Invalid({ message: "Your computer is offline" })),
                  CommandTimeout: () => Effect.fail(new Invalid({ message: "Your computer didn't answer" })),
                }),
              )
            if (!result.ok) return yield* new Invalid({ message: result.error ?? "T3 didn't take the answers" })
            const settled = yield* approvals.settle(a.id, "allowed", payload.actor, payload.answers)
            if (!settled) return yield* new Conflict({ message: "This request was already answered or has expired" })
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
