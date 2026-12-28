import { dirOf, locale } from "@nawah/ui/i18n"
import { Fragment } from "react"
import { cn } from "./cn.ts"

const DOT = " · "
const web = process.env.ONE_PLATFORM === "web"

/**
 * A line of short things ("2 replies · Sidebar spacing"), cut at its end. Android cuts a line wrong where two directions
 * meet in it: an English title after an Arabic count lost its first letters. So there each part is a box of its own, and the
 * last one is cut first. `after`: how what follows the first part looks.
 */
export const Parts = ({
  text,
  dir,
  className,
  after,
}: {
  text: string
  dir?: "auto" | undefined
  className?: string
  after?: string
}) => {
  const [first = "", ...rest] = text.split(DOT)
  if (web || rest.length === 0)
    return (
      // As wide as its line on an Arabic page, natively: what picks its own direction stands on the page's side then
      // (native.css).
      <span dir={dir} className={cn("truncate", !web && dirOf(locale()) === "rtl" && "block", className)}>
        {after && rest.length > 0 ? (
          <>
            {first}
            <span className={after}>{DOT + rest.join(DOT)}</span>
          </>
        ) : (
          text
        )}
      </span>
    )
  return (
    <span className={cn("flex min-w-0 overflow-hidden", className)}>
      <span dir="auto" className={cn("max-w-full shrink-0 truncate")}>
        {first}
      </span>
      {rest.map((part, i) => (
        <Fragment key={i}>
          <span className={cn("shrink-0 whitespace-pre", after)}>{DOT}</span>
          <span dir="auto" className={cn("truncate", i < rest.length - 1 ? "max-w-full shrink-0" : "min-w-0", after)}>
            {part}
          </span>
        </Fragment>
      ))}
    </span>
  )
}
