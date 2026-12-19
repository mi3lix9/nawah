// The day floating at the top of a message list while it scrolls (Telegram): the day of the topmost message on screen,
// fading out a moment after the scroll stops. The list has no day dividers; this is how people find a date.
import { dayLabel } from "@nawah/client"
import { type Ref, useEffect, useRef, useState } from "react"
import { cn } from "../../ui/index.ts"
import { DayChip } from "./message/parts.tsx"

const IDLE_MS = 1200

export const useFloatingDay = () => {
  const [label, setLabel] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  /** A scroll moved the list: `at` is the topmost message's time. */
  const show = (at: number | undefined) => {
    if (at === undefined) return
    setLabel(dayLabel(at, Date.now()))
    setShown(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setShown(false), IDLE_MS)
  }
  return { label, shown, show }
}

export const DayFloat = (o: { label: string | null; shown: boolean; ref?: Ref<HTMLDivElement> }) => (
  <div
    ref={o.ref}
    aria-hidden
    className={cn(
      "day-float pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center transition-opacity duration-300",
      o.shown && o.label ? "opacity-100" : "opacity-0",
    )}
  >
    {o.label ? <DayChip label={o.label} /> : null}
  </div>
)
