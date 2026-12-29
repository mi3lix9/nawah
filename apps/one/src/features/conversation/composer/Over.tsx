// What stands over the composer's line: notes with what is wrong and what to do, the list of a word being typed, and the
// rows at the top of its pill (what it replies to, a link's preview, a recording).
import { type ReactNode, useEffect, useRef } from "react"
import { useValue } from "one/values"
import { t } from "../../../i18n.ts"
import { fadeOf, snappy, spring } from "../../../motion/index.ts"
import { chosenRow, cn, Icon, IconButton, type IconName, KeepLive, pressRow } from "../../../ui/index.ts"
import { GlassFill } from "../../../ui/GlassFill"
import type { Offers } from "./useOffers.tsx"

// The editor keeps its caret: what is pressed over it doesn't take the focus.
export const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

/** Comes up into its place. */
export const Rise = ({ by = 14, className, children }: { by?: number; className?: string; children: ReactNode }) => {
  const y = useValue(by)
  useEffect(() => void spring(y, 0, snappy), [])
  return (
    <div className={className} motion={{ translateY: y, opacity: fadeOf(y) }}>
      {children}
    </div>
  )
}

export const Note = ({
  icon,
  title,
  text,
  tone = "plain",
  children,
}: {
  icon: IconName
  title: ReactNode
  text?: ReactNode
  tone?: "plain" | "bad" | "warn"
  /** Its button. */
  children?: ReactNode
}) => (
  <Rise className="mb-2">
    <div
      role={tone === "bad" ? "alert" : "status"}
      data-glass=""
      className={cn(
        "relative flex min-h-13 items-center gap-3 rounded-card py-1.5 ps-4 pe-2 text-sub leading-snug",
        tone === "bad" ? "bg-bg shadow-(--glass-shadow)" : "glass",
      )}
    >
      {tone === "bad" ? null : <GlassFill radius={22} strong />}
      <Icon name={icon} size={20} className={tone === "bad" ? "text-danger" : tone === "warn" ? "text-warn" : ""} />
      <span className="flex min-w-0 flex-1 flex-col wrap-anywhere">
        <b className="font-semibold">{title}</b>
        {text ? <span>{text}</span> : null}
      </span>
      {children}
    </div>
  </Rise>
)

/** A row at the top of the pill: an icon or a picture, two lines, a cross. */
export const PillRow = ({
  icon,
  lead,
  title,
  sub,
  close,
  onClose,
  ...data
}: {
  icon?: IconName
  lead?: ReactNode
  title: ReactNode
  sub?: ReactNode
  close?: string
  onClose?: () => void
  "data-starting-thread"?: string
  "data-link-strip"?: string
}) => (
  <div
    role="status"
    className="relative flex min-h-12 items-center gap-2 border-b border-glass-border py-1.5 ps-3.5 pe-1.5 text-sub leading-tight"
    {...data}
  >
    {lead ?? (icon ? <Icon name={icon} size={20} className="text-accent-text" /> : null)}
    <span className="flex min-w-0 flex-1 flex-col">
      <b dir="auto" className="block truncate font-semibold">
        {title}
      </b>
      {sub ? (
        <span dir="auto" className="block truncate text-meta text-ink-2">
          {sub}
        </span>
      ) : null}
    </span>
    {onClose && close ? (
      <IconButton label={close} icon="close" size={20} onMouseDown={keepFocus} onClick={onClose} />
    ) : null}
  </div>
)

/** The list of a word being typed; the row at `index` is what Enter picks. */
export const OfferList = ({
  id,
  offers,
  index,
  onPick,
}: {
  id: string
  offers: Offers
  index: number
  onPick: (i: number) => void
}) => {
  const rows = useRef<Array<HTMLButtonElement | null>>([])
  useEffect(() => {
    rows.current[index]?.scrollIntoView?.({ block: "nearest" })
  }, [index])
  return (
    <Rise className="mb-2">
      <div
        id={id}
        role="listbox"
        aria-label={offers.title}
        className="flex flex-col overflow-y-auto overscroll-contain rounded-card bg-bg p-1.5 shadow-(--glass-shadow) [scrollbar-width:none]"
        // A landscape phone has room for two or three rows, and the rest scroll.
        style={{ maxHeight: "min(276px, 42vh)" }}
      >
        <KeepLive />
        <div aria-hidden="true" className="px-2.5 pt-1.5 pb-1 text-meta font-semibold text-muted">
          {offers.title}
        </div>
        {offers.list.map((o, i) => (
          <button
            key={o.key}
            ref={(el) => {
              rows.current[i] = el
            }}
            id={`${id}-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            className={cn(
              "flex min-h-12 w-full shrink-0 items-center gap-3 rounded-control px-2.5 py-1 text-start",
              pressRow,
              i === index && chosenRow,
            )}
            onMouseDown={keepFocus}
            onClick={() => onPick(i)}
          >
            {o.lead}
            <span className="flex min-w-0 flex-1 flex-col leading-snug">
              <b dir="auto" className="block truncate font-semibold">
                {o.label}
              </b>
              {o.sub ? (
                <span dir="auto" className="block truncate text-meta text-muted">
                  {o.sub}
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </div>
    </Rise>
  )
}

export const NothingCalled = ({ what }: { what: string }) => (
  <Note
    icon="search"
    title={<span className="font-normal">{t("write.nothingCalled", { what: `\u2068${what}\u2069` })}</span>}
  />
)
