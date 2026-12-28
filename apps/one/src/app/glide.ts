import type { PaneId } from "./panes.ts"

/** A movement the platform plays by itself, however busy the script is. */
export interface Glide {
  /** Settles as it starts, with how long ago that was, in ms. */
  readonly started: Promise<number>
  readonly stop: () => void
}
/** Moves panes along `xs`, one place every `step` ms, and leaves them at the last. Native springs run here already. */
export const glide = (_: ReadonlyArray<{ readonly id: PaneId; readonly xs: ReadonlyArray<number> }>, _step: number) =>
  null as Glide | null
