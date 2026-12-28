// What One leaves to the app on iOS. Its own answer to the system's text size (`px` grows by itself) doesn't come with
// Tailwind's `text-size-adjust: 100%`, and knows no limit: so the type tokens grow, as on Android.
import { One } from "one"
import { UIApplication, UIFontMetrics, UITextField, UITextView, type UIView } from "one/ios/UIKit"
import { useEffect, useSyncExternalStore } from "react"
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

const windowOf = async () => (await UIApplication.shared).keyWindow

/** From dark to light while the app is open, the clock over the page stayed white: iOS draws it anew only when the window's
 *  own style changes. So that says for a moment what it is anyway. With a look picked in the app One sets it. */
const redrawClock = async (scheme: "light" | "dark") => {
  const window = await windowOf()
  if (!window || (await window.overrideUserInterfaceStyle) !== "unspecified") return
  await window.setOverrideUserInterfaceStyle(scheme)
  await new Promise<void>((done) => setTimeout(done, 60))
  // Picked meanwhile: that stays.
  if ((await window.overrideUserInterfaceStyle) === scheme) await window.setOverrideUserInterfaceStyle("unspecified")
}

export const useWindowColor = (_color: string, scheme: "light" | "dark", picked: boolean) =>
  useEffect(() => {
    if (!picked) redrawClock(scheme).catch(() => {})
  }, [scheme, picked])
export const useWindowDirection = (_dir: "ltr" | "rtl"): void => {}

/** A sheet stands by then. */
const ARRIVED = 500
/** How far up from what is under a finger its field may be. */
const NEAR = 3

const alignRight = async (x: number, y: number) => {
  let view: UIView | null | undefined = await (await windowOf())?.hitTest({ x, y })
  for (let i = 0; view && i < NEAR; i++) {
    for (const Kind of [UITextView, UITextField]) {
      // Refused when the view is of another kind.
      const done = await new Kind(view.$handle).setTextAlignment("right").then(
        () => true,
        () => false,
      )
      if (done) return
    }
    view = await view.superview
  }
}

/** A field's text and caret start at the side of the keyboard's language, whatever its CSS says (One 3.11.1): on an Arabic
 *  page the caret stood across from its hint. For the root's `onFocus`. */
export const useFieldDirection = (dir: "ltr" | "rtl"): { onFocus?: (e: { target: unknown }) => void } =>
  dir === "ltr"
    ? {}
    : {
        onFocus: (e) => {
          const field = e.target as Partial<HTMLElement> | null
          // A handle, a code: left to right on every page.
          if (field?.closest?.('[dir="ltr"]')) return
          const look = () => {
            const box = field?.getBoundingClientRect?.()
            if (box) alignRight(box.x + box.width / 2, box.y + box.height / 2).catch(() => {})
          }
          look()
          // In a sheet it has the focus while it is still on its way.
          setTimeout(look, ARRIVED)
        },
      }
