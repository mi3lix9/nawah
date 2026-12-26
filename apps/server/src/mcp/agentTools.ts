import {
  AutomationId,
  AutomationTrigger,
  AVATAR_COLORS,
  AvatarColor,
  AvatarDefinition,
  BOT_AVATARS,
  type BotAvatar,
  MAX_NOTES_LENGTH,
  MAX_PROMPT_LENGTH,
  MAX_SCRATCH_LENGTH,
  ScheduleWindow,
  type AutomationDraft,
  type AutomationRunId,
  type ApprovalId,
  type GroupId,
  type NawahTool,
  type PersonId,
  type Gates,
  type RuntimeMode,
  type TurnId,
} from "@nawah/contracts"
import { Duration, Effect, Schedule, Schema } from "effect"
import { SqlClient } from "effect/sql"
import { AutomationService } from "../automations/AutomationService.ts"
import { BotService } from "../bots/BotService.ts"
import { gatesLine } from "../bots/prompt.ts"
import { ApprovalService } from "../bots/ApprovalService.ts"
import { Bot } from "../bots/Bot.ts"
import { ownerZone } from "./action.ts"
import type { BotThread } from "./mcp.ts"
import { describe, faceSchema, type McpTool, type ToolOutcome } from "./tools.ts"

// The Bot's own tools for proactivity (specs/bot-platform/SPEC.md §3 "MCP tools", §5): automations, wake_done,
// notes and approvals_request. They act on the Bot itself, not on a Nawah endpoint, so they live beside `tools.ts`.

type ShardingOf = Effect.Services<typeof Bot.client>

/** How long `approvals_request` waits for the owner before it answers "pending". */
export const APPROVAL_WAIT = Duration.minutes(10)
const APPROVAL_POLL = "1 second"

const Empty = Schema.Struct({})
const CreateArgs = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60)),
  prompt: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_PROMPT_LENGTH)),
  when: AutomationTrigger,
  /** "bot-chat": your owner's chat with you; "here": this turn's conversation. Left out: `defaultTarget`. */
  target: Schema.optional(Schema.Literals(["bot-chat", "here"])),
  timeZone: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))),
  activeHours: Schema.optional(Schema.NullOr(ScheduleWindow)),
  thread: Schema.optional(Schema.Literals(["continue", "fresh"])),
  skipIfNothingNew: Schema.optional(Schema.Boolean),
})
const CancelArgs = Schema.Struct({ id: AutomationId })
const WakeDoneArgs = Schema.Struct({
  notify: Schema.Boolean,
  summary: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
  scratch: Schema.optional(Schema.String.check(Schema.isMaxLength(MAX_SCRATCH_LENGTH))),
})
const NotesArgs = Schema.Struct({ notes: Schema.String.check(Schema.isMaxLength(MAX_NOTES_LENGTH)) })
const AvatarArgs = Schema.Struct({
  shape: Schema.optional(Schema.Literals(BOT_AVATARS.map((a) => a.definition.id))),
  drawing: Schema.optional(AvatarDefinition),
  color: Schema.optional(AvatarColor),
})
const ApprovalArgs = Schema.Struct({
  kind: Schema.Literals(["promise", "spend", "send-outside", "other"]),
  summary: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
})

interface AgentTool {
  readonly description: string
  readonly args: Schema.Top
  /** Only on a turn the owner asked for (or an automation, which runs at owner level). */
  readonly ownerOnly: boolean
  /** Only on a turn an automation woke. */
  readonly wakeOnly: boolean
  /** Only where the Bot keeps notes. */
  readonly notes?: true
  /** What it reads and changes, everyone who sees the Bot sees: the turn learns nothing of its owner's alone. */
  readonly open?: true
}

