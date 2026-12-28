// What the pages of Bot settings are drawn with: a scrolling page with its title, bordered lists of rows (a value to
// pick, a switch, a radio), picture cards, and the loading, empty and failed states of a list. Rows are 44px on phones.
import { type ReactNode, type Ref, useState } from "react"
import { t } from "../../../i18n.ts"
import { Button, cn, Icon, type IconName, Menu, type MenuItem, Skeleton, useRadios } from "../../../ui/index.ts"

export const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"

/** The kit's 36px controls are 44px here on a phone. */
const touch = "max-md:[&_.h-9]:h-11 max-md:[&_div.h-9]:h-[46px] max-md:[&_.w-9]:w-11"

/** A page: it scrolls, its `footer` doesn't. The pop-up keeps its size whatever is in it. */
export const Page = ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
  <>
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-5 *:shrink-0 max-md:p-4 max-md:pb-[max(16px,env(safe-area-inset-bottom))]",
        touch,
      )}
    >
      {children}
    </div>
    {footer ? (
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:px-4 max-md:pb-[max(12px,env(safe-area-inset-bottom))]">
        {footer}
      </div>
    ) : null}
  </>
)

/** A page's title and what it is about; `titleRef` takes the focus when the page opens. */
export const PageHead = ({
  title,
  lead,
  action,
  titleRef,
}: {
  title: string
  lead: string
  action?: ReactNode
  titleRef: Ref<HTMLHeadingElement>
}) => (
  <div className="mb-4 flex items-start gap-3">
    <div className="min-w-0 flex-1">
      <h3 ref={titleRef} tabIndex={-1} className="text-[17px] leading-snug font-semibold outline-none">
        {title}
      </h3>
      <p className="text-[13px] text-[var(--muted)]">{lead}</p>
    </div>
    {action}
  </div>
)

export const Heading = ({ children, hint }: { children: ReactNode; hint?: string | undefined }) => (
  <div className="mt-6 mb-2">
    <h4 className="text-sm font-semibold">{children}</h4>
    {hint ? <p className="text-[13px] text-[var(--muted)]">{hint}</p> : null}
  </div>
)

const box = "overflow-hidden rounded-xl border border-[var(--rule)]"

export const List = ({ label, children }: { label?: string; children: ReactNode }) => (
  <ul aria-label={label} className={cn(box, "flex flex-col divide-y divide-[var(--rule)]")}>
    {children}
  </ul>
)

export const rowClass = "flex w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm min-h-hit max-md:min-h-12"

/** An icon in a small tile, at a row's start. */
export const Tile = ({ icon }: { icon: IconName }) => (
  <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[9px] bg-[var(--surface-2)] text-[var(--accent)]">
    <Icon name={icon} size={17} />
  </span>
)

/** A row's words: what it is, and a quieter line. */
export const Words = ({ title, sub, auto }: { title: ReactNode; sub?: ReactNode; auto?: boolean }) => (
  <span className="flex min-w-0 flex-1 flex-col">
    <span dir={auto ? "auto" : undefined} className="font-semibold break-words">
      {title}
    </span>
    {sub ? <span className="text-[12.5px] text-[var(--muted)]">{sub}</span> : null}
  </span>
)

export const Pill = ({ children }: { children: ReactNode }) => (
  <span className="inline-block shrink-0 rounded-full bg-[var(--accent-soft)] px-2 text-xs leading-5 font-medium text-[var(--accent)]">
    {children}
  </span>
)

/** A computer's name with its live state; the words beside it say the state too. */
export const ComputerName = ({ name, online }: { name: string; online: boolean }) => (
  <span className="inline-flex max-w-full items-center gap-1.5">
    <span
      aria-hidden="true"
      className={cn("h-2 w-2 shrink-0 rounded-full", online ? "bg-[var(--ok)]" : "bg-[var(--muted)]")}
    />
    <span dir="auto" className="min-w-0 break-words">
      {name}
    </span>
  </span>
)

