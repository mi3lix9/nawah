// The day floating under the top bar while a list is scrolled: the day of the topmost message on screen. It fades out a
// moment after the scroll stops.
import { dayLabel } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { cn } from "../../ui/index.ts"
import { Pill } from "./message/lines.tsx"

const IDLE = 1200

/** A scroll moved the list: the topmost message's time, or nothing where its day is written already. */
export type ShowDay = (at: number | undefined) => void

export const DayFloat = ({ show, top }: { show: { current: ShowDay }; top: number }) => {
  const [label, setLabel] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    show.current = (at) => {
      if (at === undefined) return setShown(false)
      setLabel(dayLabel(at, Date.now()))
      setShown(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setShown(false), IDLE)
    }
    return () => clearTimeout(timer.current)
  }, [show])
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 z-10 flex justify-center transition-opacity duration-fade",
        shown && label ? "opacity-100" : "opacity-0",
      )}
      style={{ top: top + 4 }}
    >
      {label ? <Pill floats>{label}</Pill> : null}
    </div>
  )
}
