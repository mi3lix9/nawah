// What One leaves to the app on Android: CSS sizes ignore the system's text size, and a folding or turning window shows
// its own white background until the app has drawn again.
import { One } from "one"
import { activity } from "one/android-runtime"
import { Color } from "one/android/android.graphics"
import { ColorDrawable } from "one/android/android.graphics.drawable"
import { useEffect, useSyncExternalStore } from "react"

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

/** Screens from before the rebuild write most sizes in pixels, which don't follow this: past here the two no longer go
 *  together. The limit goes when the last of them is rebuilt (tokens-allowed.json is empty). */
const MOST = 1.3

export const useTextScale = () => useSyncExternalStore(subscribe, () => Math.min(MOST, scale))

export const useWindowColor = (color: string) =>
  useEffect(() => {
    activity()
      .getWindow()
      .setBackgroundDrawable(new ColorDrawable(Color.parseColor(color)))
  }, [color])
