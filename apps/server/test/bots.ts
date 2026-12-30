import {
  CAPABILITY_RESUME,
  DEFAULT_GATES,
  RUNTIME_MODES,
  type BotId,
  type BotSkill,
  type CommandResult,
  type ConnectorCommand,
  type ConnectorId,
  type Message,
  type Person,
  type PersonId,
  type SessionId,
  type T3ThreadId,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect, Queue } from "effect"
import { SqlClient } from "effect/sql"
import { CurrentPerson } from "../src/auth/CurrentPerson.ts"
import { Bot } from "../src/bots/Bot.ts"
import { gatesLine } from "../src/bots/prompt.ts"
import { BotService, type NewBot } from "../src/bots/BotService.ts"
import { ConnectorRegistry } from "../src/connectors/ConnectorRegistry.ts"
import { ConnectorService } from "../src/connectors/ConnectorService.ts"
import { goOffline, goOnline, syncBot } from "../src/connectors/online.ts"
import { MessageService } from "../src/messages/MessageService.ts"
import { botHandlers } from "../src/rpc/botHandlers.ts"
import { eventually, person } from "./support.ts"

type StartTurn = Extract<ConnectorCommand, { _tag: "StartTurn" }>

/** Polls (up to 5 s real time) until `ok` holds for what `read` returns, else fails the test. */
export const waitFor = <A, E, R>(read: Effect.Effect<A, E, R>, ok: (a: A) => boolean) =>
  eventually(read, ok).pipe(
    Effect.flatMap((a) =>
      ok(a) ? Effect.succeed(a) : Effect.die(`condition not reached, last value: ${JSON.stringify(a)}`),
    ),
  )

/** `waitFor` on something that is just read from memory. */
export const until = <A>(read: () => A, ok: (a: A) => boolean) => waitFor(Effect.sync(read), ok)

/**
 * A connector without a socket: it registers with the real registry and answers commands like the real
 * one does (every command gets exactly one result; a StartTurn reports the T3 thread).
 */
export const fakeConnector = (connectorId: ConnectorId, holds?: ReadonlyArray<string> | null) =>
  Effect.gen(function* () {
    const registry = yield* ConnectorRegistry
    yield* setCapabilities(connectorId, holds === undefined ? [] : [CAPABILITY_RESUME])
    const session = yield* goOnline(connectorId)
    const commands: Array<ConnectorCommand> = []
    const config = {
      answerStart: true,
      /** Off: a Stop is taken but never answered. */
      answerStop: true,
      /**
       * The requests T3 still holds when a turn is resumed; null: T3 doesn't have the turn. Left undefined: a connector
       * from before `ResumeTurn`, whose StartTurn doesn't say the message either.
       */
      holds,
      startError: null as string | null,
      model: "claude-opus-5-5",
      /** The provider its models are of, as T3 names it. */
      instance: { id: "claudeAgent", name: "Claude" },
      /** The skills on this computer; one without files can't be read. */
      skills: [] as Array<BotSkill & { readonly files?: Record<string, string>; readonly leftOut?: Array<string> }>,
    }
    let threads = 0

    const answer = (cmd: ConnectorCommand): CommandResult | null => {
      switch (cmd._tag) {
        case "ListProjects":
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            projects: [
              { id: "proj-1" as never, name: "Project One", path: "/tmp/p" },
              { id: "proj-2" as never, name: "Project Two", path: "/tmp/q" },
            ],
          }
        case "ListModels":
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            models: [
              {
                selection: { instanceId: config.instance.id, model: config.model },
                label: "Claude Opus 5.5",
                provider: config.instance.name,
                runtimeModes: ["approval-required", "auto", "full-access"],
              },
            ],
          }
        case "ListSkills":
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            skills: config.skills.map(({ name, description, place }) => ({ name, description, place })),
          }
        case "ReadSkill": {
          const { files, leftOut = [] } = config.skills.find((s) => s.name === cmd.name) ?? {}
          if (!files) return { commandId: cmd.commandId, ok: false, error: "The skill can't be read" }
          const list = Object.entries(files).map(([path, text]) => ({ path, text }))
          return { commandId: cmd.commandId, ok: true, error: null, skillFiles: { files: list, leftOut } }
        }
        case "StartTurn":
          if (!config.answerStart) return null
          if (config.startError) return { commandId: cmd.commandId, ok: false, error: config.startError }
          return {
            commandId: cmd.commandId,
            ok: true,
            error: null,
            t3ThreadId: (cmd.t3ThreadId ?? `t3-thread-${++threads}`) as T3ThreadId,
            ...(config.holds === undefined ? {} : { t3MessageId: `msg-${cmd.turnId}` }),
          }
        case "ResumeTurn":
          return config.holds == null
            ? { commandId: cmd.commandId, ok: false, error: "T3 doesn't have this turn any more." }
            : { commandId: cmd.commandId, ok: true, error: null, openRequests: config.holds as never }
        case "Stop":
          return config.answerStop ? { commandId: cmd.commandId, ok: true, error: null } : null
        default:
          return { commandId: cmd.commandId, ok: true, error: null }
      }
    }

    yield* Queue.take(session.queue).pipe(
      Effect.flatMap((cmd) => {
        commands.push(cmd)
        const result = answer(cmd)
        return result ? registry.complete(session, result) : Effect.void
      }),
      Effect.forever,
      Effect.ignore,
      Effect.forkScoped,
    )

    const starts = () => commands.filter((c): c is StartTurn => c._tag === "StartTurn")
    const fake = {
      connectorId,
      session,
      registry,
      commands,
      config,
      starts,
      emit: (botId: BotId, event: (turnId: TurnId) => TurnEvent, nth?: number) =>
        Effect.gen(function* () {
          const all = starts()
          const start = nth === undefined ? all.at(-1) : all[nth]
          if (!start) return yield* Effect.die("the connector has no StartTurn to answer yet")
          yield* (yield* Bot.client)(botId).TurnEvent({ event: event(start.turnId) })
        }),
      drop: goOffline(session),
    }
    return fake
  })

