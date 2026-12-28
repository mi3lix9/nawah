// Everything that moves (specs/ui/SPEC.md §4). Android runs this on the UI thread: a long task freezes every spring,
// which then jumps, so start heavy work after the movement (`await spring(…)`) or do it in pieces.
export { bounce, smooth, snappy, type Spring } from "@nawah/ui/tokens"
export { type Leg, restsAfter, springAt } from "./curve.ts"
export { type Box, boxOf, flight } from "./box.ts"
export { useDrag } from "./drag.ts"
export type { Drag, DragRelease } from "./dragHandlers.ts"
export { haptic, setHaptics, useHaptics } from "./haptic.ts"
export { byMouse } from "./pointer" // no extension: the platform file wins
export { reducedMotion } from "./reduced.ts"
export { SharedElement } from "./shared.tsx"
export { speedometer } from "./speed.ts"
export { fadeOf, spring } from "./spring.ts"
export { useRefs } from "./useRefs.ts"
export { useReducedMotion } from "./useReducedMotion.ts"
