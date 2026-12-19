import {
  ApiError,
  Answers,
  Approval,
  ApprovalDecision,
  ApprovalId,
  Conflict,
  ConversationId,
  Invalid,
  MessageId,
  NotFound,
  PersonId,
  stricterMode,
  T3Decision,
  TurnEvent,
  TurnId,
  type BotId,
  type ConnectorId,
  type LevelCaps,
  type RuntimeMode,
  type T3ThreadId,
} from "@nawah/contracts"
import { Cause, Effect, Schema, Semaphore } from "effect"
import { Entity } from "effect/cluster"
import { Rpc } from "effect/rpc"
import { SqlClient } from "effect/sql"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { type ContentRow, textOf } from "../messages/content.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { asMember, newId, now } from "../util.ts"
import { ApprovalService } from "./ApprovalService.ts"
import { BotRequests } from "./BotRequests.ts"
import { BotService } from "./BotService.ts"
import { buildPrompt, CONTEXT_LIMIT, type Line } from "./prompt.ts"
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
  Rpc.make("ConnectorUp"),
  Rpc.make("ConnectorDown"),
  Rpc.make("TurnEvent", { payload: { event: TurnEvent } }),
])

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
}

type TurnLevel = "owner" | "trusted" | "user"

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
    const registry = yield* ConnectorRegistry
    const messages = yield* MessageService
    const conversations = yield* ConversationService
    const inbox = yield* InboxService
    const events = yield* LiveEvents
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
      const bot = yield* requireBot()
      const messageId = yield* approvals.messageOf(approval.id)
      if (messageId) yield* messages.setBody(messageId as MessageId, label, false)
      const t = yield* now
      yield* sql`UPDATE inbox_items SET read_at = ${t} WHERE approval_id = ${approval.id} AND read_at IS NULL`
      yield* events.publish([bot.ownerId], { _tag: "ApprovalUpserted", approval })
    })

    /** Set by `Retire`: the Bot row is about to go, but a late `Started` must still reach its computer. */
    let retiredOn: ConnectorId | null = null

    /** Sends a command nobody waits for (the turn already moved on); a failure only means the computer is gone. */
    const sendQuietly = (build: Parameters<typeof registry.send>[1]) =>
      Effect.gen(function* () {
        const connectorId = retiredOn ?? (yield* requireBot()).connectorId
        yield* registry.send(connectorId, build, "20 seconds")
      }).pipe(Effect.ignoreCause, Effect.forkIn(scope), Effect.asVoid)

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
        SELECT m.id, m.seq, CASE WHEN m.kind = 'bot-html' THEN COALESCE(m.ref, '') ELSE m.body END AS body, COALESCE(a.display_name, 'Someone') AS name,
               m.content, m.poll_closed_at, m.deleted_at
        FROM messages m LEFT JOIN accounts a ON a.id = m.author_id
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
          SELECT q.id, COALESCE(a.display_name, 'Someone') AS name, q.body, q.content, q.poll_closed_at, q.deleted_at
          FROM messages m JOIN messages q ON q.id = m.reply_to_id LEFT JOIN accounts a ON a.id = q.author_id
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
          SELECT m.id, COALESCE(a.display_name, 'Someone') AS name, m.body, m.content, m.poll_closed_at, m.deleted_at
          FROM messages m LEFT JOIN accounts a ON a.id = m.author_id
          WHERE m.conversation_id = ${run.conversationId} AND m.seq > ${prev?.seq ?? 0} AND m.seq < ${trigger.seq}
            AND (CASE WHEN ${inThread} THEN m.id = ${run.threadRootId} OR m.thread_root_id = ${run.threadRootId}
                      ELSE m.thread_root_id IS NULL OR m.also_sent_to_room END)
            AND m.deleted_at IS NULL
            AND m.kind IN ('text', 'bot-reply') AND m.author_id <> ${botId} AND (m.body <> '' OR m.content IS NOT NULL)
          ORDER BY m.seq DESC LIMIT ${CONTEXT_LIMIT}`)
        context = [...rows].reverse()
      }
      // One T3 thread per Nawah thread; a "single" bot-chat keeps its one T3 thread on the conversation.
      const [thread] =
        run.threadRootId === null
          ? yield* sql<{ t3ThreadId: string; named: boolean }>`
              SELECT bot_t3_thread_id AS t3_thread_id, true AS named FROM conversations
              WHERE id = ${run.conversationId} AND bot_t3_thread_id IS NOT NULL`
          : yield* sql<{ t3ThreadId: string; named: boolean }>`
              SELECT t3_thread_id, bool_or(state = 'completed') OVER () AS named FROM bot_turns
              WHERE bot_id = ${botId} AND conversation_id = ${run.conversationId}
                AND thread_root_id = ${run.threadRootId} AND t3_thread_id IS NOT NULL
              ORDER BY id DESC LIMIT 1`
      const where = conv?.roomName && !run.guest ? `#${conv.roomName} · ` : ""
      return {
        bot,
        t3ThreadId: (thread?.t3ThreadId ?? null) as T3ThreadId | null,
        title: `Nawah · ${where}${snippet}`,
        // T3 names the thread from the first message that gets through; until a turn completed it may not have.
        titleSeed: thread?.named ? null : snippet,
        text: buildPrompt({
          botChat,
          context,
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
            })
            run.replyId = reply.id
            yield* sql`UPDATE bot_turns SET reply_message_id = ${reply.id} WHERE id = ${run.turnId}`
          })

        case "SendStart":
          return Effect.gen(function* () {
            const p = yield* promptFor(run)
            // The connector answers once; the answer (or its absence) comes back as an event.
            yield* Effect.gen(function* () {
              const outcome = yield* registry
                .send(
                  p.bot.connectorId,
                  (commandId) => ({
                    _tag: "StartTurn",
                    commandId,
                    turnId: run.turnId,
                    projectId: p.bot.t3ProjectId,
                    t3ThreadId: p.t3ThreadId,
                    title: p.title,
                    ...(p.titleSeed ? { titleSeed: p.titleSeed } : {}),
                    text: p.text,
                    runtimeMode: modeFor(p.bot, run.level),
                    model: p.bot.model,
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
                    yield* sendQuietly((commandId) => ({ _tag: "Stop", commandId, turnId: run.turnId, t3ThreadId }))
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
            })
            const [item] = yield* inbox.create([
              {
                personId: bot.ownerId,
                kind: "approval",
                actorId: asMember(botId),
                conversationId: run.conversationId,
                approvalId: approval.id,
                preview: `${bot.displayName} needs approval: ${eff.summary}`.slice(0, 140),
              },
            ])
            yield* events.publish([bot.ownerId], { _tag: "ApprovalUpserted", approval })
            if (item) yield* events.publish([bot.ownerId], { _tag: "InboxCreated", item })
          })

        case "AutoRespond":
          return Effect.suspend(() => {
            const t3ThreadId = run.t3ThreadId
            if (t3ThreadId === null) return Effect.void
            return sendQuietly((commandId) => ({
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
            return sendQuietly((commandId) => ({ _tag: "Stop", commandId, turnId: run.turnId, t3ThreadId }))
          })

        case "Finalize":
          return Effect.suspend(() => {
            if (run.replyId === null) return Effect.void
            const body =
              eff.outcome === "completed" ? eff.text || run.text : [run.text, eff.reason].filter((x) => x).join("\n\n")
            return messages.setBody(run.replyId, body, false)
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

    /** Starts queued turns while the Bot is free and its computer is up. */
    const pump: Effect.Effect<void> = Effect.gen(function* () {
      while (current === null && online && queue.length > 0) {
        const next = queue.shift()!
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
    }>`SELECT t.id, t.conversation_id, t.trigger_message_id, t.reply_message_id, t.guest, t.level,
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
      })
    yield* pump

    // ---- handlers ------------------------------------------------------------
    const locked = <A, E>(self: Effect.Effect<A, E>) => lock.withPermits(1)(self)
    return Bot.of({
      Trigger: ({ payload }) =>
        locked(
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

            // Who may start a turn, at what level (SPEC permissions §C).
            const askerId = trigger.authorId
            const place = trigger.botChat ? "chat" : trigger.guest ? "guest" : "member"
            const asked = yield* access.levelOf(botId, askerId, place)
            if (asked === "blocked") return
            if (asked === "none" && !payload.granted) {
              if (place === "chat") return yield* notice(`You don't have access to ${bot.displayName}`)
              yield* requests.open(botId, askerId as PersonId, {
                conversationId: payload.conversationId,
                triggerMessageId: payload.messageId,
                threadRootId,
                guest: trigger.guest,
              })
              return
            }
            const level: TurnLevel =
              asked === "none" ? "user" : asked === "trusted" ? "trusted" : asked === "user" ? "user" : "owner"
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

            if (queue.length >= MAX_QUEUE) return yield* notice(`${bot.displayName} is busy; try again later`)
            const turnId = newId("t") as TurnId
            const t = yield* now
            yield* sql`
              INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, thread_root_id, in_flow, guest, state,
                                     level, asker_id, started_at)
              VALUES (${turnId}, ${botId}, ${payload.conversationId}, ${payload.messageId}, ${threadRootId}, ${inFlow},
                      ${trigger.guest}, 'queued', ${level}, ${askerId}, ${t})`
            queue.push({
              turnId,
              conversationId: payload.conversationId,
              triggerMessageId: payload.messageId,
              threadRootId,
              guest: trigger.guest,
              replyId: null,
              level,
            })
            yield* pump
          }),
        ).pipe(Effect.orDie, Effect.asVoid),

      NewConversation: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* bots.requireOwner(payload.actor, botId)
            if (bot.chatMode !== "single")
              return yield* new Invalid({
                message: `${bot.displayName} answers in threads; there is no one conversation to reset`,
              })
            const [conv] = yield* sql<{ id: string }>`
              SELECT id FROM conversations WHERE id = ${payload.conversationId} AND kind = 'bot-chat' AND bot_id = ${botId}`
            if (!conv) return yield* new NotFound({ what: "conversation", id: payload.conversationId })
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
            retiredOn = bot.connectorId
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
                bot.connectorId,
                (commandId) => ({ _tag: "Stop", commandId, turnId: run.turnId, t3ThreadId }),
                "20 seconds",
              )
              .pipe(Effect.ignoreCause, Effect.forkIn(scope))
          }),
        ).pipe(Effect.orDie),

      ConnectorUp: () =>
        locked(
          Effect.suspend(() => {
            online = true
            return pump
          }),
        ).pipe(Effect.orDie),

      ConnectorDown: () =>
        locked(
          Effect.gen(function* () {
            online = false
            if (current) yield* step(current, { _tag: "ConnectorLost" })
            else yield* refreshStatus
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
                const allowed = yield* approvals.isAllowed(botId, event.tool, event.summary)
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
            yield* bots.requireOwner(payload.actor, botId)
            if (current?.turnId === payload.turnId) return yield* step(current, { _tag: "StopRequested" })
            const i = queue.findIndex((q) => q.turnId === payload.turnId)
            if (i < 0) return yield* new NotFound({ what: "turn", id: payload.turnId })
            queue.splice(i, 1)
            const t = yield* now
            yield* sql`UPDATE bot_turns SET state = 'stopped', ended_at = ${t} WHERE id = ${payload.turnId}`
            yield* refreshStatus
          }),
        ).pipe(Effect.catchTag("SqlError", (e) => Effect.die(e))),

      Decide: ({ payload }) =>
        locked(
          Effect.gen(function* () {
            const bot = yield* bots.requireOwner(payload.actor, botId)
            const found = yield* approvals.find(payload.approvalId)
            if (!found || found.approval.botId !== botId)
              return yield* new NotFound({ what: "approval", id: payload.approvalId })
            const a = found.approval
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
                bot.connectorId,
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
              yield* approvals.addRule(botId, a.tool, patternFor(a.summary), payload.actor)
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
            const bot = yield* bots.requireOwner(payload.actor, botId)
            const found = yield* approvals.find(payload.approvalId)
            if (!found || found.approval.botId !== botId)
              return yield* new NotFound({ what: "approval", id: payload.approvalId })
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
                bot.connectorId,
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
