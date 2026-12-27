// Where a Story leads to: the next one, the next person, the end. Pure.
import { startIndex } from "@nawah/client"
import type { StoryRing } from "@nawah/contracts"

export interface At {
  /** Which ring of the queue, and which of its Stories. */
  readonly owner: number
  readonly story: number
}

/** Another person's Stories, from the first one I haven't seen; null past either end. */
export const toOwner = (queue: ReadonlyArray<StoryRing>, at: At, by: 1 | -1): At | null => {
  const ring = queue[at.owner + by]
  return ring ? { owner: at.owner + by, story: startIndex(ring) } : null
}

/** The Story after or before this one, on to the next person at the end and to the last of the one before at the start.
 *  null: there is none, so the end closes the viewer and the start stays. */
export const step = (queue: ReadonlyArray<StoryRing>, at: At, by: 1 | -1): At | null => {
  const ring = queue[at.owner]
  if (!ring) return null
  if (ring.stories[at.story + by]) return { ...at, story: at.story + by }
  if (by === 1) return toOwner(queue, at, 1)
  const before = queue[at.owner - 1]
  return before ? { owner: at.owner - 1, story: before.stories.length - 1 } : null
}

/** What letting go of a drag means: far enough, or fast enough the same way. */
export const thrown = (distance: number, velocity: number, far: number) =>
  Math.abs(distance) > far || (Math.abs(distance) > 30 && Math.abs(velocity) > 500 && velocity * distance > 0)

/** The start third of the picture goes back, the rest on. `x`: 0 to 1 from the left. */
export const tapped = (x: number, rtl: boolean): 1 | -1 => ((rtl ? 1 - x : x) < 1 / 3 ? -1 : 1)
