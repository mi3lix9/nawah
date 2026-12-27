// My Close friends. The server takes the whole list, so ticks are sent one after another, each with all of them so far.
import { applyStorySettings, type Store } from "@nawah/client"
import { inOrder } from "../../session/inOrder.ts"
import type { Session } from "../../session/session.ts"

export const CLOSE_FRIENDS = "closeFriends"
type Ids = ReadonlyArray<string>

const idsOf = (s: Store): Ids => s.stories?.settings.closeFriends ?? []
const withIds = (s: Store, ids: Ids): Store =>
  s.stories ? applyStorySettings(s, { ...s.stories.settings, closeFriends: ids as never }) : s

/** The list as the server last said it, while changes are on their way. */
let saved: Ids = []
let waiting = 0

/** Shown at once. When it can't be saved, the list is again what the server has. */
export const setCloseFriend = (
  session: Pick<Session, "call" | "update" | "getState">,
  personId: string,
  on: boolean,
): Promise<void> => {
  if (waiting++ === 0) saved = idsOf(session.getState().store)
  session.update((s) => withIds(s, on ? [...idsOf(s), personId] : idsOf(s).filter((x) => x !== personId)))
  return inOrder(CLOSE_FRIENDS, async () => {
    try {
      const personIds = idsOf(session.getState().store) as never
      saved = (await session.call("stories.setCloseFriends", { personIds })).closeFriends
    } finally {
      // An answer to an earlier tick knows nothing of the later ones.
      if (--waiting === 0) session.update((s) => withIds(s, saved))
    }
  })
}