/** A row that opens another page. */
export const LinkRow = ({
  title,
  sub,
  icon,
  tag,
  auto,
  onClick,
}: {
  title: ReactNode
  sub?: ReactNode
  icon: IconName
  tag?: string | null
  auto?: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    className={cn(rowClass, focusRing, "transition-colors hover:bg-[var(--hover)]")}
    onClick={onClick}
  >
    <Tile icon={icon} />
    <Words title={title} sub={sub} {...(auto ? { auto } : {})} />
    {tag ? <Pill>{tag}</Pill> : null}
    <Icon name="chevronRight" size={14} className="shrink-0 text-[var(--muted)] rtl:-scale-x-100" />
  </button>
)

/** A row that opens a menu of values, the picked one at its end. */
export const PickRow = ({
  title,
  sub,
  value,
  options,
  pick,
  lead,
  label = title,
  auto,
  tag,
  shown,
}: {
  title: string
  sub?: ReactNode
  value: string
  options: ReadonlyArray<MenuItem>
  pick: (value: string) => void
  lead?: ReactNode
  /** The control's name when the title alone doesn't say it. */
  label?: string
  /** The title is a person's own words. */
  auto?: boolean
  /** A pill beside the title. */
  tag?: string | null
  /** What the row's end says, when it isn't the picked option's label. */
  shown?: string
}) => {
  const picked = options.find((o) => o.value === value)?.label
  const current = shown ?? picked ?? ""
  return (
    <Menu
      label={label}
      items={options.map((o) => (o.danger ? o : { ...o, checked: o.value === value }))}
      onPick={pick}
      trigger={
        <button
          type="button"
          aria-label={`${label}: ${picked ?? current}`}
          className={cn(rowClass, focusRing, "transition-colors hover:bg-[var(--hover)]")}
        >
          {lead}
          <Words
            title={
              tag ? (
                <span className="flex flex-wrap items-center gap-x-2">
                  <span dir={auto ? "auto" : undefined}>{title}</span>
                  <Pill>{tag}</Pill>
                </span>
              ) : (
                title
              )
            }
            sub={sub}
            {...(auto && !tag ? { auto } : {})}
          />
          <span className="flex max-w-[55%] shrink-0 items-center gap-1 text-[13px] text-[var(--ink-2)]">
            <span dir="auto" className="truncate">
              {current}
            </span>
            <Icon name="chevronDown" size={14} className="text-[var(--muted)]" />
          </span>
        </button>
      }
    />
  )
}

const Track = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={cn(
      "flex h-[22px] w-[38px] shrink-0 items-center rounded-full p-[3px] transition-colors motion-reduce:transition-none",
      on ? "justify-end bg-[var(--accent)]" : "bg-[var(--rule-strong)]",
    )}
  >
    <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
  </span>
)

/** A switch alone at a row's end, with room around it for a finger. */
export const RowSwitch = ({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    className={cn("flex h-11 w-12 shrink-0 items-center justify-center rounded-lg", focusRing)}
    onClick={() => set(!on)}
  >
    <Track on={on} />
  </button>
)

/** A row that is a switch: all of it turns it. */
export const SwitchRow = ({
  title,
  sub,
  on,
  set,
  disabled,
}: {
  title: string
  sub?: string
  on: boolean
  set: (on: boolean) => void
  disabled?: boolean
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={sub ? `${title}. ${sub}` : title}
    disabled={disabled}
    className={cn(rowClass, focusRing, "transition-colors enabled:hover:bg-[var(--hover)] disabled:opacity-50")}
    onClick={() => set(!on)}
  >
    <Words title={title} sub={sub} />
    <Track on={on} />
  </button>
)

const Dot = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={cn(
      "h-4 w-4 shrink-0 rounded-full",
      on ? "border-[5px] border-[var(--accent)]" : "border-[1.5px] border-[var(--muted)]",
    )}
  />
)

interface Choice<V extends string> {
  readonly value: V
  readonly title: ReactNode
  readonly sub?: string
}

/** One of a few, as rows with a line each. */
export const RadioRows = <V extends string>({
  label,
  value,
  options,
  pick,
}: {
  label: string
  value: V
  options: ReadonlyArray<Choice<V>>
  pick: (value: V) => void
}) => {
  const radio = useRadios(
    options.map((o) => o.value),
    value,
    pick,
  )
  return (
    <div role="radiogroup" aria-label={label} className={cn(box, "flex flex-col divide-y divide-[var(--rule)]")}>
      {options.map((o, i) => (
        <button
          key={o.value}
          {...radio(i)}
          className={cn(rowClass, focusRing, "transition-colors hover:bg-[var(--hover)]")}
        >
          <Dot on={o.value === value} />
          <Words title={o.title} sub={o.sub} />
        </button>
      ))}
    </div>
  )
}

/** One of two or three, each with a drawing of what it does. Three stand under each other on a phone. */
export const PictureCards = <V extends string>({
  label,
  value,
  options,
  pick,
  disabled = false,
}: {
  label: string
  /** null: nothing picked yet. */
  value: V | null
  options: ReadonlyArray<Choice<V> & { readonly art: ReactNode }>
  pick: (value: V) => void
  disabled?: boolean
}) => {
  const radio = useRadios(
    options.map((o) => o.value),
    value,
    pick,
  )
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid gap-2.5", options.length > 2 ? "grid-cols-3 max-md:grid-cols-1" : "grid-cols-2")}
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          {...radio(i)}
          disabled={disabled}
          data-choice={o.value}
          className={cn(
            "flex flex-col gap-2 rounded-xl border p-2.5 text-start transition-colors outline-none disabled:opacity-60 focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_40%,transparent)]",
            o.value === value
              ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
              : "border-[var(--rule)] enabled:hover:bg-[var(--hover)]",
          )}
        >
          <span aria-hidden="true" className="flex h-[76px] w-full rounded-lg bg-[var(--surface-2)] p-2.5">
            {o.art}
          </span>
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Dot on={o.value === value} />
            {o.title}
          </span>
          <span className="text-[12.5px] leading-normal text-[var(--muted)]">{o.sub}</span>
        </button>
      ))}
    </div>
  )
}

