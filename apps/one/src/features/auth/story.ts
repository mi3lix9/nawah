// Native: no system reduced-motion read and no keyboard for the welcome story (see story.web.ts).
export const useReducedMotion = () => false
export const useStoryKeys = (_on: boolean, _move: (by: number) => void, _togglePause: () => void) => {}
export const useEscape = (_f: () => void) => {}
