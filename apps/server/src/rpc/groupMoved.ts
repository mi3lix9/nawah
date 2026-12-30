import type { BotId, GroupId, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { makeSettleBots } from "../bots/settle.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"

/**
 * After a Group was deleted or came back: its Bots' turns stop, and its sticker packs and summaries move. It stays so
 * if that fails. Built once with its services, for the RPC handlers.
 */
export const makeGroupMoved = Effect.gen(function* () {
  const settle = yield* makeSettleBots
  const stickers = yield* StickerService
  const summaries = yield* SummaryChanges
  return (groupId: GroupId, moved: { people: ReadonlyArray<PersonId>; bots: ReadonlyArray<BotId> }) =>
    settle(moved.bots).pipe(
      Effect.catchCause((cause) => Effect.logError(`stopping the Bots of ${groupId} failed`, cause)),
      Effect.andThen(stickers.groupMoved(groupId, moved.people)),
      Effect.andThen(summaries.drain.pipe(Effect.ignoreCause)),
    )
})
