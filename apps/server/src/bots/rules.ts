/**
 * Always-allow rules. T3 reports a request's kind as `tool` ("command", "file-change", ...) and the
 * command text as `summary`. A rule is the tool plus a normalized summary prefix.
 */
const SHORT = 60
/** A first-word rule never covers a request that chains, pipes, redirects or substitutes. */
const CONTROL = /[;&|<>$`()\n\r]/

export const normalize = (summary: string): string => summary.trim().replace(/\s+/g, " ")

/** What "Always allow" stores: the whole request when it is short, else its first word. */
export const patternFor = (summary: string): string => {
  const n = normalize(summary)
  return n.length <= SHORT ? n : (n.split(" ")[0] ?? n)
}

export const ruleMatches = (
  rule: { readonly tool: string; readonly pattern: string | null },
  tool: string,
  summary: string,
): boolean => {
  if (rule.tool !== tool) return false
  if (rule.pattern === null) return true
  const n = normalize(summary)
  if (n === rule.pattern) return true
  return !CONTROL.test(summary) && n.startsWith(`${rule.pattern} `)
}
