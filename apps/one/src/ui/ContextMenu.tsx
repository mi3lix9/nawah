import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useRef, useState } from "react"
import { type MenuItem, MenuSurface } from "./Menu.tsx"
import type { Anchor } from "./place.ts"

export type ContextMenuItem = MenuItem

/**
 * The menu of what it wraps: a right click opens it at the press, a long press (touch) and the Menu key or Shift+F10
 * beside the thing itself. The same actions need a visible button too.
 */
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
}: {
  /** Of the old Android menu, which lifted the pressed message; the sheet leaves the message where it is. */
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
  const box = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<{ anchor: unknown; byKey: boolean } | null>(null)
  const [own, setOwn] = useState(false)
  const shown = own && (open ?? true)
  const show = (anchor: unknown, byKey = false) => {
    if (shown) return
    setAt({ anchor, byKey })
    setOwn(true)
    onOpenChange?.(true)
  }
  /** The finger that opened it is still down: letting go picks nothing from the menu that is now under it. */
  const held = useRef(false)
  const gesture = useGesture(
    Gestures.longPress({
      cancelsTouchesInView: true,
      // A mouse has its right button.
      onStart: (e) => {
        if (e.source !== "touch") return
        held.current = true
        show(box)
      },
      onFinalize: () => {
        // The browser's click comes after the finger is up.
        setTimeout(() => {
          held.current = false
        }, 60)
      },
    }),
  )
  return (
    <>
      <div
        ref={(el: HTMLDivElement | null) => {
          box.current = el
          return gesture(el)
        }}
        className={className}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const p = e as unknown as { clientX: number; clientY: number; button: number }
          if (p.button === 2) show({ x: p.clientX, y: p.clientY, w: 0, h: 0 } satisfies Anchor)
        }}
        onKeyDown={(e) => {
          if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return
          e.preventDefault()
          e.stopPropagation()
          show(e.target, true)
        }}
      >
        {children}
      </div>
      <MenuSurface
        label={label}
        items={items}
        onPick={onPick}
        open={shown}
        still={() => held.current}
        onClose={() => {
          if (held.current) return
          setOwn(false)
          onOpenChange?.(false)
        }}
        anchor={at?.anchor ?? box}
        align="start"
        byKey={at?.byKey ?? false}
        above={above}
        header={header}
      />
    </>
  )
}
