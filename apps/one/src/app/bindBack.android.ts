import { addAndroidBackHandler } from "one/android/back"

/** The system's Back, key or gesture. An overlay that opens later takes it first. */
export const bindBack = (back: () => void) => addAndroidBackHandler(back)

export const bindHistory =
  (_moved: (drawn: boolean) => void): (() => void) =>
  () => {}
