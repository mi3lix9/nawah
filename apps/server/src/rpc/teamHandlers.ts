import type { ConversationId, MessageId, TeamRunId } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { Bot } from "../bots/Bot.ts"
import { TeamRunService, type TeamWake } from "../teams/TeamRunService.ts"

/** Team runs (specs/bot-platform/SPEC.md §4). */
export const teamHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const teams = yield* TeamRunService
  const botClient = yield* Bot.client

  const wake = (wakes: ReadonlyArray<TeamWake>) =>
    Effect.forEach(
      wakes,
      (w) =>
        botClient(w.botId)
          .Trigger({ conversationId: w.conversationId, messageId: w.messageId, team: w.team })
          .pipe(Effect.ignoreCause),
      { discard: true },
    )

  return {
    "teamRuns.get": (p: { conversationId: ConversationId; rootMessageId: MessageId }) =>
      teams.get(me, p.conversationId, p.rootMessageId),
    "teamRuns.stop": (p: { runId: TeamRunId }) =>
      Effect.gen(function* () {
        const { run, turns } = yield* teams.stop(me, p.runId)
        // Allowed above for the whole run: each turn is stopped as its Bot's owner, who may stop any of its turns.
        yield* Effect.forEach(
          turns,
          (t) => botClient(t.botId).Stop({ turnId: t.turnId, actor: t.ownerId }).pipe(Effect.ignoreCause),
          { discard: true },
        )
        return run
      }),
    "teamRuns.continue": (p: { runId: TeamRunId }) =>
      Effect.gen(function* () {
        const { run, wakes } = yield* teams.continue(me, p.runId)
        yield* wake(wakes)
        return run
      }),
  }
})
