// A file's look before and after it is sent: its kind on a square, its name cut in the middle, its size.
import { formatBytes } from "@nawah/client"
import { type ReactNode, use } from "react"
import { cn } from "../../../ui/index.ts"
import { filled, Mine } from "../message/mine.ts"

const extOf = (name: string) => /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1]?.toUpperCase() ?? ""

/** The end of a name, with its kind, is what tells two files apart: it is never cut. */
export const FileName = ({ name, className }: { name: string; className?: string }) => {
  const tail = name.length > 24 ? name.slice(-12) : ""
  return (
    <span dir="ltr" className={cn("flex min-w-0 font-medium", className)}>
      <span className="truncate">{tail ? name.slice(0, -12) : name}</span>
      {tail ? <span className="shrink-0 whitespace-pre">{tail}</span> : null}
    </span>
  )
}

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
      <FileName name={name} className="w-full" />
      <span className="text-meta opacity-70">{sub ?? (size > 0 ? formatBytes(size) : null)}</span>
    </span>
    {children}
  </div>
)
