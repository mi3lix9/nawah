// Swipe a message toward its start to reply (Telegram, WhatsApp), and keep swiping for more: past the reply mark a column
// of actions opens upward at the end edge; slide up to pick one, let go to run it. With a finger, on every platform; the
// message's menu has the same actions. A vertical move stays with the list.
import { dirOf, locale } from "@nawah/ui/i18n"
import { useGesture } from "one/gestures"
import { useDerive, useValue, type Value } from "one/values"
import { useRef, useState } from "react"
import { byMouse, haptic, snappy, spring, useDrag, useRefs } from "../../../motion/index.ts"
import { cn, Icon, type IconName } from "../../../ui/index.ts"
import { atRest } from "../../../motion/atRest.ts"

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

/** Natively a row at rest has no mark: it is built with the first swipe, not for every message that scrolls in. On the web it is
 *  there and hidden (app.css). */
const REST = process.env.ONE_PLATFORM === "web" ? null : undefined

/** The reply arrow, or the column of actions with the picked one filled. Its state is its own: drawing the row again under
 *  the finger would end the drag. */
const Mark = ({
  actions,
  shown,
  show,
}: {
  actions: ReadonlyArray<SwipeAction>
  shown: Value<number>
  show: { current: (column: number | null | undefined) => void }
}) => {
  const [column, setColumn] = useState<number | null | undefined>(REST)
  show.current = setColumn
  if (column === undefined) return null
  return column === null ? (
    <span
      aria-hidden="true"
      data-swipe-mark=""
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
}

export const useSwipe = (enabled: boolean, actions: ReadonlyArray<SwipeAction>) => {
  const rtl = dirOf(locale()) === "rtl"
  /** How far toward the start, always positive. */
  const pull = (at: number) => (rtl ? at : -at)
  const x = useValue(0)
  const stage = useRef<"none" | "reply" | "more">("none")
  const picked = useRef(0)
  const show = useRef<(column: number | null | undefined) => void>(() => {})
  const marked = useRef(false)
  const row = useRef<HTMLElement | null>(null)
  /** By hand, for the same reason as the mark's state. */
  const move = (on: boolean) => {
    const el = row.current as { classList?: { toggle: (name: string, on: boolean) => void } } | null
    if (atRest) el?.classList?.toggle(atRest, !on)
  }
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
      move(true)
      if (!marked.current) show.current(null)
      marked.current = true
      const next = by >= MORE && actions.length > 1 ? "more" : by >= REPLY ? "reply" : "none"
      const index = next === "more" ? Math.max(0, Math.min(actions.length - 1, Math.round(-e.translation.y / STEP))) : 0
      if (next === stage.current && index === picked.current) return
      if (next !== "none") haptic("select")
      stage.current = next
      picked.current = index
      show.current(next === "more" ? index : null)
    },
    onRelease: ({ velocity, dragged }) => {
      if (dragged && stage.current !== "none") actions[picked.current]?.run()
      stage.current = "none"
      picked.current = 0
      show.current(null)
      void spring(x, 0, snappy, velocity).then((rested) => {
        if (!rested) return
        move(false)
        marked.current = false
        show.current(REST)
      })
    },
  })
  const ref = useRefs(row, useGesture(drag))
  const shown = useDerive(() => Math.min(1, pull(x.get()) / REPLY), [rtl])
  return {
    ref,
    motion: { translateX: x },
    still: atRest,
    mark: enabled ? <Mark actions={actions} shown={shown} show={show} /> : null,
  }
}
