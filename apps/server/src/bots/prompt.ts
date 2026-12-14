export interface Line {
  readonly name: string
  readonly text: string
}

const line = (l: Line) => `${l.name}: ${l.text}`

/**
 * The text a turn sends to T3. A bot-chat sends just the message (T3 keeps the history). A room
 * sends what the Bot missed (`name: text` lines), a blank line, then the trigger.
 */
export const buildPrompt = (input: {
  readonly botChat: boolean
  readonly context: ReadonlyArray<Line>
  readonly trigger: Line
}): string =>
  input.botChat || input.context.length === 0
    ? line(input.trigger)
    : `${input.context.map(line).join("\n")}\n\n${line(input.trigger)}`

export const CONTEXT_LIMIT = 20
