/** Only Android's screen reader needs telling where it was (readerFocus.android.ts). */
export const readerAt = (): unknown => null
export const useReader = (_on: boolean): string | null => null
export const keepReader =
  (_at: never): (() => void) =>
  () => {}
