import { One } from "one"
import { type ReactNode, useEffect } from "react"
import { useHighestFoot, useNoticesHeld } from "./noticePlace.ts"
import { Notices } from "./Notices.tsx"
import { type Held, type ToastAction, toasts } from "./toasts.ts"
import { word } from "./words.ts"

/** Clear of the tabs and of a composer of one line. */
const OVER_TABS = 92

/** Mount once near the root: the notices draw over the page, or in what is open over it. */
export function ToastHost({ children }: { children: ReactNode }) {
  const held = useNoticesHeld()
  const foot = useHighestFoot()
  // Leaving the app: what waits behind an Undo happens now, not never.
  useEffect(() => One.AppState.subscribe((s) => s === "background" && void toasts.flush()), [])
  return (
    <>
      {children}
      {held ? null : (
        <Notices
          bottom={Math.max(OVER_TABS, foot + 8)}
          className="fixed inset-x-0 z-60 mb-[env(safe-area-inset-bottom)] px-3"
        />
      )}
    </>
  )
}

const say = (text: string, action?: ToastAction) => toasts.show(text, action)

/**
 * For what can be taken back: change the screen at once, and give the real call as `commit`. It runs when the toast goes
 * (its time is up, it is closed, or the app is left), wherever the person is by then; Undo runs `undo` instead.
 */
say.undo = (text: string, held: Held) => toasts.hold(text, word("undo"), held)

/** `toast("Copied")`; with `action`, a button in it (it then stays until closed); `toast.undo(...)`. */
export const useToast = () => say