/** What the computer said it can do in its `hello`. */
export const setCapabilities = (connectorId: ConnectorId, capabilities: ReadonlyArray<string>) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql`UPDATE connectors SET capabilities = ${JSON.stringify(capabilities)}::jsonb WHERE id = ${connectorId}`,
  )

/** A person with a linked computer (a connector row, as `claim` makes it). */
export const makeConnector = (owner: Person) =>
  Effect.gen(function* () {
    const connectors = yield* ConnectorService
    const link = yield* connectors.createLink(owner.id)
    return yield* connectors.claim(link.code, "test-box")
  })

let handles = 0
/** An owner, a connector that is online, a Bot on project "proj-1" and its bot-chat. */
export const botWorld = (
  replyIn: "mention" | "mention-or-reply" = "mention",
  extra: Pick<NewBot, "runtimeMode" | "model" | "chatMode"> = { runtimeMode: "auto", model: null },
) =>
  Effect.gen(function* () {
    const owner = yield* person("ann")
    const { connectorId, token } = yield* makeConnector(owner)
    const fake = yield* fakeConnector(connectorId)
    const bots = yield* BotService
    const bot = yield* bots.create(owner.id, {
      connectorId,
      t3ProjectId: "proj-1" as never,
      handle: `pony${(handles++).toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      displayName: "Pony",
      replyIn,
      ...extra,
    })
    yield* syncBot(connectorId)
    const chat = yield* bots.openChat(owner.id, bot.id)
    return { owner, connectorId, token, fake, bot, chat }
  })

export const botStatus = (botId: BotId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ state: string; detail: string | null }>`SELECT state, detail FROM bot_status WHERE bot_id = ${botId}`.pipe(
      Effect.map((r) => r[0]!),
    ),
  )

export const turnStates = (botId: BotId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ state: string }>`SELECT state FROM bot_turns WHERE bot_id = ${botId} ORDER BY id`.pipe(
      Effect.map((r) => r.map((x) => x.state)),
    ),
  )

/** Main-flow messages of a conversation, oldest first. */
export const history = (viewer: Person, conversationId: Message["conversationId"]) =>
  Effect.flatMap(Effect.service(MessageService), (m) => m.list(viewer.id, conversationId, null, 100))

/** A thread: its root and replies, oldest first. */
export const thread = (viewer: Person, rootId: Message["id"]) =>
  Effect.flatMap(Effect.service(MessageService), (m) => m.thread(viewer.id, rootId, null, 100))

/** Every message of a conversation, thread replies included, oldest first (a Bot writes only in threads). */
export const everything = (viewer: Person, conversationId: Message["conversationId"]) =>
  Effect.gen(function* () {
    const messages = yield* MessageService
    const main = yield* messages.list(viewer.id, conversationId, null, 100)
    const all: Array<Message> = [...main]
    for (const m of main)
      if (m.replyCount > 0) all.push(...(yield* messages.thread(viewer.id, m.id, null, 100)).replies)
    return all.sort((x, y) => x.seq - y.seq)
  })

/** The Bot, connector and approval RPC handlers as one person calls them. */
export const as = (personId: PersonId) =>
  botHandlers.pipe(Effect.provideService(CurrentPerson, { personId, sessionId: "test" as SessionId }))

const GATES_SUFFIXES = RUNTIME_MODES.flatMap((mode) =>
  [true, false].map((gatesFollowMode) => gatesLine({ gates: DEFAULT_GATES, gatesFollowMode }, mode)),
).filter((line) => line !== "")
/**
 * A turn's prompt without the gates line at its end (bots/prompt.ts `withGates`), for a Bot on the default gates.
 * A prompt without that exact ending comes back whole, so an assertion on it still fails.
 */
export const promptBody = (text: string) => {
  const line = GATES_SUFFIXES.find((l) => text.endsWith(`\n\n${l}`))
  return line === undefined ? text : text.slice(0, -line.length - 2)
}
