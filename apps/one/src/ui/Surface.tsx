// What every sheet, menu and dialog is made of: a scrim, and one box that is a bottom sheet with one pane, and with two
// a popover beside its opener or a card in the middle. The same box in every mode, so turning the phone keeps its content.
import { dirOf, locale } from "@nawah/ui/i18n"
import { One, useKeyboardValues, useSafeAreaInsets, useWindowSize } from "one"
import * as UI from "one/ui"
import { useDerive, useValue, Values } from "one/values"
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { fadeMs } from "@nawah/ui/tokens"
import { smooth, snappy, spring, useReducedMotion, useRefs } from "../motion/index.ts"
import { enter, focused, useCovered } from "./behind" // no extension: the platform file wins
import { cn } from "./cn.ts"
import { pushDismiss } from "./dismiss.ts"
import { KeepLive } from "./KeepLive.tsx"
import { useKeyboardUp } from "./keyboardUp.ts"
import { Layer } from "./Layer"
import { useMobile } from "../app/layout.ts"
import { useNoticePlace } from "./noticePlace.ts"
import { NOTICE, Notices, useNotices } from "./Notices.tsx"
import { outOfReach, OWN_VIEW } from "./outOfReach.ts"
import { type Anchor, anchorOf, liftTo, place, type Placed } from "./place.ts"
import { useSheetDrag } from "./sheetDrag.ts"
import { useKeyScroll } from "./useKeyScroll.ts"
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
  /** True: what was lifted is drawn over its place, which may be empty now. False: it is back there, before the sheet has
   *  left: show it again. */
  readonly onLifted?: ((up: boolean) => void) | undefined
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
const ANDROID = process.env.ONE_PLATFORM === "android"
const IOS = process.env.ONE_PLATFORM === "ios"

/** iOS: the sheet and its buttons stand by then. */
const STANDS = 350
type Boxed = { getBoundingClientRect?: () => { top: number; height: number } }
/** What is typed in comes into sight. A field too tall for the middle that is among the first things of its sheet: from the
 *  sheet's beginning, or what stands over it (the formats of a long message) would be pushed away. */
const showField = (field: unknown, body: HTMLElement | null) => {
  const f = (field as Boxed | null)?.getBoundingClientRect?.()
  const b = (body as Boxed | null)?.getBoundingClientRect?.()
  if (IOS && body && f && b && f.height > b.height / 2 && f.top - b.top + body.scrollTop < b.height / 2)
    return void body.scrollTo({ top: 0 })
  ;(field as { scrollIntoView?: (o: { block: "center" }) => unknown } | null)?.scrollIntoView?.({ block: "center" })
}
/** Out of sight. On native it has a size, or a screen reader passes over it: as tall as the room over the content. */
const CLOSE = NATIVE ? "absolute inset-x-0 top-0 h-2 overflow-hidden text-transparent" : "sr-only"

