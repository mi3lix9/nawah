// A file's look before and after it is sent: its kind on a square, its name cut in the middle, its size.
import { formatBytes } from "@nawah/client"
import { type ReactNode, use } from "react"
import { iso } from "../../../i18n.ts"
import { cn } from "../../../ui/index.ts"
import { filled, Mine } from "../message/mine.ts"

const extOf = (name: string) => /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1]?.toUpperCase() ?? ""

/** The end of a name, with its kind, is what tells two files apart: a long one is cut before it. */
const shortened = (name: string) => (name.length > 52 ? `${name.slice(0, 38)}…${name.slice(-12)}` : name)

export const FileTile = ({
  name,
  sub,
  size,
  lead,
  children,
}: {
  name: string
  /** Instead of the size. */
  sub?: string
  size: number
  /** In place of the square: a play button. */
  lead?: ReactNode
  /** Its button. */
  children?: ReactNode
}) => (
  <div className="flex min-h-13 w-full min-w-0 items-center gap-3">
    {lead ?? (
      <span
        aria-hidden="true"
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-tiny font-bold",
          filled(use(Mine)),
        )}
      >
        {extOf(name) || "···"}
      </span>
    )}
    <span className="flex min-w-0 flex-1 flex-col items-start">
      <bdi dir="ltr" className="text-start leading-snug font-medium wrap-anywhere">
        {shortened(name)}
      </bdi>
      <span className="text-meta opacity-70">{sub ?? (size > 0 ? iso(formatBytes(size)) : null)}</span>
    </span>
    {children}
  </div>
)
