// What One leaves to the app on Android: CSS sizes ignore the system's text size, and a folding or turning window shows
// its own white background until the app has drawn again.
import { One } from "one"
import { activity } from "one/android-runtime"
import { Color } from "one/android/android.graphics"
import { ColorDrawable } from "one/android/android.graphics.drawable"
import { View } from "one/android/android.view"
import { useEffect, useSyncExternalStore } from "react"
import { MOST_TEXT } from "./textScale.ts"

const read = () => activity().getResources().getConfiguration().fontScale
let scale = read()

/** Changed in the system's settings, so it is read again as the app comes back. */
const subscribe = (changed: () => void) =>
  One.AppState.subscribe(() => {
    const next = read()
    if (next === scale) return
    scale = next
    changed()
  })

export const useTextScale = () => useSyncExternalStore(subscribe, () => Math.min(MOST_TEXT, scale))

export const useWindowColor = (color: string, _scheme: "light" | "dark", _picked: boolean) =>
  useEffect(() => {
    activity()
      .getWindow()
      .setBackgroundDrawable(new ColorDrawable(Color.parseColor(color)))
  }, [color])

/** TalkBack walks a line from the side the window starts at: the phone's language, not the app's, unless the window is told. */
export const useWindowDirection = (dir: "ltr" | "rtl") =>
  useEffect(() => {
    activity()
      .getWindow()
      .getDecorView()
      .setLayoutDirection(dir === "rtl" ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR)
  }, [dir])

/** Only iOS starts an empty field at the side of the keyboard's language. */
export const useFieldDirection = (_dir: "ltr" | "rtl"): { onFocus?: (e: { target: unknown }) => void } => ({})
