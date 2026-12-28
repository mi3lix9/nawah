// Whether a hand moves a list. One 3.11.1 on Android says of every scroll that the app made it, and tells no drag. What it does tell
// is that the list has taken the finger from what is under it (`pointercancel`): from then on it moves by hand, through the
// fling too, until it rests or the app moves it. A finger that stops for longer than that and goes on isn't seen again.

/** The list moves in the same frame it takes the finger; a swipe on a message, or a long press, takes it and moves nothing. */
const FIRST = 100
/** Longer without a move is a rest. */
const REST = 300

export const makeHand = (now: () => number = () => performance.now()) => {
  let until = -1
  return {
    /** The finger was taken from the row under it. */
    taken: () => void (until = now() + FIRST),
    /** The app moves the list itself. */
    release: () => void (until = -1),
    /** The list has moved: by hand? */
    moves: () => {
      const at = now()
      if (at > until) return false
      until = at + REST
      return true
    },
  }
}
