// The notices on screen: a line each, with its buttons. Whoever draws them says where (./noticePlace.ts).
import { useEffect, useState, useSyncExternalStore } from "react"
import { haptic } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"
import { KeyboardRoom } from "./KeyboardRoom.tsx"
import { press } from "./press.ts"
import { useReader } from "./readerFocus" // no extension: the platform file wins
import { type ToastEntry, toasts } from "./toasts.ts"
import { word } from "./words.ts"

export const useNotices = () => useSyncExternalStore(toasts.subscribe, toasts.shown, toasts.shown)

/** One line and the gap to the next. */
export const NOTICE = 56

/** Drawn while empty too: a screen reader only reads out what comes into a region it knows. */
export function Notices({
  id,
  className,
  latest,
  minHeight,
  bottom,
}: {
  id?: string
  className: string
  latest?: boolean
  minHeight?: number
  bottom?: number
}) {
  const all = useNotices()
  // Little room (a phone on its side with the keyboard up): the last one, and the others when it has gone.
  const shown = latest ? all.slice(-1) : all
  // The one under the pointer, the one with the focus, and what TalkBack is on. Any of them stops the clock, and one
  // that goes no longer does.
  const [over, setOver] = useState(0)
  const [focus, setFocus] = useState(0)
  const reader = useReader(shown.length > 0)
  const reads = (t: ToastEntry) => reader !== null && [word("notices"), t.text, t.action?.label].includes(reader)
  const reached = shown.some((t) => t.id === over || t.id === focus || reads(t))
  useEffect(() => {
    if (!reached) return
    toasts.pause(true)
    return () => toasts.pause(false)
  }, [reached])
  return (
    <div
      id={id}
      data-over=""
      role="status"
      aria-live="polite"
      aria-label={word("notices")}
      className={cn("pointer-events-none flex animate-none! flex-col items-center justify-end gap-2", className)}
      style={{ ...(minHeight ? { minHeight } : {}), ...(bottom === undefined ? {} : { bottom }) }}
    >
      {shown.map((t) => (
        <div
          key={t.id}
          data-notice=""
          className="pointer-events-auto flex min-h-12 w-fit max-w-110 items-center gap-1 rounded-card bg-ink ps-4 pe-1 text-sub text-bg shadow-(--shadow)"
          onPointerEnter={() => setOver(t.id)}
          onPointerLeave={() => setOver(0)}
          onFocus={() => setFocus(t.id)}
          onBlur={() => setFocus(0)}
        >
          <span className="min-w-0 flex-1 py-2 wrap-anywhere">{t.text}</span>
          {t.action ? (
            <button
              type="button"
              className={cn(
                "flex min-h-hit shrink-0 items-center rounded-pill px-3 font-bold underline underline-offset-3 focus-visible:-outline-offset-4 focus-visible:outline-bg",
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
              "flex h-hit w-hit shrink-0 items-center justify-center rounded-pill focus-visible:-outline-offset-4 focus-visible:outline-bg",
              press,
            )}
            onClick={() => toasts.close(t.id)}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      ))}
      {/* Over the page they stand on the keyboard; what is open over it stands there itself. */}
      {bottom === undefined ? null : <KeyboardRoom />}
    </div>
  )
}
