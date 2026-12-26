import type { JSX } from "one/jsx"
import { type ReactNode, useId } from "react"
import { cn } from "./cn.ts"

/** The box of a text field, for one whose name is said elsewhere. */
export const inputBox =
  "w-full min-w-0 rounded-control border bg-bubble px-4 text-body text-ink outline-none placeholder:text-muted placeholder:opacity-100 focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50"

/** Something to type: its name above, a sentence under it, and what is wrong in that sentence's place. */
export function Field({
  label,
  value,
  onChange,
  hint,
  error,
  rows,
  end,
  ...input
}: Omit<JSX.IntrinsicElements["input"], "value" | "onChange" | "className"> & {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: ReactNode
  error?: string | null
  /** More than one line. */
  rows?: number
  /** Beside the box: a button of its own ("Copy"). */
  end?: ReactNode
}) {
  const id = useId()
  const about = error || hint ? `${id}-about` : undefined
  const shared = {
    id,
    value,
    // Empty, dir=auto is LTR: follow the page until something is typed.
    ...(value === "" ? {} : { dir: "auto" as const }),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": about,
    onChange: (e: { currentTarget: { value: string } }) => onChange(e.currentTarget.value),
  }
  const line = error ? "border-danger" : "border-control"
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="px-1 text-sub font-semibold text-ink">
        {label}
      </label>
      <div className="flex items-center gap-2">
        {rows ? (
          <textarea
            {...(input as JSX.IntrinsicElements["textarea"])}
            {...shared}
            rows={rows}
            className={cn(inputBox, line, "resize-none py-3")}
          />
        ) : (
          <input {...input} {...shared} className={cn(inputBox, line, "h-12")} />
        )}
        {end}
      </div>
      {about ? (
        <p
          id={about}
          {...(error ? { role: "alert" as const } : {})}
          className={cn("m-0 px-1 text-meta wrap-anywhere", error ? "text-danger" : "text-muted")}
        >
          {error || hint}
        </p>
      ) : null}
    </div>
  )
}
