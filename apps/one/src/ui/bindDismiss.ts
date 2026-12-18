/** iOS and macOS have no Back or Esc to bind. */
export const bindDismiss =
  (_dismiss: () => boolean): (() => void) =>
  () => {}
