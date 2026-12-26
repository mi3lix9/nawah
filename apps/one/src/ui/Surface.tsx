// What every sheet, menu and dialog is made of: a scrim, and one box that is a bottom sheet with one pane, and with two
// a popover beside its opener or a card in the middle. The same box in every mode, so turning the phone keeps its content.
import { dirOf, locale } from "@nawah/ui/i18n"
import { One, useKeyboardValues, useReducedMotion, useWindowSize } from "one"
import type { CSSProperties } from "one/jsx"
import * as UI from "one/ui"
import { useDerive, useValue, Values } from "one/values"
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { spring } from "../motion/index.ts"
import { enter } from "./behind" // no extension: the platform file wins
import { cn } from "./cn.ts"
import { pushDismiss } from "./dismiss.ts"
import { Layer } from "./Layer.tsx"
import { twoPanes } from "./panes.ts"
import { type Anchor, anchorOf, place, type Placed } from "./place.ts"
import { useDrag } from "./useDrag.ts"

export interface SurfaceProps {
  readonly open: boolean
  readonly onClose: () => void
  /** Its name for a screen reader. */
  readonly label: string
  /** `menu`: its content is a `role="menu"` with a name of its own, so the box has neither. */
  readonly role?: "dialog" | "alertdialog" | "menu"
  /** What it opens beside when there is room: an element or a ref (it also gets the focus back), or a press. None: the middle. */
  readonly anchor?: unknown
  readonly side?: "top" | "bottom"
  readonly align?: "start" | "center" | "end"
  /** With one pane, the whole screen: a page of its own (settings). */
  readonly full?: boolean
  /** Another key is another size: it is placed again. */
  readonly sizeKey?: string
  /** Sizes the box ("md:max-w-md"). */
  readonly className?: string
  /** Stays above the scrolling content; with a finger, the sheet is dragged by it. */
  readonly head?: ReactNode
  /** Stays under it. */
  readonly foot?: ReactNode
  readonly onKeyDown?: (e: { key: string; preventDefault: () => void }) => void
  readonly children?: ReactNode
}

const isAnchor = (a: unknown): a is Anchor => typeof (a as Anchor | null)?.w === "number"
/** The element behind a ref; an element or a press as it is. */
const openerOf = (a: unknown) => (a !== null && typeof a === "object" && "current" in a ? a.current : a)
const FADE = 120

export function Surface(p: SurfaceProps) {
  const [shown, setShown] = useState(p.open)
  if (p.open && !shown) setShown(true)
  // On its way out it keeps what it showed: the screen has often cleared that already.
  const last = useRef(p)
  if (p.open) last.current = p
  if (!shown) return null
  return (
    <Layer>
      <Open {...last.current} open={p.open} onGone={() => setShown(false)} />
    </Layer>
  )
}

