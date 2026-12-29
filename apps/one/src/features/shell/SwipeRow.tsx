// A finger's swipe on a chat acts on that chat: toward the end marks it read, toward the start uncovers Pin and Mute.
// Extras only: its menu and "Select chats" have all three.
import { useGesture } from "one/gestures"
import { useValue } from "one/values"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { dir } from "../../app/appearance.ts"
import { byMouse, haptic, snappy, spring, useDrag } from "../../motion/index.ts"
import { cn, Icon, type IconName } from "../../ui/index.ts"

import { OPEN, READ, swipeEnd, swipeTo } from "./swipe.ts"

export interface SwipeAction {
  readonly label: string
  readonly icon: IconName
  readonly run: () => void
}

const SIGN = dir === "rtl" ? -1 : 1

/** Only one row stands open: the next touch anywhere else closes it. */
let closeOpen: (() => void) | null = null
export const closeSwiped = () => closeOpen?.()

export const SwipeRow = ({
  read,
  actions,
  enabled,
  children,
}: {
  read: SwipeAction | null
  actions: ReadonlyArray<SwipeAction>
  enabled: boolean
  children: ReactNode
}) => {
  const x = useValue(0)
  const [side, setSide] = useState<"read" | "acts" | null>(null)
  const [past, setPast] = useState(false)
  const open = useRef(false)
  const swiped = useRef(0)
  /** Once it is read there is nothing left to read, but the row is still on its way back over the mark. */
  const mark = useRef(read)
  if (read) mark.current = read
  const shut = (velocity?: number) => {
    open.current = false
    if (closeOpen === shut) closeOpen = null
    void spring(x, 0, snappy, velocity).then((done) => {
      if (!done) return
      setSide(null)
      setPast(false)
    })
  }
  const live = useRef(shut)
  live.current = shut
  useEffect(
    () => () => {
      if (closeOpen === live.current) closeOpen = null
    },
    [],
  )
  const ref = useGesture(
    useDrag({
      value: x,
      axis: "x",
      enabled,
      activeOffsetX: [-12, 12],
      failOffsetY: [-10, 10],
      ignore: byMouse,
      limit: (at) => swipeTo(at * SIGN, read !== null) * SIGN,
      onMove: (at) => {
        const along = at * SIGN
        if (closeOpen && closeOpen !== live.current) closeOpen()
        setSide(along > 0 ? "read" : along < 0 ? "acts" : null)
        const now = along >= READ
        if (now !== past) {
          setPast(now)
          if (now) haptic("select")
        }
      },
      onRelease: ({ at, velocity, dragged }) => {
        swiped.current = Date.now()
        const to = dragged ? swipeEnd(at * SIGN, velocity * SIGN) : open.current ? "open" : "shut"
        if (to !== "read") setPast(false)
        if (to === "open") {
          open.current = true
          closeOpen = live.current
          return void spring(x, -OPEN * SIGN, snappy, velocity)
        }
        shut(velocity)
        if (to === "read") read?.run()
      },
    }),
  )
  // Android keeps the box on the strip of photos too: with another tree every chat was built anew as the window unfolds.
  if (!enabled && process.env.ONE_PLATFORM !== "android") return <>{children}</>
  return (
    <div ref={ref} className="relative overflow-clip" style={{ touchAction: "pan-y" }}>
      {side === "read" && mark.current ? (
        <div
          aria-hidden="true"
          className={cn(
            "absolute inset-y-0.5 start-0 flex w-24 flex-col items-center justify-center gap-0.5 rounded-control text-tiny font-semibold",
            past ? "bg-accent text-accent-ink" : "bg-field text-ink",
          )}
        >
          <Icon name={mark.current.icon} size={20} />
          {mark.current.label}
        </div>
      ) : null}
      {side === "acts" ? (
        <div
          className="absolute inset-y-0.5 end-0 flex gap-0.5 overflow-hidden rounded-control"
          style={{ width: OPEN }}
        >
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              className="flex flex-1 flex-col items-center justify-center gap-0.5 bg-field text-tiny font-semibold text-ink"
              onClick={() => {
                shut()
                a.run()
              }}
            >
              <Icon name={a.icon} size={20} />
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
      <div
        motion={{ translateX: x }}
        onClickCapture={(e) => {
          // The press that ends a swipe, or closes an open row, opens no chat.
          if (!open.current && Date.now() - swiped.current > 60) return
          e.preventDefault()
          e.stopPropagation()
          if (open.current) shut()
        }}
      >
        {children}
      </div>
    </div>
  )
}
