import type { PaneId } from "./panes.ts"

/** Native has no focus ring to lose: the system moves its own reading focus. */
export const usePaneFocus = (_top: PaneId, _panes: number) => {}
