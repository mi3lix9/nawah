import { quoteSkillMentions } from "@nawah/contracts"

// The text a wake turn sends to T3 (specs/bot-platform/SPEC.md §3 "The turn"): no person wrote, an automation woke
// the Bot. Outside text (a webhook body, a member's message) is quoted so its `$skill`s don't run. Like every turn's, it
// leaves through `turnText` (bots/prompt.ts): no `@path` in it imports a file, and the gates line follows it.

export const buildWakePrompt = (input: {
  readonly name: string
  readonly reason: string
  readonly prompt: string
  /** null: this run keeps none. */
  readonly scratch: string | null
  readonly notes: string
  readonly payload: string | null
  /** The post stays quiet when the Bot calls `wake_done { notify: false }`. */
  readonly silenceable: boolean
}): string => {
  const parts = [`Woken by: ${input.name} (${input.reason})`, input.prompt]
  if (input.scratch !== null) parts.push(`Your scratch for this automation:\n${input.scratch.trim() || "(empty)"}`)
  if (input.notes.trim() !== "") parts.push(`Your notes:\n${input.notes.trim()}`)
  if (input.payload !== null && input.payload !== "") parts.push(`Payload:\n${quoteSkillMentions(input.payload)}`)
  parts.push(
    [
      "No person wrote to you: an automation woke you. Your final answer is posted as the message.",
      input.silenceable
        ? "If there is nothing worth telling, call wake_done with notify false and nothing is posted."
        : "Call wake_done when you are done.",
      ...(input.scratch === null ? [] : ["Pass scratch to wake_done to keep what you need next time."]),
    ].join(" "),
  )
  return parts.join("\n\n")
}

export const buildFollowUpPrompt = (input: { readonly reason: string }): string =>
  `Woken by: Approval (${input.reason})\n\nYour owner decided the Approval you asked for with approvals_request. Carry on with what you were doing.`
