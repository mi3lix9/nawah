import type {
  AskAccess,
  AutomationDraft,
  AutomationId,
  BotId,
  Gates,
  GroupId,
  Initiative,
  TeamLimits,
} from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { makeDispatch } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { BotService } from "../bots/BotService.ts"

/** Automations, Bot notes, activity, roster and the Bot's agent settings (specs/bot-platform/SPEC.md §3, §5). */
export const automationHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const automations = yield* AutomationService
  const bots = yield* BotService
  // "Run now" is handed to the Bot at once instead of on the scheduler's next round.
  const dispatch = yield* makeDispatch

  return {
    "agents.updateBot": (p: {
      botId: BotId
      initiative?: Initiative
      role?: string
      askAccess?: AskAccess
      gates?: Gates
      teamLimits?: TeamLimits
    }) => automations.updateBot(me, p.botId, p),
    "agents.notes": (p: { botId: BotId }) => automations.notes(me, p.botId),
    "agents.setNotes": (p: { botId: BotId; notes: string }) => automations.setNotes(me, p.botId, p.notes),
    "automations.list": (p: { botId: BotId }) => automations.list(me, p.botId),
    "automations.save": (p: { botId: BotId; id: AutomationId | null; draft: AutomationDraft }) =>
      automations.save(me, p.botId, p.id, p.draft),
    "automations.delete": (p: { id: AutomationId }) => automations.remove(me, p.id),
    "automations.runNow": (p: { id: AutomationId; sample?: string }) =>
      automations
        .runNow(me, p.id, p.sample ?? null)
        .pipe(Effect.tap(() => dispatch.pipe(Effect.ignoreCause, Effect.forkDetach))),
    "automations.runs": (p: { id: AutomationId; before?: number | null }) =>
      automations.runs(me, p.id, p.before ?? null),
    "automations.rotateWebhook": (p: { id: AutomationId }) => automations.rotateWebhook(me, p.id),
    "automations.inGroup": (p: { groupId: GroupId }) => automations.inGroup(me, p.groupId),
    "agents.activity": (p: { botId: BotId }) => automations.activity(me, p.botId),
    // The teams slice fills the roster; until then the Bot has no one to ask.
    "agents.roster": (p: { botId: BotId }) => bots.requireOwner(me, p.botId).pipe(Effect.as([])),
  }
})
