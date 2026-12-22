import type { Answers, Question } from "@nawah/contracts"
/**
 * Always-allow rules. T3 reports a request's kind as `tool` ("command", "file-change", ...) and what it asks for: the
 * whole `command`, or for anything else (and from an older connector) the `summary`. An exact rule is the tool plus
 * that text, trimmed: it allows that very request again and nothing else. A prefix rule is `commandPrefix`.
 */
/** Trim only: spacing inside a command (quotes, newlines) can change what it does. */
export const normalize = (summary: string): string => summary.trim()

const values = (q: Question) => q.options.map((o) => o.value ?? o.label)

/** Why these answers don't fit the questions, or null when they do. Every question is required. */
export const checkAnswers = (questions: ReadonlyArray<Question>, answers: Answers): string | null => {
  for (const key of Object.keys(answers))
    if (!questions.some((q) => q.id === key)) return `"${key}" is not one of the questions`
  for (const q of questions) {
    const a = Object.hasOwn(answers, q.id) ? answers[q.id] : undefined
    if (a === undefined) return `"${q.header}" needs an answer`
    const given = typeof a === "string" ? [a] : a
    if ((typeof a === "string") === q.multiSelect)
      return `"${q.header}" takes ${q.multiSelect ? "a list" : "one answer"}`
    if (given.length === 0 || given.some((x) => x.trim() === "")) return `"${q.header}" needs an answer`
    if (!q.allowCustomAnswer && given.some((x) => !values(q).includes(x))) return `"${q.header}": pick from the options`
  }
  return null
}
