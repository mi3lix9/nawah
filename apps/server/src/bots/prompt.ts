import {
  effectiveGates,
  inertImports,
  quoteSkillMentions,
  type Gates,
  type RosterEntry,
  type RuntimeMode,
} from "@nawah/contracts"
import { rosterBlock } from "../teams/roster.ts"

export interface Line {
  readonly name: string
  readonly text: string
}

/** A member's text can't start a new line, so it can't pose as another speaker. */
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ")
/** A name is its owner's to choose, so it may not import a file either. */
const nameOf = (s: string) => inertImports(oneLine(s))
const line = (l: Line) => `${nameOf(l.name)}: ${oneLine(l.text)}`

/** Context is history: T3 Code runs every `$skill` in a turn's text, so only the trigger's may call one, or name a file to read in. */
const contextLine = (l: Line) => line({ name: l.name, text: inertImports(quoteSkillMentions(l.text)) })
/** At most this many pins (newest first) go into a turn, each cut to PIN_LINE_CHARS, all within PIN_CHARS. */
export const PIN_LIMIT = 10
export const PIN_LINE_CHARS = 300
export const PIN_CHARS = 1500

/**
 * The flow's shared pins as a standing-context block ("Pinned messages", `name: text` lines, newest first), or "" for
 * none. Capped by count and by total characters, so a pinned wall of text can't swamp the turn.
 */
export const pinnedBlock = (pins: ReadonlyArray<Line>): string => {
  const out: Array<string> = []
  let used = 0
  for (const pin of pins.slice(0, PIN_LIMIT)) {
    const text = contextLine(pin)
    const l = text.length > PIN_LINE_CHARS ? `${text.slice(0, PIN_LINE_CHARS - 1)}…` : text
    if (used + l.length > PIN_CHARS) break
    used += l.length
    out.push(l)
  }
  return out.length === 0 ? "" : `Pinned messages:\n${out.join("\n")}`
}

/**
 * The text a turn sends to T3. A bot-chat sends just the message (T3 keeps the history). A room
 * sends what the Bot missed (`name: text` lines), a blank line, then the trigger.
 */
export const buildPrompt = (input: {
  readonly botChat: boolean
  /** A new T3 thread continues a conversation another computer's thread had: even a bot-chat sends what came before. */
  readonly carryContext?: boolean
  readonly context: ReadonlyArray<Line>
  readonly trigger: Line
  /** The flow's shared pins, newest first: standing context sent with every turn. */
  readonly pins?: ReadonlyArray<Line>
  /** Bots it may hand work to here (its roster), with the team rule; none in a bot-chat or as a guest. */
  readonly roster?: ReadonlyArray<RosterEntry>
}): string => {
  const body =
    (input.botChat && input.carryContext !== true) || input.context.length === 0
      ? line(input.trigger)
      : `${input.context.map(contextLine).join("\n")}\n\n${line(input.trigger)}`
  const blocks = [inertImports(rosterBlock(input.roster ?? [])), pinnedBlock(input.pins ?? []), body]
  return blocks.filter((b) => b !== "").join("\n\n")
}

export const CONTEXT_LIMIT = 20

/** What the owner tells the Bot about a Group, in front of the message; "" says they took it back. */
export const placeBlock = (groupName: string, instructions: string): string => {
  const group = `the Group "${nameOf(groupName)}"`
  return instructions === ""
    ? `Your owner removed your instructions for ${group}: don't follow the earlier ones any more.`
    : `Your owner's instructions for ${group} (they replace any earlier ones for it):\n${quoteSkillMentions(instructions)}`
}

/** The kinds of action a gate covers, as the prompt names them. */
const GATE_WORDS: Record<keyof Gates, string> = {
  sendOutside: "replying to an outside person (your reply leaves Nawah through a Connection)",
  outsideCode: "running code or editing files for an outside person or a webhook",
  promise: "promising a date, a price or a feature",
  spend: "spending money",
  proactivePost: "posting in a Group room without being asked",
}
/** Gates at `always` the Bot itself must ask for; the server holds the others (a draft, approval-required, a held post). */
const ASK_ALWAYS: ReadonlyArray<keyof Gates> = ["promise", "spend"]

/**
 * Which kinds of action need the owner's say first (specs/bot-platform/SPEC.md §5), as sentences for every turn's
 * prompt, or "" for none: `always` for promise and spend, and every gate at `unsure`. While the gates follow the
 * mode, Full access asks for nothing.
 */
export const gatesLine = (
  bot: { readonly gates: Gates; readonly gatesFollowMode: boolean },
  mode: RuntimeMode,
): string => {
  if (bot.gatesFollowMode && mode === "full-access") return ""
  const gates = effectiveGates(bot, mode)
  const kinds = Object.keys(GATE_WORDS) as Array<keyof Gates>
  const always = ASK_ALWAYS.filter((k) => gates[k] === "always").map((k) => GATE_WORDS[k])
  const unsure = kinds.filter((k) => gates[k] === "unsure").map((k) => GATE_WORDS[k])
  const out: Array<string> = []
  if (always.length > 0) out.push(`Always ask your owner with approvals_request before ${always.join(" or ")}.`)
  if (unsure.length > 0)
    out.push(`Ask your owner first with approvals_request when you aren't sure about ${unsure.join(", or ")}.`)
  return out.join(" ")
}

/** A turn's prompt with the gates line at the end (unchanged when no gate asks anything). */
export const withGates = (text: string, bot: Parameters<typeof gatesLine>[0], mode: RuntimeMode): string => {
  const line = gatesLine(bot, mode)
  return line === "" ? text : `${text}\n\n${line}`
}
