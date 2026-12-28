/** Android's field may keep what was sent (emptied.android.ts); no other does. */
export const emptied =
  (_sent: string): (() => void) =>
  () => {}
