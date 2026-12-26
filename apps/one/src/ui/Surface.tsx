// What every sheet, menu and dialog is made of: a scrim, and one box that is a bottom sheet with one pane, and with two
// a popover beside its opener or a card in the middle. The same box in every mode, so turning the phone keeps its content.
import { dirOf, locale } from "@nawah/ui/i18n"
import { One, useKeyboardValues, useWindowSize } from "one"
import * as UI from "one/ui"
import { useDerive, useValue, Values } from "one/values"
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { fadeMs } from "@nawah/ui/tokens"
import { smooth, snappy, spring, useReducedMotion, useRefs } from "../motion/index.ts"
import { enter, focused, useCovered } from "./behind" // no extension: the platform file wins
import { cn } from "./cn.ts"
import { pushDismiss } from "./dismiss.ts"
import { KeepLive } from "./KeepLive.tsx"
import { Layer } from "./Layer"
import { useMobile } from "../app/layout.ts"
import { type Anchor, anchorOf, liftTo, place, type Placed } from "./place.ts"
import { useSheetDrag } from "./sheetDrag.ts"
import { word } from "./words.ts"

export interface SurfaceProps {
  readonly open: boolean
  readonly onClose: () => void
  /** Its name for a screen reader. */
  readonly label: string
  readonly role?: "dialog" | "alertdialog" | undefined
  /** What it opens beside when there is room: an element or a ref (it also gets the focus back), or a press. None: the middle. */
  readonly anchor?: unknown
  /** With a press for an anchor: what was pressed, for the focus and for `lift`. */
  readonly opener?: unknown
  /** With one pane: what was pressed, drawn again where it is, sharp over the blurred page and clear of the sheet. */
  readonly lift?: ReactNode
  /** It has left the screen. */
  readonly onGone?: (() => void) | undefined
  readonly side?: "top" | "bottom" | undefined
  readonly align?: "start" | "center" | "end" | undefined
  /** With one pane, the whole screen: a page of its own (settings). */
  readonly full?: boolean | undefined
  /** Another key is another size: it is placed again. */
  readonly sizeKey?: string | undefined
  /** Sizes the box ("md:max-w-md"). */
  readonly className?: string | undefined
  /** Stays above the scrolling content; with a finger, the sheet is dragged by it. */
  readonly head?: ReactNode
  /** Stays under it. */
  readonly foot?: ReactNode
  readonly onKeyDown?: (e: { key: string; preventDefault: () => void }) => void
  readonly children?: ReactNode
}

const NATIVE = process.env.ONE_PLATFORM !== "web"
/** Out of sight, but with a size on native: a screen reader there passes over what has none. */
const CLOSE = NATIVE ? "absolute inset-x-0 top-0 h-2 overflow-hidden text-transparent" : "sr-only"

const isAnchor = (a: unknown): a is Anchor => typeof (a as Anchor | null)?.w === "number"
/** The element behind a ref; an element or a press as it is. */
const openerOf = (a: unknown) => (a !== null && typeof a === "object" && "current" in a ? a.current : a)

export function Surface(p: SurfaceProps) {
  const [shown, setShown] = useState(p.open)
  if (p.open && !shown) setShown(true)
  // On its way out it keeps what it showed: the screen has often cleared that already.
  const last = useRef(p)
  if (p.open) last.current = p
  // Asked before its content is drawn: a field in it may take the focus as it appears.
  const had = useRef<{ open: boolean; el: unknown }>({ open: false, el: null })
  if (p.open !== had.current.open) had.current = { open: p.open, el: p.open ? focused() : null }
  if (!shown) return null
  return (
    <Layer>
      <Open
        {...last.current}
        open={p.open}
        had={had.current.el}
        onGone={() => {
          setShown(false)
          p.onGone?.()
        }}
      />
    </Layer>
  )
}