const AGENT_TOOLS = {
  automations_list: {
    description: "Your automations: the ones your owner made and the ones you made for yourself.",
    args: Empty,
    ownerOnly: true,
    wakeOnly: false,
  },
  automations_create: {
    description:
      'Make an automation for yourself: a follow-up ({"_tag":"once","at":<unix ms>}) or a repeat (weekly, interval, check-in; at least 15 min apart). It wakes you with `prompt`. target "bot-chat" posts in your owner\'s chat with you (the default, unless you belong to one Group: then its main room), "here" in this conversation. Needs your owner to have set your initiative to full.',
    args: CreateArgs,
    ownerOnly: true,
    wakeOnly: false,
  },
  automations_cancel: {
    description: "Cancel an automation you made (not one your owner made).",
    args: CancelArgs,
    ownerOnly: true,
    wakeOnly: false,
  },
  wake_done: {
    description:
      "End an automation run. notify false: nothing worth telling, nothing is posted (when the automation allows silence). summary: one line for your owner's activity list. scratch: replaces your notes for this automation, read on the next run.",
    args: WakeDoneArgs,
    ownerOnly: false,
    wakeOnly: true,
  },
  notes_read: {
    description:
      "Read your long-term notes for the place this turn is in, Markdown: one set for each Group, one for your Bot Chat. They never mix.",
    args: Empty,
    ownerOnly: true,
    wakeOnly: false,
    notes: true,
  },
  notes_write: {
    description: `Replace your long-term notes for this place (a Group, or your Bot Chat; Markdown, at most ${MAX_NOTES_LENGTH} characters). Read them first and keep what still matters.`,
    args: NotesArgs,
    ownerOnly: true,
    wakeOnly: false,
    notes: true,
  },
  avatar_set: {
    description: [
      "Change how you look in Nawah: your avatar, a small character with two eyes that everyone who sees you sees. Use it when your owner asks you to change your look.",
      "Give `shape` (a ready-made one) or `drawing` (your own), and `color` (#rrggbb, lowercase). Only `color`: the character you have, in another color.",
      'A drawing is {"version":1,"id":"slug","name":"Name","body":{"path":"M… Z"},"eyes":{"x":50,"y":46,"spacing":15,"scale":1}}: one filled SVG path in a 0 0 100 100 box (y down) and the center of the eyes.',
      "Draw the object's silhouette only, soft and chunky, recognizable at 28 px: at most 7 rounded parts, each at least 5 units thick, all within 8..92. Close every subpath and wind it clockwise; a counter-clockwise subpath inside another is a hole.",
      "The biggest part carries the face: about 36 x 25 units of solid fill around the eyes, which sit a little above its center. Spacing 15-18, scale 1-1.15. No mouth, text or small details.",
      `Example: ${JSON.stringify(BOT_AVATARS.find((a) => a.definition.id === "mug")!.definition)}`,
      "If it is refused, the answer says why: fix the drawing and try again.",
    ].join(" "),
    args: AvatarArgs,
    ownerOnly: true,
    wakeOnly: false,
    open: true,
  },
  approvals_request: {
    description:
      'Ask your owner to approve something you are about to do. Waits up to 10 minutes for the decision and answers "allowed" or "denied"; after that "pending", and you are woken when it is decided.',
    args: ApprovalArgs,
    ownerOnly: false,
    wakeOnly: false,
  },
} satisfies Partial<Record<NawahTool, AgentTool>> as Record<string, AgentTool>

export const AGENT_TOOL_NAMES: ReadonlyArray<string> = Object.keys(AGENT_TOOLS)
export const isAgentTool = (name: string): boolean => AGENT_TOOL_NAMES.includes(name)

const offered = (thread: BotThread, tool: AgentTool) =>
  (!tool.ownerOnly || thread.ownerAsked) &&
  (!tool.wakeOnly || (thread.automationRunId ?? null) !== null) &&
  (!tool.notes || thread.keepsNotes)

/** The tools this turn has, with the gates that hold on it written into approvals_request. */
export const agentTools = Effect.fn("AgentTools.list")(function* (thread: BotThread) {
  const sql = yield* SqlClient.SqlClient
  const [bot] = yield* sql<{ gates: Gates; gatesFollowMode: boolean; mode: RuntimeMode }>`
    SELECT b.gates, b.gates_follow_mode, COALESCE(t.runtime_mode, b.runtime_mode) AS mode
    FROM bots b LEFT JOIN bot_turns t ON t.id = ${thread.turnId} WHERE b.id = ${thread.botId}`.pipe(Effect.orDie)
  const gates = bot ? gatesLine(bot, bot.mode) : ""
  return Object.entries(AGENT_TOOLS)
    .filter(([, t]) => offered(thread, t))
    .map(([name, t]): McpTool => ({
      name,
      description: name === "approvals_request" && gates !== "" ? `${t.description} ${gates}` : t.description,
      inputSchema: faceSchema(t.args),
    }))
})

/** Waits for the owner's decision up to APPROVAL_WAIT; then marks it to wake the Bot when decided. */
const waitForDecision = Effect.fnUntraced(function* (approvalId: ApprovalId) {
  const approvals = yield* ApprovalService
  const sql = yield* SqlClient.SqlClient
  const state = approvals.find(approvalId).pipe(Effect.map((f) => f?.approval.state ?? "expired"))
  const decided = yield* state.pipe(
    Effect.repeat({ schedule: Schedule.spaced(APPROVAL_POLL), until: (s) => s !== "pending" }),
    Effect.timeoutOption(APPROVAL_WAIT),
  )
  if (decided._tag === "Some") return decided.value
  yield* sql`UPDATE approvals SET wake_on_decide = true WHERE id = ${approvalId}`.pipe(Effect.orDie)
  // Decided in the moment between: answer it now (the wake it may also start is harmless).
  return yield* state
})

/** The turn's T3 thread holds the owner's own from here on: nobody else may go on in it (bots/threads.ts). */
export const sawPrivate = (thread: BotThread) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql`UPDATE bot_turns SET saw_private = true WHERE id = ${thread.turnId}`.pipe(Effect.orDie),
  )

/** Runs one of the tools above for the Bot of `thread`. */
export const callAgentTool = (
  thread: BotThread,
  name: string,
  args: unknown,
): Effect.Effect<
  ToolOutcome,
  never,
  SqlClient.SqlClient | AutomationService | ApprovalService | BotService | ShardingOf
