// What a press on the microphone means. Pure.

/** Let go sooner than this, it was a tap: the recording goes on by itself. */
export const TAP_MS = 300
/** A held recording shorter than this says nothing. */
export const SHORT_MS = 1000
/** How far a slide goes: toward the start throws it away, up lets go of the button and records on. */
export const CANCEL_PX = 90
export const LOCK_PX = 70

export type Slide = "hold" | "cancel" | "lock"
/** `dx` toward the start of the line and `dy` up, both positive that way. */
export const slideOf = (dx: number, dy: number): Slide =>
  dx > CANCEL_PX ? "cancel" : dy > LOCK_PX && dy > dx ? "lock" : "hold"

export type Release = "record on" | "too short" | "send"
export const releaseOf = (heldMs: number): Release =>
  heldMs < TAP_MS ? "record on" : heldMs < SHORT_MS ? "too short" : "send"
