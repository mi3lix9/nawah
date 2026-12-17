import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"

/** Which way a finger swiped, in reading order: toward the line's start (left in English) or its end. */
export type SwipeEvent = { readonly _tag: "start" } | { readonly _tag: "end" }

const LOCK = 10
const EDGE = 24

/** Safari on iOS, outside an installed app, owns the edge swipe: it goes back in history itself. */
const systemBack = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) && (navigator as { standalone?: boolean }).standalone !== true

/** Whether the touch began on something between `target` and `node` that scrolls sideways (a code block, a table). */
const scrollsSideways = (target: EventTarget | null, node: HTMLElement) => {
  for (let el = target instanceof Element ? target : null; el && el !== node; el = el.parentElement) {
    const x = getComputedStyle(el).overflowX
    if ((x === "auto" || x === "scroll") && el.scrollWidth > el.clientWidth) return true
  }
  return false
}

/**
 * A touch swipe across `node` (Telegram / iOS): the element follows the finger along the inline axis, and a
 * release past `threshold` px reports the direction. A vertical move first leaves the scroll to the page, so lists
 * still scroll. `edge` takes only swipes that begin within 24px of the start edge (iOS's back swipe).
 * Mouse and pen are ignored: desktop has right click and the hover bar.
 */
export const Swipe = Mount.makeStream(
  "Swipe",
  {
    args: {
      toStart: Schema.Boolean,
      toEnd: Schema.Boolean,
      edge: Schema.Boolean,
      threshold: Schema.Number,
    },
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<SwipeEvent>(
      Effect.fnUntraced(function* (queue) {
        let current = args
        let start: { x: number; y: number } | null = null
        let locked = false
        let dx = 0
        let armed = false
        const rtl = () => getComputedStyle(node).direction === "rtl"
        const reset = () => {
          node.style.transition = "transform 160ms ease-out"
          node.style.transform = ""
          start = null
          locked = false
          dx = 0
          armed = false
        }
        const onStart = (e: TouchEvent) => {
          const t = e.touches[0]
          if (e.touches.length !== 1 || !t) return reset()
          if (current.edge && (systemBack() || (rtl() ? innerWidth - t.clientX : t.clientX) > EDGE)) return
          if (scrollsSideways(e.target, node)) return
          start = { x: t.clientX, y: t.clientY }
        }
        const onMove = (e: TouchEvent) => {
          const t = e.touches[0]
          if (!start || !t) return
          const mx = t.clientX - start.x
          const my = t.clientY - start.y
          if (!locked) {
            if (Math.abs(my) > LOCK && Math.abs(my) > Math.abs(mx)) return reset()
            if (Math.abs(mx) < LOCK || Math.abs(mx) < Math.abs(my) * 1.5) return
            locked = true
          }
          // In reading order: positive is toward the line's end.
          const along = rtl() ? -mx : mx
          const allowed = along > 0 ? current.toEnd : current.toStart
          dx = allowed ? along : 0
          e.preventDefault()
          // A short tick as it passes the threshold, where the phone supports it.
          const past = Math.abs(dx) >= current.threshold
          if (past !== armed) {
            armed = past
            if (past) navigator.vibrate?.(8)
          }
          // Past the threshold it resists, so the finger feels where it counts.
          const shown =
            Math.sign(dx) * Math.min(Math.abs(dx), current.threshold + (Math.abs(dx) - current.threshold) / 4)
          node.style.transition = "none"
          node.style.transform = `translateX(${rtl() ? -shown : shown}px)`
        }
        const onEnd = () => {
          if (locked && Math.abs(dx) >= current.threshold) Queue.offerUnsafe(queue, { _tag: dx > 0 ? "end" : "start" })
          if (start) reset()
        }
        // The browser pans only vertically here, so it never claims a sideways drag before the lock.
        node.style.touchAction = "pan-y pinch-zoom"
        // Capture: a long-press target inside (the kit's context trigger) keeps its touches to itself.
        node.addEventListener("touchstart", onStart, { passive: true, capture: true })
        node.addEventListener("touchmove", onMove, { passive: false, capture: true })
        node.addEventListener("touchend", onEnd, { capture: true })
        node.addEventListener("touchcancel", reset, { capture: true })
        // A long press opened the menu: the rest of that touch belongs to it.
        node.addEventListener("contextmenu", reset, { capture: true })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            node.removeEventListener("touchstart", onStart, { capture: true })
            node.removeEventListener("touchmove", onMove, { capture: true })
            node.removeEventListener("touchend", onEnd, { capture: true })
            node.removeEventListener("touchcancel", reset, { capture: true })
            node.removeEventListener("contextmenu", reset, { capture: true })
          }),
        )
        yield* Stream.runForEach(changes, (next) => Effect.sync(() => void (current = next)))
      }),
    ),
)
