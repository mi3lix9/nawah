// What One leaves to the app on iOS. Its own answer to the system's text size (`px` grows by itself) doesn't come with
// Tailwind's `text-size-adjust: 100%`, and knows no limit: so the type tokens grow, as on Android.
import { One } from "one"
import { UIFontMetrics } from "one/ios/UIKit"
import { useSyncExternalStore } from "react"
import { MOST_TEXT } from "./textScale.ts"

const read = () => UIFontMetrics.default.scaledValueFor(1000) / 1000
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

export const useWindowColor = (_color: string) => {}
export const useWindowDirection = (_dir: "ltr" | "rtl"): void => {}