/** Pills to pick one of. */
export const Chips = <V extends string>({
  label,
  value,
  options,
  pick,
}: {
  label: string
  value: V
  options: ReadonlyArray<readonly [V, string]>
  pick: (value: V) => void
}) => {
  const radio = useRadios(
    options.map(([v]) => v),
    value,
    pick,
  )
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, words], i) => (
        <button
          key={v}
          {...radio(i)}
          className={cn(
            "inline-flex min-h-[34px] items-center rounded-full border px-3 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:min-h-11 max-md:px-4",
            v === value
              ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
              : "border-[var(--rule)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
          )}
        >
          {words}
        </button>
      ))}
    </div>
  )
}

/** A line that opens to more, closed at first. */
export const More = ({
  title,
  open: first = false,
  children,
}: {
  title: string
  open?: boolean
  children: ReactNode
}) => {
  const [open, setOpen] = useState(first)
  return (
    <div className="mt-4 border-t border-[var(--rule)] pt-1">
      <button
        type="button"
        aria-expanded={open}
        className={cn(
          "flex min-h-10 w-full items-center gap-1.5 rounded-md text-start text-sm font-semibold text-[var(--ink-2)] max-md:min-h-11",
          focusRing,
        )}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon
          name="chevronRight"
          size={15}
          className={cn("transition-transform motion-reduce:transition-none", open ? "rotate-90" : "rtl:-scale-x-100")}
        />
        {title}
      </button>
      {open ? <div className="flex flex-col gap-3 pt-1 pb-2">{children}</div> : null}
    </div>
  )
}

/** Something to know, with what to do about it. */
export const Note = ({
  children,
  tone = "warn",
  action,
}: {
  children: ReactNode
  tone?: "warn" | "info"
  action?: ReactNode
}) => (
  <div
    role="note"
    className={cn(
      "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-3.5 py-2.5 text-[13px]",
      tone === "warn" ? "bg-[var(--warn-soft)]" : "bg-[var(--surface-2)]",
    )}
  >
    <span className="min-w-[12rem] flex-1">{children}</span>
    {action}
  </div>
)

export const SmallButton = ({
  onClick,
  label,
  children,
}: {
  onClick: () => void
  /** Its name, when its words don't say what about. */
  label?: string
  children: ReactNode
}) => (
  <Button variant="secondary" aria-label={label} className="h-8 px-3 text-[13px] max-md:h-11" onClick={onClick}>
    {children}
  </Button>
)

/** Over a text field that shows text kept from an earlier visit, whose save failed (`useSavedText`): save it or not. */
export const KeptNote = ({
  field,
}: {
  field: { readonly kept: boolean; readonly sendKept: () => Promise<boolean>; readonly drop: () => void }
}) =>
  field.kept ? (
    <Note
      action={
        <span className="flex gap-2">
          <SmallButton onClick={() => void field.sendKept()}>{t("common.save")}</SmallButton>
          <SmallButton onClick={field.drop}>{t("bs.discard")}</SmallButton>
        </span>
      }
    >
      {t("bs.kept")}
    </Note>
  ) : null

/** A list that has nothing to show yet: loading, failed (with Try again), or empty. */
export const NoRows = ({ load, empty }: { load: { error: string | null; retry: () => void } | null; empty: string }) =>
  load?.error ? (
    <Note action={<SmallButton onClick={load.retry}>{t("bs.retry")}</SmallButton>}>
      {t("bs.loadFailed")} <span dir="auto">{load.error}</span>
    </Note>
  ) : load ? (
    <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-2">
      <Skeleton className="h-12 rounded-xl" />
      <Skeleton className="h-12 rounded-xl" />
    </div>
  ) : (
    <p className="rounded-xl border border-dashed border-[var(--rule)] px-4 py-5 text-center text-[13px] text-[var(--muted)]">
      {empty}
    </p>
  )

/** What every page gets: the heading's ref, for the focus. */
export interface PageProps {
  readonly bot: import("@nawah/contracts").Bot
  readonly titleRef: Ref<HTMLHeadingElement>
}
