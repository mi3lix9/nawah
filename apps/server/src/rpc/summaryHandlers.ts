import { SummaryRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { Bot } from "../bots/Bot.ts"
import { dieCluster } from "../cluster.ts"
import { MuteExceptionsService } from "../push/MuteExceptionsService.ts"
import { NowLines } from "../summaries/NowLines.ts"
import { PrivateMessages } from "../summaries/PrivateMessages.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"
import { SummaryEvents } from "../summaries/SummaryEvents.ts"
import { SummarySettings } from "../summaries/SummarySettings.ts"
import { summaryStubs } from "./summaryStubs.ts"

/** The SummaryRpcs handlers of one socket (specs/bot-summaries/SPEC.md §1–2 and "Settings"). */
export const summaryHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const events = yield* SummaryEvents
  const settings = yield* SummarySettings
  const messages = yield* PrivateMessages
  const lines = yield* NowLines
  const changes = yield* SummaryChanges
  const exceptions = yield* MuteExceptionsService
  const botClient = yield* Bot.client

  return SummaryRpcs.of({
    ...summaryStubs,
    "summaries.subscribe": () => events.subscribe(me),
    "summaries.nowLines": () => lines.list(me),

    "privateMessages.list": ({ conversationId }) => messages.list(me, conversationId),
    "privateMessages.close": ({ id }) =>
      Effect.gen(function* () {
        const turn = yield* messages.close(me, id)
        // Nobody waits for it any more: whoever asked may stop its turn, queued or running.
        if (turn) yield* botClient(turn.botId).Stop({ turnId: turn.turnId, actor: me }).pipe(Effect.ignoreCause)
      }),
    "privateMessages.ask": (question) =>
      Effect.gen(function* () {
        const { message, fresh } = yield* messages.ask(me, question)
        if (!fresh) return message
        // Not taken (busy, off, too many this hour): nothing stays of the question.
        yield* botClient(message.botId)
          .PrivateAsk({ id: message.id })
          .pipe(
            dieCluster,
            Effect.onError(() => messages.discard(message.id)),
          )
        return message
      }),

    "summaries.groupSettings": ({ botId }) => settings.list(me, botId),
    "summaries.setGroupSettings": ({ botId, groupId, patch }) =>
      Effect.gen(function* () {
        const saved = yield* settings.set(me, botId, groupId, patch)
        // What is under way and may not be any more stops now. An admin's off may have been another Bot's.
        for (const id of yield* settings.working(groupId)) yield* botClient(id).PlacesChanged().pipe(Effect.ignoreCause)
        yield* changes.drain
        return saved
      }),
    "summaries.mine": ({ groupId }) => settings.mine(me, groupId),
    "summaries.setMine": ({ groupId, patch }) =>
      Effect.gen(function* () {
        const saved = yield* settings.setMine(me, groupId, patch)
        yield* changes.drain
        return saved
      }),

    "muteExceptions.get": ({ chat }) => exceptions.get(me, chat),
    "muteExceptions.set": (mine) =>
      exceptions.set(me, mine).pipe(Effect.tap(events.publish(me, { _tag: "Changed", what: "mute-exceptions" }))),
  })
})