function Open(p: SurfaceProps & { had: unknown; onGone: () => void }) {
  const win = useWindowSize()
  const reduced = useReducedMotion()
  const rtl = dirOf(locale()) === "rtl"
  const docked = useMobile()
  const slides = docked && !reduced
  const beside = !docked && p.anchor != null
  const lifts = docked && p.lift != null
  const opener = openerOf(p.opener ?? (isAnchor(p.anchor) ? null : p.anchor))

  const box = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const covered = useCovered(box)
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
  /** How far the pressed element has moved. */
  const rise = useValue(0)
  const [lifted, setLifted] = useState<(Anchor & { readonly maxHeight: number }) | null>(null)
  const scale = useDerive(() => 0.94 + 0.06 * grow.get(), [])
  /** Lighter behind a popover: the page it belongs to stays readable. */
  const dim = beside ? 0.4 : 1
  const scrim = useDerive(() => dim * alpha.get() * Math.max(0, 1 - y.get() / Math.max(1, height.current)), [dim])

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
      if (slides) void spring(y, 0, smooth)
      else {
        void spring(grow, 1, snappy)
        void alpha.setSource(Values.timing(1, { duration: fadeMs }))
      }
      return
    }
    const gone = (done: boolean) => done && live.current.onGone()
    if (slides) void spring(y, height.current, smooth, speed.current).then(gone)
    else void alpha.setSource(Values.timing(0, { duration: fadeMs })).then(gone)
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
    setPlaced(place(at, size, { w: win.width, h: win.height }, { rtl, side: p.side, align: p.align }))
  }, [beside, p.open, p.sizeKey, win.width, win.height])

  useLayoutEffect(() => {
    if (!lifts) return setLifted(null)
    const at = lifted ?? anchorOf(opener)
    const to = liftTo(at, win.height - height.current)
    setLifted({ ...at, maxHeight: to.maxHeight })
    void spring(rise, p.open ? to.top - at.y : 0, snappy)
  }, [lifts, p.open, p.sizeKey, win.height])

  useLayoutEffect(() => (p.open ? enter(box.current, opener, p.had) : undefined), [p.open])
  useEffect(() => (p.open ? pushDismiss(() => live.current.onClose()) : undefined), [p.open])

  const drag = useSheetDrag(y, {
    enabled: docked && !p.full && p.open,
    height: () => height.current,
    onRelease: (close, v) => {
      speed.current = close ? v : 0
      if (close) live.current.onClose()
      // Kept open (or its owner says no): it goes back up.
      setTimeout(() => live.current.open && void spring(y, 0, smooth, close ? 0 : v), close ? 32 : 0)
    },
  })

  const bodyRef = useRefs(body, drag.body)

  // Android shrinks the window itself; elsewhere the keyboard covers it, and the sheet stands on it.
  const keyboard = useKeyboardValues()
  const lift = useDerive(() => (process.env.ONE_PLATFORM === "android" ? 0 : keyboard.height.get()), [keyboard])
  const field = useRef<{ scrollIntoView?: (o: { block: "center" }) => unknown } | null>(null)
  useEffect(
    () => One.Keyboard.onEvent("keyboardDidShow", () => void field.current?.scrollIntoView?.({ block: "center" })),
    [],
  )

  return (
    <>
      <div
        aria-hidden="true"
        data-over=""
        className={cn("absolute inset-0 bg-scrim", lifts && "backdrop-blur-lg", !p.open && "pointer-events-none")}
        motion={{ opacity: scrim }}
        onClick={() => live.current.onClose()}
      >
        {/* Android has no backdrop filter. */}
        {lifts && NATIVE ? (
          <UI.Blur
            intensity={30}
            tint="dark"
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "none" }}
          />
        ) : null}
      </div>
      {lifts && lifted ? (
        <div
          aria-hidden="true"
          data-lifted=""
          className="pointer-events-none absolute overflow-hidden"
          style={{ left: lifted.x, top: lifted.y, width: lifted.w, maxHeight: lifted.maxHeight }}
          motion={{ translateY: rise, opacity: alpha }}
        >
          {p.lift}
        </div>
      ) : null}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center",
          docked ? "justify-end" : "justify-center",
          !docked && !beside && "p-3",
        )}
        motion={{ bottom: lift }}
      >
        {/* On its way out it holds nobody: what opens next has the keyboard. */}
        <UI.Focus.Scope contain={p.open} autoFocus={NATIVE} restore={NATIVE} className="contents">
          <div
            ref={box}
            tabIndex={-1}
            role={p.role ?? "dialog"}
            aria-modal
            {...(covered ? { inert: true } : {})}
            aria-label={p.label}
            data-surface={docked ? "sheet" : beside ? "popover" : "card"}
            onFocus={(e) => {
              field.current = e.target as never
            }}
            {...(p.onKeyDown ? { onKeyDownCapture: p.onKeyDown } : {})}
            motion={{ translateY: y, scale, opacity: alpha }}
            style={beside ? { position: "absolute", ...(placed ?? { left: 0, top: 0 }) } : {}}
            className={cn(
              "flex w-full animate-none! flex-col overflow-hidden bg-bg text-body text-ink shadow-(--shadow) outline-none",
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
                {/* A screen reader has no Escape and can't reach the scrim: without a Close of its own, this is it. */}
                <Grip {...(p.head == null ? { onClose: p.onClose } : {})} />
                {p.head}
              </div>
            ) : (
              p.head
            )}
            <div
              ref={bodyRef}
              // `flex-auto`, not `flex-1`: its basis is 0, and Android gives a sheet as tall as its content none.
              className={cn(
                "flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain",
                docked && p.foot == null && "pb-[env(safe-area-inset-bottom)]",
              )}
            >
              <KeepLive />
              {p.children}
            </div>
            {p.foot == null ? null : (
              <div className={cn("shrink-0", docked && "pb-[env(safe-area-inset-bottom)]")}>{p.foot}</div>
            )}
            {p.head == null && !docked ? (
              <button type="button" tabIndex={-1} className={CLOSE} onClick={p.onClose}>
                {word("close")}
              </button>
            ) : null}
          </div>
        </UI.Focus.Scope>
      </div>
    </>
  )
}

const Grip = ({ onClose }: { onClose?: () => void }) => {
  const bar = <span className="h-1 w-9 rounded-pill bg-rule-strong" />
  return onClose ? (
    <button
      type="button"
      tabIndex={-1}
      aria-label={word("close")}
      className="flex w-full justify-center pt-2 pb-1"
      onClick={onClose}
    >
      {bar}
    </button>
  ) : (
    <div aria-hidden="true" className="flex justify-center pt-2">
      {bar}
    </div>
  )
}
