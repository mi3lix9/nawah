// The rule of a chat row's swipe, without the gesture, so tests can drive it. Distances are toward the line's end.
/** Past this a release marks it read. */
export const READ = 72
/** The two buttons. */
export const OPEN = 152

/** Where the row stands for where the finger is: free up to its actions, then it resists. */
export const swipeTo = (at: number, canRead: boolean): number =>
  at > 0 ? (canRead ? (at > 96 ? 96 + (at - 96) / 4 : at) : 0) : at < -OPEN ? -OPEN + (at + OPEN) / 4 : at

/** Where it goes when the finger lets go. */
export const swipeEnd = (at: number, velocity: number): "read" | "open" | "shut" =>
  at >= READ ? "read" : at < 0 && at + velocity * 0.15 < -OPEN / 2 ? "open" : "shut"
