import type { PartElementProps } from "one/jsx"
import { type ReactElement, type ReactNode, useRef, useState } from "react"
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
  // `className` is for the content; the box takes only its width, and only where it is a popover.
  const width = /(?:^|\s)(w-\S+)/.exec(className ?? "")?.[1]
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
        className={width ? `sm:${width}` : ""}
      >
        <div className={(className ?? "p-4").replace(/(?:^|\s)(?:\S+:)?w-\S+/g, "")}>{children}</div>
      </Surface>
    </>
  )
}
