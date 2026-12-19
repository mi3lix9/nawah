export interface Line {
  readonly name: string
  readonly text: string
}

/** A member's text can't start a new line, so it can't pose as another speaker. */
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ")
const line = (l: Line) => `${oneLine(l.name)}: ${oneLine(l.text)}`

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
}): string =>
  (input.botChat && input.carryContext !== true) || input.context.length === 0
    ? line(input.trigger)
    : `${input.context.map(line).join("\n")}\n\n${line(input.trigger)}`

export const CONTEXT_LIMIT = 20
