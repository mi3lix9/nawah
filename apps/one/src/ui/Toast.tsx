import { One } from "one"
import { type ReactNode, useEffect, useSyncExternalStore } from "react"
import { haptic } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"
import { press } from "./press.ts"
import { type Held, type ToastAction, toasts } from "./toasts.ts"
import { word } from "./words.ts"

/** Mount once near the root: the toasts draw over everything, sheets too. */
export function ToastHost({ children }: { children: ReactNode }) {
  const shown = useSyncExternalStore(toasts.subscribe, toasts.shown, toasts.shown)
  // Leaving the app: what waits behind an Undo happens now, not never.
  useEffect(() => One.AppState.subscribe((s) => s === "background" && toasts.flush()), [])
  useEffect(() => {
    if (shown.length === 0) toasts.pause(false)
  }, [shown.length])
  return (
    <>
      {children}
      <div
        data-over=""
        role="status"
        aria-live="polite"
        aria-label={word("notices")}
        className="pointer-events-none fixed inset-x-0 bottom-23 flex animate-none! flex-col items-center gap-2 px-3"
        style={{ zIndex: 60, marginBottom: "env(safe-area-inset-bottom)" }}
      >
        {shown.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex min-h-12 w-fit max-w-110 items-center gap-1 rounded-card bg-(--ink) ps-4 pe-1 text-sub text-(--bg) shadow-(--shadow)"
            onPointerEnter={() => toasts.pause(true)}
            onPointerLeave={() => toasts.pause(false)}
            onFocus={() => toasts.pause(true)}
            onBlur={() => toasts.pause(false)}
          >
            <span className="min-w-0 flex-1 py-2 wrap-anywhere">{t.text}</span>
            {t.action ? (
              <button
                type="button"
                className={cn(
                  "min-h-hit shrink-0 rounded-pill px-3 font-bold underline underline-offset-3 focus-visible:-outline-offset-4 focus-visible:outline-(--bg)",
                  press,
                )}
                onClick={() => {
                  haptic("select")
                  t.action?.onClick()
                  toasts.close(t.id)
                }}
              >
                {t.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label={word("close")}
              className={cn(
                "flex h-hit w-hit shrink-0 items-center justify-center rounded-pill focus-visible:-outline-offset-4 focus-visible:outline-(--bg)",
                press,
              )}
              onClick={() => toasts.close(t.id)}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        ))}
      </div>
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
