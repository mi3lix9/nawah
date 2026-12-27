import { addAndroidBackHandler } from "one/android/back"
import { activity } from "one/android-runtime"

// Nothing to go back to: the app steps behind the phone's other apps, as Android itself does it. One closes its window,
// and in the next one the pictures that were on screen stay empty. First here, so everything else takes Back before it.
addAndroidBackHandler(() => void activity().moveTaskToBack(true))

/** The system's Back, key or gesture. An overlay that opens later takes it first. */
export const bindBack = (back: () => void) => addAndroidBackHandler(back)

export const bindHistory =
  (_moved: (drawn: boolean) => void): (() => void) =>
  () => {}