/** Less than this is left of the window: one notice at a time, and no space round a card. */
const SHORT = 320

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
  /** How much of the window the keyboard covers. */
  const [keys, setKeys] = useState(0)
  const typing = useKeyboardUp()

  // The notices stand in its own layout, where they cover none of it.
  const holds = useNoticePlace(p.open)
  const notices = useNotices().length
  const noticesId = useId()
  // Room once made is kept until it closes: nothing moves under a finger because a notice has gone.
  const most = useRef(0)
  most.current = p.open ? Math.max(most.current, holds ? notices * NOTICE : 0) : 0
  const room = most.current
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

  const bar = useSafeAreaInsets().bottom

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
    // On its way out it stays where it is.
    if (!p.open) return
    if (!beside) return setPlaced(null)
    const at = isAnchor(p.anchor) ? p.anchor : anchorOf(openerOf(p.anchor))
    const el = anchorOf(box.current)
    const own = box.current as { readonly offsetWidth?: number; readonly offsetHeight?: number } | null
    const inner = body.current
    // Its own size: neither the scale it is growing through nor what it was cut to last time. The browser knows it without
    // the scale, which may not be drawn yet.
    const tall = own?.offsetHeight ?? el.h / scale.get()
    // Only where it was cut: Android counts what a list inside it scrolls too, and the emoji were 1986 tall.
    const cut = placed !== null && tall > placed.maxHeight - 1
    const size = {
      w: own?.offsetWidth ?? el.w / scale.get(),
      h: tall + (cut && inner ? inner.scrollHeight - inner.clientHeight : 0),
    }
    setPlaced(
      place(
        at,
        size,
        // Clear of the home bar, which is under the keyboard while that is up.
        { w: win.width, h: win.height - keys, keep: room + (keys > 0 || typing ? 0 : bar) },
        { rtl, side: p.side, align: p.align },
      ),
    )
  }, [beside, p.open, p.sizeKey, win.width, win.height, keys, typing, room, bar])

  useLayoutEffect(() => {
    if (!lifts) return setLifted(null)
    const at = lifted ?? anchorOf(opener)
    const to = liftTo(at, win.height - height.current - room)
    setLifted({ ...at, maxHeight: to.maxHeight })
    void spring(rise, p.open ? to.top - at.y : 0, snappy).then((there) => {
      // The copy goes as soon as it lies on the real one: what opens next may slide over that.
      if (!there || p.open || live.current.open) return
      setLifted(null)
      live.current.onLifted?.(false)
    })
  }, [lifts, p.open, p.sizeKey, win.height, room])
  // With the copy, not as the menu is asked for: this is drawn a frame later, and the message was gone in between.
  const copied = lifted !== null
  useLayoutEffect(() => {
    if (copied) live.current.onLifted?.(true)
  }, [copied])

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
  useKeyScroll(body, p.open)

  // Android shrinks the window itself; elsewhere the keyboard covers it, and the sheet stands on it.
  const keyboard = useKeyboardValues()
  // A bottom sheet's own space for the home bar goes under the keyboard.
  const under = docked ? bar : 0
  const lift = useDerive(() => (ANDROID ? 0 : Math.max(0, keyboard.height.get() - under)), [keyboard, under])
  const field = useRef<{ scrollIntoView?: (o: { block: "center" }) => unknown } | null>(null)
  useEffect(() => {
    let again: ReturnType<typeof setTimeout> | undefined
    const ends = [
      One.Keyboard.onEvent("keyboardDidShow", () => {
        showField(field.current, body.current)
        if (IOS) again = setTimeout(() => showField(field.current, body.current), STANDS)
      }),
      One.Keyboard.onEvent("keyboardDidChangeFrame", (e) => setKeys(ANDROID ? 0 : e.endCoordinates.height)),
      One.Keyboard.onEvent("keyboardDidHide", () => setKeys(0)),
    ]
    return () => {
      clearTimeout(again)
      ends.forEach((end) => end())
    }
  }, [])

  // A screen reader on a phone has no Escape, and no way to the scrim.
  const close =
    p.head == null ? (
      <button type="button" tabIndex={-1} className={cn(CLOSE, NATIVE && docked && "h-3")} onClick={p.onClose}>
        {word("close")}
      </button>
    ) : null
  const full = docked && p.full
  const tight = win.height - keys < SHORT
  // An iPhone on its side with the keyboard up: under a bar of its own the buttons left no room for what is typed.
  const footInside = IOS && docked && tight && p.foot != null
  const foot =
    p.foot == null ? null : (
      <div className={cn("shrink-0", docked && !typing && "pb-[env(safe-area-inset-bottom)]")}>{p.foot}</div>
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
          !docked && !beside && (tight ? "px-3" : "p-3"),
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
            {...(holds ? { "aria-owns": noticesId } : {})}
            {...outOfReach(covered)}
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
              OWN_VIEW,
              p.className,
            )}
          >
            {docked && !p.full ? (
              <div ref={drag.bar as never} className="relative shrink-0 cursor-grab touch-none select-none">
                <div aria-hidden="true" className="flex justify-center pt-2">
                  <span className="h-1 w-9 rounded-pill bg-rule-strong" />
                </div>
                {/* In the bar, so that a finger on it still drags. */}
                {close}
                {p.head}
              </div>
            ) : (
              p.head
            )}
            <div
              ref={bodyRef}
              // `flex-auto`, not `flex-1`: its basis is 0, and Android gives a sheet as tall as its content none.
              className={cn(
                "flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain focus-visible:-outline-offset-2",
                docked && p.foot == null && !typing && "pb-[env(safe-area-inset-bottom)]",
              )}
            >
              <KeepLive />
              {p.children}
              {footInside ? foot : null}
            </div>
            {holds && full ? (
              <Notices
                id={noticesId}
                latest={tight}
                className={cn(
                  "shrink-0 px-3",
                  notices > 0 && "py-2",
                  p.foot == null && "mb-[env(safe-area-inset-bottom)]",
                )}
              />
            ) : null}
            {footInside ? null : foot}
            {docked && !p.full ? null : close}
          </div>
          {/* After the box, so that Tab and the focus reach what is open first; drawn above it. */}
          {holds && !full ? (
            <Notices
              id={noticesId}
              latest={tight}
              className={cn(
                "w-full shrink-0",
                beside ? "absolute inset-x-0 bottom-3" : "order-first px-3",
                // Empty it has no size, or TalkBack would stop on it.
                !beside && notices > 0 && "pt-[env(safe-area-inset-top)] pb-2",
              )}
              minHeight={docked || beside ? 0 : room}
            />
          ) : null}
          {/* As much under a card as over it: it stays in the middle, still, when a notice comes or goes. */}
          {docked || beside || room === 0 ? null : <div className="shrink-1000" style={{ height: room }} />}
        </UI.Focus.Scope>
      </div>
    </>
  )
}
