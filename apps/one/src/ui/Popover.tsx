import type { PartElementProps } from "one/jsx"
import { type ReactElement, type ReactNode, useRef, useState } from "react"
import { useMobile } from "../app/layout.ts"
import { cn } from "./cn.ts"
import { opener } from "./Menu.tsx"
import { Surface } from "./Surface.tsx"

/** A `Sheet` with its opener: `trigger` opens it, and it sits beside it when there is room. */
export function Popover({
  label,
  trigger,
  open,
  onOpenChange,
  side = "bottom",
  align = "center",
  className,
  children,
}: {
  label: string
  trigger: ReactElement<PartElementProps>
  open?: boolean
  onOpenChange?: (open: boolean) => void
  side?: "top" | "bottom" | "inline-start" | "inline-end"
  align?: "start" | "center" | "end"
  className?: string
  children: ReactNode
}) {
  const el = useRef<unknown>(null)
  const [own, setOwn] = useState(false)
  const shown = open ?? own
  const set = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  // `className` is the content's, width and all: a popover is as wide as that, a sheet as the window.
  const sheet = useMobile()
  return (
    <>
      {opener(trigger, el, shown, "dialog", () => set(!shown))}
      <Surface
        label={label}
        open={shown}
        onClose={() => set(false)}
        anchor={el}
        side={side === "top" ? "top" : "bottom"}
        align={align}
        className={sheet ? undefined : "w-max"}
      >
        <div className={cn("w-72 p-4", className, sheet && "w-full")}>{children}</div>
      </Surface>
    </>
  )
}
