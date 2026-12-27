// What comes and goes where it stands: it grows and fades in on the app's quick spring, and out the same way. Nothing around
// it is laid out for a frame of that: its place is there at once, and kept until it has gone.
import { fadeMs } from "@nawah/ui/tokens"
import { useDerive, useValue, Values } from "one/values"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { atRest } from "../motion/atRest.ts"
import { reducedMotion, snappy, spring } from "../motion/index.ts"
import { cn } from "./cn.ts"

export interface AppearProps {
  readonly shown: boolean
  /** It is drawn for the first time because it has just come: without this, what is there with the screen stands still. */
  readonly fresh?: boolean
  /** How small it starts, and how far from its place (up is less than 0). */
  readonly scale?: number
  readonly y?: number
  readonly className?: string | undefined
  readonly children: ReactNode
}

export function Appear({ shown, fresh = false, scale = 0.5, y = 0, className, children }: AppearProps) {
  const [arrives] = useState(shown && fresh)
  /** 0: gone, 1: there. */
  const there = useValue(shown && !arrives ? 1 : 0)
  const still = useRef(false)
  const size = useDerive(() => (still.current ? 1 : scale + (1 - scale) * there.get()), [scale])
  const off = useDerive(() => (still.current ? 0 : y * (1 - there.get())), [y])
  const alpha = useDerive(() => Math.min(1, Math.max(0, there.get())), [])
  const [drawn, setDrawn] = useState(shown)
  const [moving, setMoving] = useState(arrives)
  if (shown && !drawn) setDrawn(true)
  // On its way out it says what it said.
  const last = useRef(children)
  if (shown) last.current = children
  useLayoutEffect(() => {
    const to = shown ? 1 : 0
    if (there.get() === to && there.velocity() === 0) return
    still.current = reducedMotion()
    setMoving(true)
    // Reduced motion: a fade in its place.
    const done = still.current ? there.setSource(Values.timing(to, { duration: fadeMs })) : spring(there, to, snappy)
    void done.then((landed) => {
      if (!landed) return
      setMoving(false)
      if (!shown) setDrawn(false)
    })
  }, [shown])
  if (!drawn) return null
  return (
    <span
      className={cn("inline-flex", className, !moving && atRest)}
      motion={{ scale: size, translateY: off, opacity: alpha }}
      {...(shown ? {} : { "aria-hidden": true as const, inert: true, "data-leaving": "" })}
    >
      {last.current}
    </span>
  )
}