> =>
  Effect.gen(function* () {
    const tool = AGENT_TOOLS[name]
    if (!tool) return { ok: false, error: `Unknown tool ${name}` } satisfies ToolOutcome
    if (!offered(thread, tool))
      return {
        ok: false,
        error: tool.wakeOnly
          ? `${name} works only in a turn an automation started.`
          : tool.notes && !thread.keepsNotes
            ? "You keep notes for your Bot Chat and for each Group you are in, not for this conversation."
            : `${name} works only in a turn your owner started.`,
      } satisfies ToolOutcome
    // The args schemas above need no services to decode.
    const decoded = yield* (
      Schema.decodeUnknownEffect(Schema.toCodecJson(tool.args))(args ?? {}) as Effect.Effect<
        unknown,
        Schema.SchemaError
      >
    ).pipe(Effect.mapError((e) => `Invalid arguments: ${e.message}`))
    if (tool.ownerOnly && !tool.open) yield* sawPrivate(thread)
    const automations = yield* AutomationService
    const value: unknown = yield* Effect.gen(function* () {
      switch (name) {
        case "automations_list":
          return yield* automations.listForBot(thread.botId)
        case "automations_create": {
          const a = decoded as typeof CreateArgs.Type
          const draft: AutomationDraft = {
            name: a.name,
            enabled: true,
            when: a.when,
            prompt: a.prompt,
            target:
              a.target === "here"
                ? { _tag: "conversation", conversationId: thread.conversationId }
                : a.target === "bot-chat"
                  ? { _tag: "bot-chat" }
                  : yield* automations.defaultTarget(thread.botId),
            activeHours: a.activeHours ?? null,
            timeZone: a.timeZone ?? (yield* ownerZone(thread.ownerId)),
            thread: a.thread ?? "fresh",
            skipIfNothingNew: a.skipIfNothingNew ?? false,
          }
          return yield* automations.createByBot(thread.botId, draft)
        }
        case "automations_cancel":
          yield* automations.cancelByBot(thread.botId, (decoded as typeof CancelArgs.Type).id)
          return "Cancelled."
        case "wake_done": {
          const a = decoded as typeof WakeDoneArgs.Type
          yield* automations.wakeDone(thread.botId, thread.automationRunId as AutomationRunId, a)
          return a.notify ? "Done. Your final answer is posted." : "Done. Nothing will be posted for this run."
        }
        case "notes_read":
          return yield* automations.botNotes(thread.botId, thread.groupId as GroupId | null)
        case "notes_write":
          yield* automations.setBotNotes(
            thread.botId,
            thread.groupId as GroupId | null,
            (decoded as typeof NotesArgs.Type).notes,
          )
          return "Saved."
        case "avatar_set": {
          const a = decoded as typeof AvatarArgs.Type
          if (a.shape !== undefined && a.drawing !== undefined)
            return yield* Effect.fail("Give a shape or a drawing, not both.")
          const bots = yield* BotService
          const ready = BOT_AVATARS.find((one) => one.definition.id === a.shape)
          const now = (yield* bots.list(thread.ownerId as PersonId)).find((b) => b.bot.id === thread.botId)?.bot.avatar
          const definition = a.drawing ?? ready?.definition ?? now?.definition
          if (!definition) return yield* Effect.fail("You have no avatar yet: give a shape or a drawing.")
          const avatar: BotAvatar = { definition, color: a.color ?? ready?.color ?? now?.color ?? AVATAR_COLORS[5] }
          yield* bots.update(thread.ownerId as PersonId, thread.botId, { avatar })
          return `Done. You are now ${definition.name}, in ${avatar.color}.`
        }
        case "approvals_request": {
          const a = decoded as typeof ApprovalArgs.Type
          if (!thread.turnId) return yield* Effect.fail("No running turn to ask from.")
          const approvalId = yield* (yield* Bot.client)(thread.botId).Ask({
            turnId: thread.turnId as TurnId,
            kind: a.kind,
            summary: a.summary,
          })
          const state = yield* waitForDecision(approvalId)
          return state === "allowed"
            ? "allowed"
            : state === "denied"
              ? "denied"
              : state === "pending"
                ? "pending: your owner hasn't decided yet. Don't do it now; you will be woken when they decide."
                : "expired"
        }
        default:
          return yield* Effect.fail(`Unknown tool ${name}`)
      }
    }).pipe(Effect.mapError((e) => (typeof e === "string" ? e : describe(e))))
    return { ok: true, value } satisfies ToolOutcome
  }).pipe(
    Effect.catch((error: string) => Effect.succeed({ ok: false, error } satisfies ToolOutcome)),
    Effect.catchCause((cause) =>
      Effect.logError("Bot agent tool failed", cause).pipe(
        Effect.as({ ok: false, error: "Internal error in Nawah; try again later." } satisfies ToolOutcome),
      ),
    ),
  )
