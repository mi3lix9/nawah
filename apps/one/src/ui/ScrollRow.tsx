import type { JSX } from "one/jsx"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { reducedMotion, useRefs } from "../motion/index.ts"
import { cn } from "./cn.ts"
import { Icon } from "./Icon.tsx"
import { KeepLive } from "./KeepLive.tsx"

const web = process.env.ONE_PLATFORM === "web"
const noRef = () => {}
/** What an arrow takes at the edge. */
const ARROW = 40

/** Things side by side that may be more than fit: a finger swipes them, a mouse has an arrow at the edge there is more. */
export const ScrollRow = ({
  className,
  children,
  ref,
  style,
  ...a11y
}: {
  className?: string
  children: ReactNode
  /** The scrolling row itself, for a gesture or a look into it. */
  ref?: Parameters<typeof useRefs>[0]
  style?: JSX.IntrinsicElements["div"]["style"]
  role?: "group" | "list"
  "aria-label"?: string
}) => {
  const row = useRef<HTMLDivElement>(null)
  const both = useRefs(row, ref ?? noRef)
  const [more, setMore] = useState({ left: false, right: false })
  const read = () => {
    const el = row.current
    if (!web || !el) return
    // Right to left it counts down from 0.
    const at = Math.abs(el.scrollLeft)
    const rest = el.scrollWidth - el.clientWidth - at
    const rtl = getComputedStyle(el).direction === "rtl"
    const next = { left: rtl ? rest > 4 : at > 4, right: rtl ? at > 4 : rest > 4 }
    setMore((was) => (was.left === next.left && was.right === next.right ? was : next))
  }
  // Every draw may change how wide its things are together. Asked right here, the browser would lay out the whole page in the
  // middle of a draw; an observer begins by saying what it sees, once the page is laid out anyway.
  useLayoutEffect(() => {
    if (!web || !row.current) return
    const seen = new ResizeObserver(read)
    seen.observe(row.current)
    return () => seen.disconnect()
  })
  /** The chosen one, once it is another: it comes into sight, clear of the arrows. */
  const chosen = useRef<Element | null>(null)
  useLayoutEffect(() => {
    const el = row.current
    if (!web || !el) return
    const on = el.querySelector("[aria-pressed=true]")
    if (on === chosen.current) return
    chosen.current = on
    if (!on) return
    const at = on.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    if (at.left < box.left + ARROW) el.scrollLeft += at.left - box.left - ARROW
    else if (at.right > box.right - ARROW) el.scrollLeft += at.right - box.right + ARROW
  })
  const go = (by: 1 | -1) => {
    const el = row.current
    el?.scrollBy({ left: by * el.clientWidth * 0.7, behavior: reducedMotion() ? "auto" : "smooth" })
  }
  const arrow = (side: "left" | "right") =>
    more[side] ? (
      // The keyboard goes through the things themselves, which come into view.
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className={cn(
          "absolute top-1/2 -mt-4 hidden h-8 w-8 items-center justify-center rounded-pill bg-bg text-ink shadow-(--shadow) [@media(hover:hover)]:flex",
          side === "left" ? "left-1" : "right-1",
        )}
        onClick={() => go(side === "left" ? -1 : 1)}
      >
        <Icon name={side === "left" ? "chevronLeft" : "chevronRight"} size={18} />
      </button>
    ) : null
  return (
    <div className="relative min-w-0 flex-1">
      <div
        ref={both}
        {...a11y}
        className={cn("flex overflow-x-auto [scrollbar-width:none]", className)}
        style={style}
        onScroll={read}
      >
        {/* Without it One draws the row itself, on the UI thread, in every frame of whatever moves: also under another page. */}
        <KeepLive />
        {children}
      </div>
      {arrow("left")}
      {arrow("right")}
    </div>
  )
}
