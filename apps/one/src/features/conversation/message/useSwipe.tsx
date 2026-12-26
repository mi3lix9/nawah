// Swipe a message toward its start to reply (Telegram, WhatsApp), and keep swiping for more: past the reply mark a column
// of actions opens upward at the end edge; slide up to pick one, let go to run it. With a finger, on every platform; the
// message's menu has the same actions. A vertical move stays with the list.
import { dirOf, locale } from "@nawah/ui/i18n"
import { useGesture } from "one/gestures"
import { useDerive, useValue } from "one/values"
import { useRef, useState } from "react"
import { byMouse, haptic, snappy, spring, useDrag } from "../../../motion/index.ts"
import { cn, Icon, type IconName } from "../../../ui/index.ts"

export interface SwipeAction {
  readonly icon: IconName
  readonly label: string
  readonly run: () => void
}

/** Past this, letting go replies. */
const REPLY = 64
/** Past this, the other actions open. */
const MORE = 140
const MAX = 180
/** How far the finger goes up for each of them. */
const STEP = 46

export const useSwipe = (enabled: boolean, actions: ReadonlyArray<SwipeAction>) => {
  const rtl = dirOf(locale()) === "rtl"
  /** How far toward the start, always positive. */
  const pull = (at: number) => (rtl ? at : -at)
  const x = useValue(0)
  const stage = useRef<"none" | "reply" | "more">("none")
  const picked = useRef(0)
  const [column, setColumn] = useState<number | null>(null)
  /** Only a row that moves has a transform: one on every row costs the browser a layer each, on every frame of a scroll. */
  const [moving, setMoving] = useState(false)
  const drag = useDrag({
    value: x,
    axis: "x",
    enabled,
    ignore: byMouse,
    activeOffsetX: rtl ? [-9999, 14] : [-14, 9999],
    failOffsetY: [-12, 12],
    limit: (at) => {
      const by = Math.max(0, Math.min(MAX, pull(at)))
      return rtl ? by : -by
    },
    onMove: (at, e) => {
      const by = pull(at)
      if (!moving) setMoving(true)
      const next = by >= MORE && actions.length > 1 ? "more" : by >= REPLY ? "reply" : "none"
      const index =
        next === "more" ? Math.max(0, Math.min(actions.length - 1, Math.round(-e.translation.y / STEP))) : 0
      if (next === stage.current && index === picked.current) return
      if (next !== "none") haptic("select")
      stage.current = next
      picked.current = index
      setColumn(next === "more" ? index : null)
    },
    onRelease: ({ velocity, dragged }) => {
      if (dragged && stage.current !== "none") actions[picked.current]?.run()
      stage.current = "none"
      picked.current = 0
      setColumn(null)
      void spring(x, 0, snappy, velocity).then((rested) => rested && setMoving(false))
    },
  })
  const ref = useGesture(drag)
  const shown = useDerive(() => Math.min(1, pull(x.get()) / REPLY), [rtl])
  const mark = !moving ? null : column === null ? (
      <span
        aria-hidden="true"
        className="talk-pill pointer-events-none absolute -end-12 top-1/2 -mt-4.5 flex h-9 w-9 items-center justify-center rounded-pill text-ink-2"
        motion={{ opacity: shown, scale: shown }}
      >
        <Icon name="reply" size={18} />
      </span>
    ) : (
      // It grows upward from the finger: a row draws over the rows before it, not the ones after.
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -end-16 bottom-1/2 z-10 flex translate-y-6 flex-col-reverse gap-1 rounded-card bg-bg p-1 shadow-(--shadow)"
      >
        {actions.map((a, i) => (
          <span
            key={a.label}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-pill",
              i === column ? "bg-accent text-accent-ink" : "text-ink-2",
            )}
          >
            <Icon name={a.icon} size={20} />
          </span>
        ))}
      </span>
    )
  return { ref, motion: moving ? { translateX: x } : undefined, mark, raised: column !== null }
}
