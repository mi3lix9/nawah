import { eventTime, LATE } from "./pointer" // no extension: the platform file wins

/** A finger's speed is what it did in its last moments, in ms. */
const LAST = 100

/** Where the finger is, as a gesture event has it. */
interface Finger {
  readonly windowX: number
  readonly windowY: number
}
interface Release extends Finger {
  readonly velocity: { readonly x: number; readonly y: number }
}

/** The speed that was measured; or One's, if that is the same way and faster by no more than lateness explains. */
const real = (measured: number, ones: number, late: number) =>
  ones * measured > 0 && Math.abs(ones) > Math.abs(measured)
    ? Math.sign(ones) * Math.min(Math.abs(ones), Math.abs(measured) * late)
    : measured

/**
 * How fast a finger lets go, in px/s: `start` it with each press, tell it every `move`, and ask at the `release`. Two
 * things of One's it doesn't trust alone. `velocity` keeps most of the last movement's: a finger that rested, and twitched as
 * it lifted, counted as a flick (`real`). `translation` begins where the pan took the touch: on a busy page, which hears of few
 * moves, most of a flick is over by then.
 */
export const speedometer = (now: () => number = eventTime, late = LATE) => {
  let path: Array<{ readonly x: number; readonly y: number; readonly at: number }> = []
  const move = (e: Finger) => {
    const at = now()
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
    release: (e: Release) => {
      move(e)
      const [from, to] = [path[0]!, path.at(-1)!]
      // Between 8 ms, a frame of the fastest screens, and the last moments.
      const seconds = Math.min(LAST, Math.max(8, to.at - from.at)) / 1000
      return {
        x: real((to.x - from.x) / seconds, e.velocity.x, late),
        y: real((to.y - from.y) / seconds, e.velocity.y, late),
      }
    },
  }
}
