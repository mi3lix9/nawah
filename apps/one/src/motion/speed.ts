import { eventTime } from "./pointer" // no extension: the platform file wins

/** A finger's speed is what it did in its last moments, in ms. */
const LAST = 100

interface Spot {
  readonly x: number
  readonly y: number
}

/**
 * How fast a finger lets go, in px/s: tell it where the finger is at every `move`, `start` with each press, and ask at
 * the `release`. One's own `velocity` keeps most of the last movement's: a finger that rested, and twitched as it
 * lifted, counted as a flick.
 */
export const speedometer = (now: () => number = eventTime) => {
  let path: Array<Spot & { readonly at: number }> = []
  const move = (spot: Spot) => {
    const at = now()
    path.push({ x: spot.x, y: spot.y, at })
    // The newest from before the last moments stays: where the finger was as they began.
    while (path.length > 1 && path[1]!.at <= at - LAST) path.shift()
  }
  return {
    start: () => {
      path = []
      move({ x: 0, y: 0 })
    },
    move,
    release: (spot: Spot): Spot => {
      move(spot)
      const from = path[0]!
      // Between 8 ms, a frame of the fastest screens, and the last moments.
      const seconds = Math.min(LAST, Math.max(8, path.at(-1)!.at - from.at)) / 1000
      return { x: (spot.x - from.x) / seconds, y: (spot.y - from.y) / seconds }
    },
  }
}
