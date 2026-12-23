// Android: the kit's menus, selects and confirms drawn as HTML in a root overlay (one/ui's native presentations there
// are plain Material popups). `OverlayHost` sits in the native root layout; a sheet (its own native window) has an
// `OverlayScope`; `Floating` and `Centered` draw into the nearest one.
import { useWindowSize } from "one"
import { addAndroidBackHandler } from "one/android/back"
import * as UI from "one/ui"
import { Portal, PortalHost } from "one/ui"
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { cn } from "./cn.ts"

const HOST = "overlay"

export const OverlayHost = () => <PortalHost name={HOST} style={{ position: "absolute", inset: 0 }} />

const Scope = createContext<{ name: string; box: RefObject<HTMLDivElement | null> } | null>(null)

/** An overlay host over `children` (a sheet's content): menus opened inside it draw there, above the sheet. */
export function OverlayScope({ children }: { children: ReactNode }) {
  const name = useId()
  const box = useRef<HTMLDivElement>(null)
  return (
    <Scope.Provider value={{ name, box }}>
      {children}
      {/* Measures the host's box; empty and untouchable, so it never takes a tap. */}
      <div ref={box} className="pointer-events-none absolute inset-0" />
      {/* Over the sheet's sticky headers (z-10), which would otherwise paint over a drawn menu. */}
      <PortalHost name={name} style={{ position: "absolute", inset: 0, zIndex: 20 }} />
    </Scope.Provider>
  )
}

/** The nearest host's name and box (window coordinates). */
const useHost = () => {
  const scope = useContext(Scope)
  const win = useWindowSize()
  const box = scope ? anchorOf(scope.box.current) : { x: 0, y: 0, w: win.width, h: win.height }
  return { name: scope?.name ?? HOST, box }
}

/** A box on screen (window coordinates): a trigger's rect, or a long press point (w = h = 0). */
export interface Anchor {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export const anchorOf = (el: unknown): Anchor => {
  const r = (
    el as { getBoundingClientRect?: () => { left: number; top: number; width: number; height: number } }
  )?.getBoundingClientRect?.()
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : { x: 0, y: 0, w: 0, h: 0 }
}

/** Closes on Android's Back while mounted. */
const useBack = (onClose: () => void) => useEffect(() => addAndroidBackHandler(onClose), [onClose])

const GUTTER = 8

/**
 * A card next to `at`: below it when it sits in the upper half of the screen, above otherwise; its edge lines up with
 * the anchor's nearer side, kept inside the window (measured as it opens, hidden until then, and again when `content` changes). A tap outside or Back closes it.
 * `dim` darkens the screen (a long-press menu).
 */
export function Floating({
  at,
  onClose,
  dim,
  lifted,
  content = "",
  className,
  children,
}: {
  at: Anchor
  onClose: () => void
  dim?: boolean
  /** Drawn sharp at `at`'s box over the scrim: the pressed message, lifted (Telegram). It takes no taps. */
  lifted?: ReactNode
  /** Names what the card holds: another name is another size (a menu that turns into the emoji panel). */
  content?: string
  className?: string
  children: ReactNode
}) {
  const host = useHost()
  const win = { width: host.box.w, height: host.box.h }
  at = { ...at, x: at.x - host.box.x, y: at.y - host.box.y }
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Anchor | null>(null)
  useBack(onClose)
  useLayoutEffect(() => setSize(anchorOf(ref.current)), [content])
  const below = at.y + at.h / 2 < win.height * 0.5
  const right = at.x + at.w / 2 > win.width / 2
  const clamp = (v: number, max: number) => Math.max(GUTTER, Math.min(v, max - GUTTER))
  const w = size?.w ?? 0
  const h = size?.h ?? 0
  const style = {
    left: clamp(right ? at.x + at.w - w : at.x, win.width - w),
    top: clamp(below ? at.y + at.h + 6 : at.y - h - 6, win.height - h),
    maxWidth: win.width - 2 * GUTTER,
    maxHeight: win.height - 2 * GUTTER,
    opacity: size ? 1 : 0,
    // It grows out of the corner nearest the press.
    transformOrigin: `${right ? "right" : "left"} ${below ? "top" : "bottom"}`,
  }
  return (
    <Portal hostName={host.name}>
      {dim ? (
        // A long-press menu: the screen behind blurs and dims, so the menu (and the reactions over it) stand out.
        <div aria-hidden="true" className="scrim-in absolute inset-0" onClick={onClose}>
          <UI.Blur intensity={30} tint="dark" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
          <div className="absolute inset-0 bg-black/30" />
        </div>
      ) : (
        <div aria-hidden="true" className="absolute inset-0" onClick={onClose} />
      )}
      {lifted ? (
        <div
          aria-hidden="true"
          className="lift-in pointer-events-none absolute"
          style={{ left: at.x, top: at.y, width: at.w, height: at.h }}
        >
          {lifted}
        </div>
      ) : null}
      <div ref={ref} className={cn("absolute", size && "menu-pop", className)} style={style}>
        {children}
      </div>
    </Portal>
  )
}

/** A centered card over a dimmed screen (a confirm). */
export function Centered({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useBack(onClose)
  const host = useHost()
  return (
    <Portal hostName={host.name}>
      <div aria-hidden="true" className="scrim-in absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
        <div className="menu-pop pointer-events-auto w-full max-w-[440px]">{children}</div>
      </div>
    </Portal>
  )
}
