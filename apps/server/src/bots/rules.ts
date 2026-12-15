/**
 * Always-allow rules. T3 reports a request's kind as `tool` ("command", "file-change", ...) and the
 * command text as `summary`. A rule is the tool plus the whole trimmed summary: it allows that
 * exact request again and nothing else.
 */
/** Trim only: spacing inside a command (quotes, newlines) can change what it does. */
export const normalize = (summary: string): string => summary.trim()

/** What "Always allow" stores. */
export const patternFor = normalize
