// What the search's lists are drawn with, for every chat and for one.
import type { ReactNode } from "react"
import { cn } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"
import { splitHits } from "../conversation/hits.ts"

export const Hits = ({ text, query }: { text: string; query: string }) =>
  splitHits(text, query.trim().replace(/^[@#]/, "")).map((p, i) =>
    p.hit ? (
      <mark key={i} className="bg-accent-soft font-semibold text-accent-text">
        {p.text}
      </mark>
    ) : (
      p.text
    ),
  )

export const Line = ({
  lead,
  hit,
  onClick,
  children,
}: {
  lead: ReactNode
  /** The message it goes to. */
  hit?: string
  onClick: () => void
  children: ReactNode
}) => (
  <li>
    <button
      type="button"
      data-result={hit}
      className={cn(
        "mx-2 flex min-h-13 w-[calc(100%-16px)] items-center gap-3 rounded-control px-2 py-1.5 text-start text-ink hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
        ringInside,
      )}
      onClick={onClick}
    >
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">{children}</span>
    </button>
  </li>
)

/** What a list is, over it; `end` is its own button. */
export const Part = ({
  title,
  end,
  note,
  children,
}: {
  title: string
  end?: ReactNode
  note?: string
  children: ReactNode
}) => (
  <section aria-label={title} className="flex shrink-0 flex-col pt-2">
    <div className="flex min-h-9 items-center px-4">
      <h2 className="m-0 min-w-0 flex-1 text-meta font-semibold text-muted">{title}</h2>
      {end}
    </div>
    <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
    {note ? <p className="m-0 px-4 py-2 text-meta text-muted">{note}</p> : null}
  </section>
)
