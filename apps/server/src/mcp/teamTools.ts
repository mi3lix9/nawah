import type { MessageVisibility, PersonId } from "@nawah/contracts"
import { Effect, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { MessageService } from "../messages/MessageService.ts"
import { rosterOfTurn } from "../teams/roster.ts"
import { TeamRunService } from "../teams/TeamRunService.ts"
import type { BotThread } from "./mcp.ts"
import type { McpTool, ToolOutcome } from "./tools.ts"

const MAX_TASK = 4000

/** Team tools (SPEC bot-platform §4): who the Bot may ask here, and asking one. */
export const TEAM_TOOLS: ReadonlyArray<McpTool> = [
  {
    name: "bots_roster",
    description:
      "The Bots in this conversation you may hand work to, with their roles. Hand work only when it fits a Bot's role.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "bots_ask",
    description:
      "Hand a task to another Bot of your roster: posts a message mentioning it in this Thread, which wakes it. Its answer comes as its own reply. Use it only to hand work, never just to keep a chain going.",
    inputSchema: {
      type: "object",
      properties: {
        handle: { type: "string", description: "The Bot's handle, without @." },
        task: { type: "string", description: "What it should do, in a few sentences." },
      },
      required: ["handle", "task"],
      additionalProperties: false,
    },
  },
]

const AskArgs = Schema.Struct({
  handle: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  task: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_TASK)),
})

/** Runs a team tool as the Bot of `thread`. Every refusal is a tool error, never a defect. */
export const callTeamTool = (thread: BotThread, name: string, args: unknown) =>
  Effect.gen(function* () {
    const roster = yield* rosterOfTurn(thread.turnId)
    if (name === "bots_roster") return { ok: true, value: roster } satisfies ToolOutcome
    const decoded = Schema.decodeUnknownOption(AskArgs)(args ?? {})
    if (decoded._tag === "None")
      return { ok: false, error: "Invalid arguments: give handle and task" } satisfies ToolOutcome
    const handle = decoded.value.handle.replace(/^@/, "").toLowerCase()
    const target = roster.find((r) => r.handle.toLowerCase() === handle)
    if (!target)
      return {
        ok: false,
        error:
          roster.length === 0
            ? "There is no Bot you may ask in this conversation."
            : `You can't ask @${handle} here. You may ask: ${roster.map((r) => `@${r.handle}`).join(", ")}`,
      } satisfies ToolOutcome
    if (thread.threadRootId === null)
      return { ok: false, error: "You can ask other Bots only in a Thread." } satisfies ToolOutcome
    const sql = yield* SqlClient.SqlClient
    const [already] = yield* sql`
      SELECT 1 FROM team_requests WHERE asked_in = ${thread.turnId} AND bot_id = ${target.botId}`.pipe(Effect.orDie)
    if (already)
      return {
        ok: false,
        error: `You already asked @${target.handle} in this turn: you will be woken with its answer.`,
      } satisfies ToolOutcome
    const messages = yield* MessageService
    // Asked for in an internal note, the task is one too, and so is what the other Bot answers.
    const [trigger] = yield* sql<{ visibility: MessageVisibility }>`
      SELECT visibility FROM messages WHERE id = ${thread.triggerMessageId}`.pipe(Effect.orDie)
    const sent = yield* messages
      .send({
        conversationId: thread.conversationId,
        authorId: thread.botId,
        body: `@${target.handle} ${decoded.value.task}`,
        clientId: null,
        threadRootId: thread.threadRootId,
        alsoSentToRoom: false,
        visibility: trigger?.visibility ?? "all",
      })
      .pipe(Effect.mapError((e) => ("message" in e && typeof e.message === "string" ? e.message : e._tag)))
    const teams = yield* TeamRunService
    const wakes = yield* teams.handoff({
      conversationId: thread.conversationId,
      messageId: sent.id,
      threadRootId: thread.threadRootId,
      authorBotId: thread.botId,
      turnId: thread.turnId,
      level: thread.level,
      askerId: (thread.askerId ?? thread.ownerId) as PersonId,
      teamRunId: thread.teamRunId,
      origin: thread.origin,
      contactId: thread.contactId,
    })
    const client = yield* Bot.client
    yield* Effect.forEach(
      wakes,
      (w) =>
        client(w.botId)
          .Trigger({ conversationId: w.conversationId, messageId: w.messageId, team: w.team })
          .pipe(Effect.ignoreCause),
      { discard: true },
    )
    return {
      ok: true,
      value: {
        messageId: sent.id,
        asked: wakes.length > 0 ? `@${target.handle}` : null,
        note:
          wakes.length > 0
            ? thread.contactId === null
              ? `@${target.handle} will answer in this Thread.`
              : `You will be woken with @${target.handle}'s answer, or told that it can't. The person you answer sees only what you write.`
            : "Not handed on: this team run is at its limit or was stopped.",
      },
    } satisfies ToolOutcome
  }).pipe(Effect.catch((error: string) => Effect.succeed({ ok: false, error } satisfies ToolOutcome)))
