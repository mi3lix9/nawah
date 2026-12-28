import { type ReactNode, useId } from "react"
import { own } from "./own.tsx"

/** A part of a page: its heading, its rows, and a sentence under them. */
export function Section({ title, hint, children }: { title?: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section {...(title ? { "aria-labelledby": id } : {})} className="flex flex-col gap-2 py-2">
      {title ? (
        <h2 id={id} className="m-0 px-3 pt-2 text-meta font-semibold text-muted">
          {own(title)}
        </h2>
      ) : null}
      {children}
      {hint ? <p className="m-0 px-3 text-meta wrap-anywhere text-muted">{hint}</p> : null}
    </section>
  )
}
