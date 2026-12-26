// Native: swipe a message toward the start to reply (Telegram, WhatsApp), and keep swiping for more (Telegram's
// Multi-Action Swipe): past the reply mark a column of actions opens upward at the end edge; slide up to pick one,
// let go to run it. A haptic tick marks each step. A vertical move before the row takes the swipe stays with the
// list's scroll; the long-press menu offers every action without the gesture.
import { One } from "one"
import { Gestures, useGesture } from "one/gestures"
import { Values, useValue } from "one/values"
import { useRef, useState } from "react"
import { snappy, spring } from "../../motion/index.ts"
import { cn, Icon, type IconName } from "../../ui/index.ts"

export interface SwipeAction {
  readonly icon: IconName
  readonly label: string
  readonly run: () => void
}

/** Past this the release replies. */
const REPLY = 64
/** Past this the actions column opens. */
const MORE = 150
const MAX = 190
/** How far the finger moves up per action in the column. */
const STEP = 46

/** `onDoubleTap`: a double tap on the row reacts (Telegram, WhatsApp). */
export const useSwipeReply = (enabled: boolean, actions: ReadonlyArray<SwipeAction>, onDoubleTap?: () => void) => {
  const doubled = useRef(onDoubleTap)
  doubled.current = onDoubleTap
  const x = useValue(0)
  const stage = useRef<"none" | "reply" | "more">("none")
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(0)
  const pickedRef = useRef(0)
  const list = useRef(actions)
  list.current = actions
  const pan = Gestures.pan({
    enabled,
    // Only a leftward (toward-the-start) move takes the row; any vertical drift first hands it to the scroll.
    activeOffsetX: [-14, 9999],
    failOffsetY: [-12, 12],
    onChange: (e) => {
      const dx = Math.max(-MAX, Math.min(0, e.translation.x))
      // Each mark resists a little, so the finger feels where it counts.
      x.set(dx < -REPLY ? -REPLY + (dx + REPLY) * 0.7 : dx)
      const next = dx <= -MORE && list.current.length > 1 ? "more" : dx <= -REPLY ? "reply" : "none"
      if (next !== stage.current) {
        if (next !== "none") One.Haptics.impact(next === "more" ? "medium" : "light")
        stage.current = next
        setOpen(next === "more")
      }
      if (next === "more") {
        const i = Math.max(0, Math.min(list.current.length - 1, Math.round(-e.translation.y / STEP)))
        if (i !== pickedRef.current) {
          pickedRef.current = i
          setPicked(i)
          One.Haptics.selection()
        }
      }
    },
    onEnd: (e) => {
      const s = stage.current
      if (s === "reply") list.current[0]?.run()
      else if (s === "more") list.current[pickedRef.current]?.run()
      stage.current = "none"
      pickedRef.current = 0
      setPicked(0)
      setOpen(false)
      void spring(x, 0, snappy, e.velocity.x)
    },
  })
  const tap = Gestures.tap({
    enabled: enabled && onDoubleTap !== undefined,
    taps: 2,
    onEnd: (_, ok) => {
      if (!ok || !doubled.current) return
      One.Haptics.impact("light")
      doubled.current()
    },
  })
  const ref = useGesture(Gestures.simultaneous(pan, tap))
  const progress = Values.derive(() => Math.min(1, -x.get() / REPLY))
  const arrow = open ? (
    // The column grows upward from the finger (a list row can draw over the rows above it, not the ones below):
    // Reply at the bottom, the rest above it; the picked one is filled.
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -end-14 bottom-1/2 z-10 flex translate-y-6 flex-col-reverse gap-1 rounded-[22px] bg-[color-mix(in_srgb,var(--bg)_82%,transparent)] p-1 shadow-[var(--shadow)]"
    >
      {actions.map((a, i) => (
        <span
          key={a.label}
          className={cn(
            "flex h-10 w-10 items-center justify-center rounded-full transition-colors",
            i === picked ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "text-[var(--ink-2)]",
          )}
        >
          <Icon name={a.icon} size={18} />
        </span>
      ))}
    </span>
  ) : (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -end-10 top-1/2 -mt-4 flex h-8 w-8 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--bg)_70%,transparent)] text-[var(--ink-2)]"
      motion={{ opacity: progress, scale: progress }}
    >
      <Icon name="reply" size={17} />
    </span>
  )
  // `raised`: the row draws over its neighbours while the column is open.
  return { ref, motion: { translateX: x }, arrow, raised: open }
}
