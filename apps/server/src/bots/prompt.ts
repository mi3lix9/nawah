import { quoteSkillMentions, type Gates, type RosterEntry } from "@nawah/contracts"
import { rosterBlock } from "../teams/roster.ts"

export interface Line {
  readonly name: string
  readonly text: string
}

/** A member's text can't start a new line, so it can't pose as another speaker. */
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ")
const line = (l: Line) => `${oneLine(l.name)}: ${oneLine(l.text)}`

/** Context is history: T3 Code runs every `$skill` in a turn's text, so only the trigger's may call one. */
const contextLine = (l: Line) => line({ name: l.name, text: quoteSkillMentions(l.text) })

/**
 * Puts a space after the `@` of every `@path` that leads out of the agent's folder. Claude Code reads such a file into
 * the agent's context by itself, without a tool call or an Approval. (An invisible character wouldn't do: it becomes
 * part of the first folder's name, which a `..` after it takes away again.) Handles, roles, emails, package names,
 * decorators and paths inside the folder stay as they are.
 */
export const inertImports = (text: string): string =>
  text.replace(/(?:\\ |\S)+/gu, (word) => {
    if (!word.includes("@")) return word
    const up = Math.max(word.lastIndexOf("/.."), word.lastIndexOf("\\.."))
    return word.replace(
      /(?<![\p{L}\p{N}.%+-])@(?=(["'~/\\.[]|[A-Za-z]:[\\/]|[\w-]+:[^\s:])?)/gu,
      (at, outside: string | undefined, index: number) => (outside !== undefined || index < up ? "@ " : at),
    )
  })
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
  const blocks = [rosterBlock(input.roster ?? []), pinnedBlock(input.pins ?? []), body]
  return blocks.filter((b) => b !== "").join("\n\n")
}

export const CONTEXT_LIMIT = 20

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
 * prompt, or "" for none: `always` for promise and spend, and every gate at `unsure`.
 */
export const gatesLine = (gates: Gates): string => {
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
export const withGates = (text: string, gates: Gates): string => {
  const line = gatesLine(gates)
  return line === "" ? text : `${text}\n\n${line}`
}

/**
 * What a turn sends to T3: every turn's text leaves through here. No file is imported by anything in it (whoever wrote
 * it, a new source included), except by `own`: the trigger as the person whose computer runs the turn typed it, which
 * `buildPrompt` puts last. null: they didn't.
 */
export const turnText = (text: string, own: string | null, gates: Gates): string => {
  const kept = own === null ? "" : oneLine(own)
  const others = text.endsWith(kept) ? text.length - kept.length : text.length
  return withGates(inertImports(text.slice(0, others)) + text.slice(others), gates)
}
