import { quoteSkillMentions, type RosterEntry } from "@nawah/contracts"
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
