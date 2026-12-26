/** iOS and macOS have no Back key; the drag from the edge is the shell's own. */
export const bindBack =
  (_back: () => void): (() => void) =>
  () => {}

/** Only a browser moves through its history by itself. */
export const bindHistory =
  (_moved: (drawn: boolean) => void): (() => void) =>
  () => {}
