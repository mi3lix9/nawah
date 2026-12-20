import { Effect } from "effect"
import { notYet } from "./notYet.ts"

/** Automations, Bot notes, activity, roster and the Bot's agent settings (specs/bot-platform/SPEC.md §3, §5). */
export const automationHandlers = Effect.succeed({
  "agents.updateBot": notYet,
  "agents.notes": notYet,
  "agents.setNotes": notYet,
  "automations.list": notYet,
  "automations.save": notYet,
  "automations.delete": notYet,
  "automations.runNow": notYet,
  "automations.runs": notYet,
  "automations.rotateWebhook": notYet,
  "automations.inGroup": notYet,
  "agents.activity": notYet,
  "agents.roster": notYet,
})
