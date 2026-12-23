import type {
  GroupSummaries,
  MessageId,
  Person,
  PersonId,
  ReadingDraft,
  ReadingId,
  ReadingItemDraft,
  SessionId,
  SummaryEvent,
  TurnEvent,
  TurnId,
} from "@nawah/contracts"
import { Effect, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { CurrentPerson } from "../src/auth/CurrentPerson.ts"
import { Conversation } from "../src/conversations/Conversation.ts"
import { GroupService } from "../src/groups/GroupService.ts"
import { authenticate, handleMcp } from "../src/mcp/mcp.ts"
import { summaryHandlers } from "../src/rpc/summaryHandlers.ts"
import { readingRound } from "../src/summaries/ReadingScheduler.ts"
import { SummaryEvents } from "../src/summaries/SummaryEvents.ts"
import { SummarySettings } from "../src/summaries/SummarySettings.ts"
import { botWorld, setCapabilities, until, waitFor } from "./bots.ts"
import { flush, person, send } from "./support.ts"

/** A connector that can run summary turns. */
export const SUMMARY_READY = ["bot-recipes", "all-steps", "delete-thread"]

export const done =
  (text: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text })

/** The SummaryRpcs handlers as one person's socket has them. */
export const summariesAs = (who: Pick<Person, "id">) =>
  summaryHandlers.pipe(Effect.provideService(CurrentPerson, { personId: who.id, sessionId: "test" as SessionId }))

/** What a call failed with, "ok" when it didn't. */
export const outcome = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  self.pipe(
    Effect.as("ok"),
    Effect.catch((e) => Effect.succeed(e._tag)),
  )

/** Collects everything one person's summary stream delivers from now on. */
export const hear = (personId: PersonId) =>
  Effect.gen(function* () {
    const events = yield* SummaryEvents
    const seen: Array<SummaryEvent> = []
    yield* events.subscribe(personId).pipe(
      Stream.runForEach((e) => Effect.sync(() => void seen.push(e))),
      Effect.forkScoped,
    )
    yield* flush
    return seen
  })

/** The T3 thread of a turn, once its start was confirmed. */
export const t3Of = (turnId: string) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    waitFor(
      sql<{ t3: string | null; state: string }>`SELECT t3_thread_id AS t3, state FROM bot_turns WHERE id = ${turnId}`,
      (r) => r[0]?.t3 != null,
    ).pipe(Effect.map((r) => r[0]!.t3!)),
  )

let calls = 0
/** One MCP request from the agent in `t3`. */
export const mcp = (token: string, t3: string, method: string, params: Record<string, unknown> = {}) =>
  Effect.gen(function* () {
    const auth = yield* authenticate(token, t3, false)
    return (yield* handleMcp(auth!.thread, { jsonrpc: "2.0", id: ++calls, method, params })) as {
      result: { tools: Array<{ name: string }>; content: Array<{ text: string }>; isError?: boolean }
    }
  })
export const tool = (token: string, t3: string, name: string, args: unknown = {}) =>
  mcp(token, t3, "tools/call", { name, arguments: args }).pipe(
    Effect.map(({ result }) => ({ isError: result.isError === true, text: result.content[0]!.text })),
  )

/**
 * Ann owns the Bot, on a computer that is on, and the Group "Team" with Ben and Cat. The Bot reads it, after 10
 * messages (`settings` null: nothing is set). Cat never writes, so everything stays unread for them.
 */
