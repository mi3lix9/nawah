// The day floating under the top bar while a list scrolls: the day of the topmost message on screen. It fades out a moment
// after the scroll stops.
import { dayLabel } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { cn } from "../../ui/index.ts"
import { Pill } from "./message/lines.tsx"

const IDLE = 1200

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
    timer.current = setTimeout(() => setShown(false), IDLE)
  }
  return { label, shown, show }
}

export const DayFloat = ({ label, shown, top }: { label: string | null; shown: boolean; top: number }) => (
  <div
    aria-hidden="true"
    className={cn(
      "pointer-events-none absolute inset-x-0 z-10 flex justify-center transition-opacity duration-fade",
      shown && label ? "opacity-100" : "opacity-0",
    )}
    style={{ top: top + 4 }}
  >
    {label ? <Pill>{label}</Pill> : null}
  </div>
)
