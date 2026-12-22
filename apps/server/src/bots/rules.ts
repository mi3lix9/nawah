import { commandPrefix, type Answers, type Question, type TurnEvent } from "@nawah/contracts"

type Request = Omit<Extract<TurnEvent, { _tag: "ApprovalRequested" }>, "_tag" | "turnId" | "requestId">

/**
 * Always-allow rules. T3 reports a request's kind as `tool` ("command", "file-change", ...) and what it asks for. An
 * exact rule is the tool plus that whole text, trimmed only (spacing inside a command can change what it does): it
 * allows that very request again and nothing else. A prefix rule is `commandPrefix`.
 *
 * The whole text, or null when it isn't certain. An older connector sends only the `summary`: a first line cut at 120
 * characters, with a `detail` whenever there was more to say, or just the tool's name.
 */
export const wholeText = ({ text, summary, detail, tool }: Request): string | null =>
  text !== undefined
    ? text.trim()
    : detail === null && summary.length < 120 && summary !== tool && summary !== "Approval needed"
      ? summary.trim()
      : null

/** The prefix rule that covers a request: only a command for a POSIX shell has one. */
export const prefixOf = ({ text, shell }: Request): string | null =>
  text !== undefined && shell === "posix" ? commandPrefix(text) : null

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
