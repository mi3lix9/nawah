// TalkBack's own focus, which is not the keyboard's: when the overlay it is in goes, it starts again at the top of the
// page. One has no call for it, so this asks Android, in as few calls as it can: each holds references that are only
// freed later, and walking the views from here ran out of them and ended the app.
import { Context } from "one/android/android.content"
import { Rect } from "one/android/android.graphics"
import { Build_VERSION } from "one/android/android.os"
import { type AccessibilityManager, AccessibilityNodeInfo } from "one/android/android.view.accessibility"
import { activity } from "one/android-runtime"
import { useEffect, useState } from "react"

interface Spot {
  readonly node: AccessibilityNodeInfo
  readonly says: string
  readonly top: number
}

const says = (node: AccessibilityNodeInfo) => String(node.getContentDescription() ?? node.getText() ?? "")
const topOf = (node: AccessibilityNodeInfo) => {
  const box = new Rect()
  node.getBoundsInScreen(box)
  return box.top
}

/** The window as a screen reader sees it: without a page that is hidden under an overlay. */
const page = () => {
  const window = activity().getWindow().getDecorView()
  const node = window.createAccessibilityNodeInfo()
  node.setQueryFromAppProcessEnabled(window, true)
  return node
}

/** What the reader is on; null when nobody listens, and before Android 14, where an app can't ask. */
export const readerAt = (): Spot | null => {
  const reader = activity().getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
  if (!reader.isTouchExplorationEnabled() || Build_VERSION.SDK_INT < 34) return null
  const node = page().findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY)
  return node && { node, says: says(node), top: topOf(node) }
}

/** What the reader is on says, looked up each second while `on`: it moves without an event for the app. */
export const useReader = (on: boolean): string | null => {
  const [at, setAt] = useState<string | null>(null)
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setAt(readerAt()?.says ?? null), 1000)
    return () => {
      clearInterval(timer)
      setAt(null)
    }
  }, [on])
  return at
}

/** It is still drawn, as the same thing. */
const lives = (node: AccessibilityNodeInfo, was: Spot) => node.refresh() && says(node) === was.says

/** The same thing, or when it was drawn anew, what says the same nearest to where it was. */
const find = (was: Spot): AccessibilityNodeInfo | null => {
  if (lives(was.node, was)) return was.node
  if (was.says === "") return null
  const same = page().findAccessibilityNodeInfosByText(was.says)
  let best: AccessibilityNodeInfo | null = null
  let off = Infinity
  for (let i = 0; i < Math.min(same.size(), 20); i++) {
    const node = same.get(i)
    const by = Math.abs(topOf(node) - was.top)
    if (says(node) === was.says && by < off) [best, off] = [node, by]
  }
  return best
}

/** Where it goes back to, for a while after an overlay closed; `on`: where that is now, once it is there. */
let going: {
  readonly to: Spot
  readonly timer: ReturnType<typeof setInterval>
  on: AccessibilityNodeInfo | null
} | null = null
const stop = () => {
  clearInterval(going?.timer)
  going = null
}

/** An overlay opened over `at`; the result takes the reader back there. */
export const keepReader = (at: Spot | null): (() => void) => {
  // Opened as another one closes (a sheet from a menu): back to where that one was going.
  const to = going && !going.on ? going.to : at
  stop()
  return () => {
    stop()
    if (!to) return
    let ticks = 10
    const mine: NonNullable<typeof going> = { to, on: null, timer: setInterval(() => tick(), 200) }
    going = mine
    const tick = () => {
      // It can't be read before the page is within reach again, and a message that was lifted is drawn once more after
      // that. A reader that has moved on since is left alone.
      if (!mine.on || !lives(mine.on, to)) {
        const node = find(to)
        mine.on = node?.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS) ? node : null
      }
      if (--ticks === 0) stop()
    }
  }
}