export const summaryWorld = (settings: Partial<GroupSummaries> | null = {}) =>
  Effect.gen(function* () {
    const w = yield* botWorld()
    const sql = yield* SqlClient.SqlClient
    const groups = yield* GroupService
    const rules = yield* SummarySettings
    yield* setCapabilities(w.connectorId, SUMMARY_READY)
    yield* sql`UPDATE bots SET use_access = 'members' WHERE id = ${w.bot.id}`
    const ann = w.owner
    const [ben, cat] = [yield* person("ben"), yield* person("cat")]
    const { group, room } = yield* groups.create(ann.id, "Team", "general", [ben.id, cat.id])
    yield* groups.addBot(ann.id, group.id, w.bot.id)
    if (rules.on && settings !== null)
      yield* rules.set(ann.id, w.bot.id, group.id, { enabled: true, minMessages: 10, ...settings })
    const cid = room.conversationId
    const [annRpc, benRpc, catRpc] = [yield* summariesAs(ann), yield* summariesAs(ben), yield* summariesAs(cat)]

    let asks = 0
    /** Asks the reading Bot privately, as `rpc`'s person; each call is a question of its own. */
    const askAs = (rpc: typeof catRpc, text: string, conversationId = cid) =>
      rpc["privateMessages.ask"]({ conversationId, botId: w.bot.id, clientId: `ask-${++asks}`, text })

    const say = (who: Person, body: string, threadRootId: MessageId | null = null) =>
      send(who.id, cid, body, { threadRootId })
    /** `n` messages by Ann and Ben in turn. */
    const talk = (n: number) =>
      Effect.forEach(Array.from({ length: n }), (_, i) => say(i % 2 === 0 ? ann : ben, `message ${i}`))
    const edit = (who: Person, messageId: MessageId, body: string) =>
      Effect.flatMap(Conversation.client, (c) => c(cid).Edit({ actor: who.id, messageId, body }))
    const remove = (who: Person, messageId: MessageId) =>
      Effect.flatMap(Conversation.client, (c) => c(cid).Delete({ actor: who.id, messageId }))

    /** The next turn the computer is asked to start, with its T3 thread. */
    const nextStart = <E, R>(cause: Effect.Effect<unknown, E, R>) =>
      Effect.gen(function* () {
        const before = w.fake.starts().length
        yield* cause
        yield* until(
          () => w.fake.starts().length,
          (n) => n > before,
        )
        const start = w.fake.starts()[before]!
        return { ...start, t3: yield* t3Of(start.turnId) }
      })
    /** Nobody writes for 11 minutes; the scheduler looks and the Bot starts to read. */
    const read = Effect.gen(function* () {
      // The app's own scheduler may be the one that sees it first: either way it is one start.
      const start = yield* nextStart(Effect.andThen(TestClock.adjust("11 minutes"), readingRound))
      const [r] = yield* sql<{ id: ReadingId }>`
        SELECT summary_id AS id FROM bot_turns WHERE id = ${start.turnId} AND summary_kind = 'reading'`
      return { ...start, readingId: r!.id }
    })
    const finish = (text = "") =>
      Effect.gen(function* () {
        const start = w.fake.starts().at(-1)!
        yield* w.fake.emit(w.bot.id, done(text))
        yield* waitFor(
          sql<{ state: string }>`SELECT state FROM bot_turns WHERE id = ${start.turnId}`,
          (r) => r[0]?.state === "completed",
        )
      })
    /** The Bot's whole reply is this reading. */
    const publish = (draft: Partial<ReadingDraft> = {}) =>
      finish(JSON.stringify({ now: "All fine", items: [], closes: [], ...draft }))
    /** A whole reading that comes to `items`. */
    const reading = (items: ReadonlyArray<ReadingItemDraft>, now = "All fine") =>
      Effect.tap(read, () => publish({ now, items }))
    /** Everything stored in the conversation's `messages`, whatever its kind. */
    const stored = sql<{ kind: string; body: string }>`
      SELECT kind, body FROM messages WHERE conversation_id = ${cid} ORDER BY seq`
    return {
      ...w,
      sql,
      groups,
      ann,
      ben,
      cat,
      group,
      room,
      cid,
      annRpc,
      benRpc,
      catRpc,
      say,
      askAs,
      talk,
      edit,
      remove,
      nextStart,
      read,
      publish,
      finish,
      reading,
      stored,
    }
  })
export type SummaryWorld = Effect.Success<ReturnType<typeof summaryWorld>>

/** Waits until another connection waits for a lock this transaction holds. */
export const someoneWaits = Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
  waitFor(
    sql`SELECT 1 FROM pg_locks l WHERE NOT l.granted AND pg_backend_pid() = ANY (pg_blocking_pids(l.pid))`,
    (r) => r.length > 0,
  ),
)

export const item = (sources: ReadonlyArray<MessageId>, over: Partial<ReadingItemDraft> = {}): ReadingItemDraft => ({
  kind: "fyi",
  title: "A thing",
  text: "What happened",
  people: [],
  due: null,
  sources,
  ...over,
})
