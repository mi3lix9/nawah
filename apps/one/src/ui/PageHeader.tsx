import type { ReactNode } from "react"
import { cn } from "./cn.ts"
import { IconButton } from "./IconButton.tsx"
import { word } from "./words.ts"

/** The top of a page. It lines up with the page's column. `end`: its buttons, or "Saved". */
export function PageHeader({
  title,
  onBack,
  end,
  className,
}: {
  title: ReactNode
  onBack?: () => void
  end?: ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        "mx-auto flex min-h-16 w-full max-w-column shrink-0 items-center gap-1 px-3 pt-[env(safe-area-inset-top)]",
        className,
      )}
    >
      {onBack ? <IconButton label={word("back")} icon="back" onClick={onBack} /> : null}
      <h1 className="m-0 min-w-0 flex-1 px-1 text-title leading-tight font-bold wrap-anywhere">{title}</h1>
      {end}
    </header>
  )
}
