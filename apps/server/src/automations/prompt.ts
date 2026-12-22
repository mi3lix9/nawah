import { inertImports, quoteSkillMentions } from "@nawah/contracts"

// The text a wake turn sends to T3 (specs/bot-platform/SPEC.md §3 "The turn"): no person wrote, an automation woke
// the Bot. Outside text (a webhook body, a member's message) is quoted so its `$skill`s don't run. The gates line
// (bots/prompt.ts `gatesLine`) is added to every turn by the Bot entity, this one too.

export const buildWakePrompt = (input: {
  readonly name: string
  readonly reason: string
  readonly prompt: string
  readonly scratch: string
  readonly notes: string
  readonly payload: string | null
  /** The post stays quiet when the Bot calls `wake_done { notify: false }`. */
  readonly silenceable: boolean
}): string => {
  const parts = [
    `Woken by: ${input.name} (${input.reason})`,
    // It may come from a template, and what the Bot wrote below from anyone it talked to.
    inertImports(input.prompt),
    `Your scratch for this automation:\n${inertImports(input.scratch.trim()) || "(empty)"}`,
  ]
  if (input.notes.trim() !== "") parts.push(`Your notes:\n${inertImports(input.notes.trim())}`)
  if (input.payload !== null && input.payload !== "")
    parts.push(`Payload:\n${inertImports(quoteSkillMentions(input.payload))}`)
  parts.push(
    [
      "No person wrote to you: an automation woke you. Your final answer is posted as the message.",
      input.silenceable
        ? "If there is nothing worth telling, call wake_done with notify false and nothing is posted."
        : "Call wake_done when you are done.",
      "Pass scratch to wake_done to keep what you need next time.",
    ].join(" "),
  )
  return parts.join("\n\n")
}

export const buildFollowUpPrompt = (input: { readonly reason: string }): string =>
  `Woken by: Approval (${input.reason})\n\nYour owner decided the Approval you asked for with approvals_request. Carry on with what you were doing.`
