/**
 * Always-allow rules. T3 reports a request's kind as `tool` ("command", "file-change", ...) and the
 * command text as `summary`. A rule is the tool plus the whole normalized summary: it allows that
 * exact request again and nothing else.
 */
export const normalize = (summary: string): string => summary.trim().replace(/\s+/g, " ")

/** What "Always allow" stores. */
export const patternFor = normalize

export const ruleMatches = (
  rule: { readonly tool: string; readonly pattern: string | null },
  tool: string,
  summary: string,
): boolean => rule.tool === tool && (rule.pattern === null || normalize(summary) === rule.pattern)
