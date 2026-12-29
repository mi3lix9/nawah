import type { JSX } from "one/jsx"
import { type ReactNode, useId } from "react"
import { cn } from "./cn.ts"
import { firstField } from "./firstField.ts"
import { hintOf } from "./hint.ts"
import { Icon } from "./Icon.tsx"
import { useInSight } from "./useInSight.ts"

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
  inside,
  before,
  code,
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
  /** In the box, at its end: an `IconButton` ("Show password"). */
  inside?: ReactNode
  /** In the box, before what is typed: "@". */
  before?: string
  /** A short code: large, centred, spaced digits. */
  code?: boolean
}) {
  const id = useId()
  const about = error || hint ? `${id}-about` : undefined
  const said = useInSight<HTMLParagraphElement>(error)
  const shared = {
    ...firstField(input),
    id,
    value,
    // Empty, dir=auto is LTR: follow the page until something is typed.
    ...(before || code ? { dir: "ltr" as const } : value === "" ? {} : { dir: "auto" as const }),
    // With "@" before it, or a code, the field itself goes from left to right.
    ...(before || code ? {} : { placeholder: hintOf(input.placeholder) }),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": about,
    // Android reads the placeholder in the place of a <label> ("name@example.com" for "Email"), and iOS nothing.
    ...(process.env.ONE_PLATFORM !== "web" ? { "aria-label": label } : {}),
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
          // What stands in the box is on the left of a handle and at the end of a password, in Arabic too.
          <div className="relative min-w-0 flex-1" {...(before ? { dir: "ltr" } : {})}>
            <input
              {...input}
              {...shared}
              className={cn(
                inputBox,
                line,
                "h-13",
                inside && "pe-13",
                code && "text-center text-title tracking-[0.35em] tabular-nums",
              )}
              {...(before ? { style: { paddingInlineStart: 36 } } : {})}
            />
            {/* After the field: natively what comes later is drawn over what came before. */}
            {before ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 flex items-center text-body text-muted"
                // Inline: the classes for start and end follow the page's direction, not this box's.
                style={{ insetInlineStart: 16 }}
              >
                {before}
              </span>
            ) : null}
            {inside ? <div className="absolute inset-y-0 end-1 flex items-center">{inside}</div> : null}
          </div>
        )}
        {end}
      </div>
      {about ? (
        <p
          ref={said}
          id={about}
          {...(error ? { role: "alert" as const } : {})}
          className={cn(
            "m-0 scroll-mt-16 px-1 wrap-anywhere",
            error ? "flex items-start gap-1.5 text-sub font-medium text-danger" : "text-meta text-muted",
          )}
        >
          {error ? <Icon name="info" size={18} className="mt-0.5" /> : null}
          {error ? <span className="min-w-0 flex-1">{error}</span> : hint}
        </p>
      ) : null}
    </div>
  )
}