function Open(p: SurfaceProps & { onGone: () => void }) {
  const win = useWindowSize()
  const reduced = useReducedMotion()
  const rtl = dirOf(locale()) === "rtl"
  const docked = !twoPanes(win.width, win.height)
  const slides = docked && !reduced
  const beside = !docked && p.anchor != null

  const box = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement | null>(null)
  const height = useRef(win.height)
  const speed = useRef(0)
  const live = useRef(p)
  live.current = p
  const [placed, setPlaced] = useState<Placed | null>(null)

  /** How far down a sheet still is. */
  const y = useValue(0)
  /** 0 to 1: how far a card or popover has grown. */
  const grow = useValue(1)
  const alpha = useValue(0)
  const scale = useDerive(() => 0.94 + 0.06 * grow.get(), [])
  const scrim = useDerive(() => alpha.get() * Math.max(0, 1 - y.get() / Math.max(1, height.current)), [])

  // In and out, always from where it is: opened again on its way out, it turns round.
  const started = useRef(false)
  useLayoutEffect(() => {
    const first = !started.current
    started.current = true
    if (p.open) {
      if (first) {
        height.current = anchorOf(box.current).h || win.height
        if (slides) {
          y.set(height.current)
          alpha.set(1)
        } else if (!reduced) grow.set(0)
      }
      if (slides) void spring(y, 0, "smooth")
      else {
        void spring(grow, 1, "snappy")
        void alpha.setSource(Values.timing(1, { duration: FADE }))
      }
      return
    }
    const gone = (done: boolean) => done && live.current.onGone()
    if (slides) void spring(y, height.current, "smooth", speed.current).then(gone)
    else void alpha.setSource(Values.timing(0, { duration: FADE })).then(gone)
  }, [p.open])

  // A resize or a fold can turn it into the other kind while it is open.
  useLayoutEffect(() => {
    if (p.open && !slides) y.set(0)
    if (p.open) height.current = anchorOf(box.current).h || win.height
  }, [slides, p.sizeKey, p.open])

  useLayoutEffect(() => {
    if (!beside || !p.open) return setPlaced(null)
    const at = isAnchor(p.anchor) ? p.anchor : anchorOf(openerOf(p.anchor))
    const el = anchorOf(box.current)
    const inner = body.current
    // Its own size: neither the scale it is growing through nor what it was cut to last time.
    const size = {
      w: el.w / scale.get(),
      h: el.h / scale.get() + (inner ? inner.scrollHeight - inner.clientHeight : 0),
    }
    setPlaced(place(at, size, { w: win.width, h: win.height }, { rtl, ...pick(p) }))
  }, [beside, p.open, p.sizeKey, win.width, win.height])

  useLayoutEffect(
    () => (p.open ? enter(box.current, isAnchor(p.anchor) ? undefined : openerOf(p.anchor)) : undefined),
    [p.open],
  )
  useEffect(() => (p.open ? pushDismiss(() => live.current.onClose()) : undefined), [p.open])

  const drag = useDrag(y, {
    enabled: docked && !p.full && p.open,
    height: () => height.current,
    onRelease: (close, v) => {
      speed.current = v
      if (close) live.current.onClose()
      // Kept open (or its owner says no): it goes back up.
      setTimeout(() => live.current.open && void spring(y, 0, "smooth", close ? 0 : v), close ? 32 : 0)
    },
  })

  // Android shrinks the window itself; elsewhere the keyboard covers it, and the sheet stands on it.
  const keyboard = useKeyboardValues()
  const lift = useDerive(() => (process.env.ONE_PLATFORM === "android" ? 0 : keyboard.height.get()), [keyboard])
  const field = useRef<{ scrollIntoView?: (o: { block: "center" }) => unknown } | null>(null)
  useEffect(
    () => One.Keyboard.onEvent("keyboardDidShow", () => void field.current?.scrollIntoView?.({ block: "center" })),
    [],
  )

  const place_: CSSProperties = beside
    ? placed
      ? { position: "absolute", ...placed }
      : { position: "absolute", left: 0, top: 0 }
    : {}
  return (
    <>
      <div
        aria-hidden="true"
        data-over=""
        // Lighter behind a popover: the page it belongs to stays readable.
        className={cn("absolute inset-0", beside && "opacity-40", !p.open && "pointer-events-none")}
        onClick={() => live.current.onClose()}
      >
        <div className="absolute inset-0 bg-(--scrim)" motion={{ opacity: scrim }} />
      </div>
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center",
          docked ? "justify-end" : "justify-center",
          !docked && !beside && "p-3",
        )}
        motion={{ bottom: lift }}
      >
        <UI.Focus.Scope contain restore={process.env.ONE_PLATFORM !== "web"} className="contents">
        <div
          ref={box}
          tabIndex={-1}
          {...(p.role === "menu"
            ? {}
            : { role: p.role ?? ("dialog" as const), "aria-modal": true, "aria-label": p.label })}
          data-surface={docked ? "sheet" : beside ? "popover" : "card"}
          onFocus={(e) => {
            field.current = e.target as never
          }}
          {...(p.onKeyDown ? { onKeyDownCapture: p.onKeyDown } : {})}
          motion={{ translateY: y, scale, opacity: alpha }}
          style={place_}
          className={cn(
            "flex w-full animate-none! flex-col overflow-hidden bg-(--bg) text-body text-(--ink) shadow-(--shadow) outline-none",
            p.open ? "pointer-events-auto" : "pointer-events-none",
            docked
              ? p.full
                ? "h-full pt-[env(safe-area-inset-top)]"
                : "max-h-[90%] max-w-column rounded-t-sheet"
              : beside
                ? "w-95 max-w-[calc(100%-24px)] rounded-card"
                : "max-h-full max-w-140 rounded-card",
            p.className,
          )}
        >
          {docked && !p.full ? (
            <div ref={drag.bar as never} className="shrink-0 cursor-grab touch-none select-none">
              <div aria-hidden="true" className="flex justify-center pt-2 pb-2">
                <span className="h-1 w-9 rounded-pill bg-(--rule-strong)" />
              </div>
              {p.head}
            </div>
          ) : (
            p.head
          )}
          <div
            ref={(el: HTMLDivElement | null) => {
              body.current = el
              return drag.body(el)
            }}
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain",
              docked && p.foot == null && "pb-[env(safe-area-inset-bottom)]",
            )}
          >
            {p.children}
          </div>
          {p.foot == null ? null : (
            <div className={cn("shrink-0", docked && "pb-[env(safe-area-inset-bottom)]")}>{p.foot}</div>
          )}
        </div>
        </UI.Focus.Scope>
      </div>
    </>
  )
}

const pick = (p: SurfaceProps) => ({
  ...(p.side ? { side: p.side } : {}),
  ...(p.align ? { align: p.align } : {}),
})
