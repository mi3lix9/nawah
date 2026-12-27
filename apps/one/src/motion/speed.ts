import { eventTime } from "./pointer" // no extension: the platform file wins

/** A finger's speed is what it did in its last moments, in ms. */
const LAST = 100

/** Where the finger is, as a gesture event has it. */
interface Finger {
  readonly windowX: number
  readonly windowY: number
  readonly durationMs: number
}

/**
 * How fast a finger lets go, in px/s: `start` it with each press, tell it every `move`, and ask at the `release`. Two
 * things of One's it doesn't use. `velocity` keeps most of the last movement's: a finger that rested, and twitched as
 * it lifted, counted as a flick. `translation` begins where the pan took the touch: on a busy page, which hears of few
 * moves, most of a flick is over by then.
 */
export const speedometer = (now: (e: Finger) => number = eventTime) => {
  let path: Array<{ readonly x: number; readonly y: number; readonly at: number }> = []
  const move = (e: Finger) => {
    const at = now(e)
    path.push({ x: e.windowX, y: e.windowY, at })
    // The newest from before the last moments stays: where the finger was as they began.
    while (path.length > 1 && path[1]!.at <= at - LAST) path.shift()
  }
  return {
    start: (e: Finger) => {
      path = []
      move(e)
    },
    move,
    release: (e: Finger) => {
      move(e)
      const [from, to] = [path[0]!, path.at(-1)!]
      // Between 8 ms, a frame of the fastest screens, and the last moments.
      const seconds = Math.min(LAST, Math.max(8, to.at - from.at)) / 1000
      return { x: (to.x - from.x) / seconds, y: (to.y - from.y) / seconds }
    },
  }
}
