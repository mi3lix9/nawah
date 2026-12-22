// Android: a long press on `children` opens the web's menu card (./ContextMenu.tsx) at the press, drawn in the app's
// overlay with `header` and `above` (the reaction bar) like the web. Same props.
import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useRef, useState } from "react"
import { cn } from "./cn.ts"
import { type Anchor, anchorOf, Floating } from "./Floating.android.tsx"
import { drawnCard, drawnItems, type MenuItem } from "./Menu.android.tsx"

export type ContextMenuItem = MenuItem

export function ContextMenu({
  label,
  items,
  onPick,
  open,
  onOpenChange,
  header,
  above,
  className,
  children,
  lift = false,
}: {
  /** The pressed content (a message) lifts, sharp, over the blurred screen with the menu beside it (Telegram). */
  lift?: boolean
  label: string
  items: ReadonlyArray<ContextMenuItem>
  onPick: (value: string) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  header?: ReactNode
  above?: ReactNode
  className?: string
  children: ReactNode
}) {
  const [at, setAt] = useState<Anchor | null>(null)
  const box = useRef<unknown>(null)
  const set = (next: Anchor | null) => {
    setAt(next)
    onOpenChange?.(next !== null)
  }
  const close = () => set(null)
  const gesture = useGesture(
    Gestures.longPress({
      onStart: (e) => {
        // Lifted: the menu anchors to the content's own box, so it opens beside it, not over it.
        const rect = lift ? anchorOf(box.current) : null
        set(rect && rect.h > 0 ? rect : { x: e.windowX, y: e.windowY, w: 0, h: 0 })
      },
    }),
  )
  const ref = (el: unknown) => {
    box.current = el
    return gesture(el)
  }
  const shown = at !== null && (open ?? true)
  return (
    <>
      <div ref={ref} className={className}>
        {children}
      </div>
      {shown ? (
        <Floating
          at={at}
          onClose={close}
          dim
          lifted={lift && at.h > 0 ? children : undefined}
          content={items.length > 0 ? "menu" : "panel"}
        >
          {/* `above` (the reaction bar) sits over the card, inside the measured box so it stays on screen. */}
          <div className="flex flex-col items-start">
            {above}
            {items.length > 0 || header != null ? (
              <div role="menu" aria-label={label} className={cn(drawnCard, "max-h-[70vh]")}>
                {header}
                {drawnItems(items, onPick, close)}
              </div>
            ) : null}
          </div>
        </Floating>
      ) : null}
    </>
  )
}
