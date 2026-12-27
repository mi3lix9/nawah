import { useEffect, useRef } from "react"
import { t } from "../../../i18n.ts"
import { cn, IconButton } from "../../../ui/index.ts"

/**
 * Up and Down beside a row, for everything with an order. At an end the arrow stays, dimmed, or the focus would be lost.
 * `take`: the row was just moved to another place in the page and is drawn anew; that arrow takes the focus back.
 */
export const Moves = ({
  name,
  up,
  down,
  take = null,
}: {
  name: string
  up: (() => void) | null
  down: (() => void) | null
  take?: -1 | 1 | null
}) => {
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (take !== null) box.current?.querySelectorAll?.("button")[take === -1 ? 0 : 1]?.focus()
    // Only as it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const arrow = (label: string, icon: "arrowUp" | "arrowDown", go: (() => void) | null) => (
    <IconButton
      label={label}
      icon={icon}
      changes={go !== null}
      aria-disabled={go === null}
      className={cn(go === null && "opacity-50")}
      onClick={() => go?.()}
    />
  )
  return (
    <span ref={box} className="flex shrink-0">
      {arrow(t("gs.moveUp", { name }), "arrowUp", up)}
      {arrow(t("gs.moveDown", { name }), "arrowDown", down)}
    </span>
  )
}
