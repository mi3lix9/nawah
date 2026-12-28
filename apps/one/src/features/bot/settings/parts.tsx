// What the Bot windows are drawn with (its settings, New Bot, templates, sharing): the window's bar, a page that scrolls
// over its buttons, and lists of rows. The look is the kit's; here a list lies on a window, so its cards are tinted.
import type { Bot } from "@nawah/contracts"
import { createContext, type ReactNode, type Ref, useContext, useId, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { haptic } from "../../../motion/index.ts"
import { useSessionState } from "../../../session/provider.tsx"
import {
  Button,
  cn,
  Icon,
  IconButton,
  type IconName,
  Menu,
  type MenuItem,
  own,
  Skeleton,
  useRadios,
  KeepLive,
} from "../../../ui/index.ts"
import { Tick } from "../../../ui/Check.tsx"
import { press, pressRow, ringInside } from "../../../ui/press.ts"
import { SwitchMark } from "../../../ui/Switch.tsx"
import { ownerOf } from "../turn/steps.ts"
import { RADIOS } from "../../../ui/radio.ts"

/** The bar of a Bot window: Back when there is a page before, its title, and Close. */
export const WindowBar = ({ title, back, end }: { title: string; back: (() => void) | null; end?: ReactNode }) => (
  <header className="flex min-h-bar shrink-0 items-center gap-1 border-b border-rule px-2">
    {back ? <IconButton icon="back" label={t("common.back")} onClick={back} /> : null}
    <h2 className="m-0 line-clamp-2 min-w-0 flex-1 ps-2 text-heading leading-tight font-bold">{own(title)}</h2>
    {end}
    <IconButton icon="close" label={t("common.close")} onClick={() => openSheet(null)} />
  </header>
)

/** A page: it scrolls, its `footer` doesn't. The window keeps its size whatever is in it. */
export const Page = ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
  <>
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-5 pb-8 *:shrink-0 max-md:p-4 max-md:pb-8">
      <KeepLive />
      {children}
    </div>
    {footer ? (
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-rule px-4 py-3 *:max-md:flex-auto max-md:pb-[max(var(--space-3),env(safe-area-inset-bottom))]">
        {footer}
      </div>
    ) : null}
  </>
)

/** What the window's bar says over a page, so the page doesn't say it again. */
export const BarTitle = createContext<string | null>(null)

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
}) => {
  const said = useContext(BarTitle) === title
  return (
    <div className="mb-4 flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h3
          ref={titleRef}
          tabIndex={-1}
          className={said ? "sr-only" : "m-0 text-title leading-tight font-bold outline-none"}
        >
          {title}
        </h3>
        <p className="m-0 mt-0.5 text-sub text-muted">{lead}</p>
      </div>
      {action}
    </div>
  )
}

export const Heading = ({ children, hint }: { children: ReactNode; hint?: string | undefined }) => (
  <div className="mt-6 mb-2 px-1">
    <h4 className="m-0 text-name font-semibold">{children}</h4>
    {hint ? <p className="m-0 text-meta text-muted">{hint}</p> : null}
  </div>
)

/** A quiet sentence under a list or a field. */
export const Hint = ({ children }: { children: ReactNode }) => (
  <p className="m-0 mt-2 px-1 text-meta wrap-anywhere text-muted">{children}</p>
)

/** What it costs the owner when others use their Bot: said where they choose who may. */
export const OthersUse = ({ bot }: { bot: Bot }) => {
  const { store } = useSessionState()
  const { computer } = ownerOf(store, bot.id)
  return (
    <div className="mt-3">
      <Note tone="info" icon="laptop">
        {t("bs.othersUse", { name: iso(bot.displayName), computer })}
      </Note>
    </div>
  )
}

const box = "m-0 flex list-none flex-col divide-y divide-rule overflow-hidden rounded-card bg-surface-2 p-0"

export const List = ({ label, children }: { label?: string; children: ReactNode }) => (
  <ul {...(label ? { "aria-label": label } : {})} className={box}>
    {children}
  </ul>
)

export const rowClass = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start text-ink"
/** A row that is pressed. */
export const rowPress = cn(rowClass, pressRow, ringInside)

/** A row's words: what it is, and a quieter line. */
export const Words = ({ title, sub, auto }: { title: ReactNode; sub?: ReactNode; auto?: boolean }) => (
  <span className="flex min-w-0 flex-1 flex-col">
    <span dir={auto ? "auto" : undefined} className="text-body leading-snug wrap-anywhere">
      {title}
    </span>
    {sub ? <span className="text-meta leading-snug wrap-anywhere text-muted">{sub}</span> : null}
  </span>
)

export const Pill = ({ children }: { children: ReactNode }) => (
  <span className="shrink-0 text-meta text-muted">{children}</span>
)

/** A computer's name with its live state; the words beside it say the state too. */
export const ComputerName = ({ name, online }: { name: string; online: boolean }) => (
  <span className="inline-flex max-w-full items-center gap-2">
    <span aria-hidden="true" className={cn("h-2.5 w-2.5 shrink-0 rounded-pill", online ? "bg-ok" : "bg-muted")} />
    <bdi className="min-w-0 wrap-anywhere">{name}</bdi>
  </span>
)

export const Forward = () => <Icon name="chevronRight" size={18} className="text-muted rtl:-scale-x-100" />

/** A row that opens another page. */
export const LinkRow = ({
  title,
  sub,
  icon,
  lead,
  tag,
  auto,
  onClick,
}: {
  title: ReactNode
  sub?: ReactNode
  icon?: IconName
  /** In the icon's place: a photo. */
  lead?: ReactNode
  tag?: string | null
  auto?: boolean
  onClick: () => void
}) => (
  <button type="button" className={rowPress} onClick={onClick}>
    {lead ?? (icon ? <Icon name={icon} size={22} className="text-ink-2" /> : null)}
    <Words title={title} sub={sub} {...(auto ? { auto } : {})} />
    {tag ? <Pill>{tag}</Pill> : null}
    <Forward />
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
  className,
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
  /** A word beside the title. */
  tag?: string | null
  /** What the row's end says, when it isn't the picked option's label. */
  shown?: string
  className?: string
}) => {
  const picked = options.find((o) => o.value === value)?.label
  const current = shown ?? picked ?? ""
  return (
    <Menu
      label={label}
      items={options.map((o) => (o.danger ? o : { ...o, checked: o.value === value }))}
      onPick={pick}
      trigger={
        <button type="button" className={cn(rowPress, "flex-wrap gap-y-0", className)}>
          {lead}
          <span className="flex min-w-[45%] flex-1 flex-col">
            <span className="flex flex-wrap items-center gap-x-2 text-body leading-snug wrap-anywhere">
              {/* Said first, when the title alone doesn't say what is picked here. */}
              {label === title ? null : <span className="sr-only">{label}: </span>}
              <span dir={auto ? "auto" : undefined}>{title}</span>
              {tag ? <Pill>{tag}</Pill> : null}
            </span>
            {sub ? <span className="text-meta leading-snug wrap-anywhere text-muted">{sub}</span> : null}
          </span>
          {/* A long value takes the next line whole, never a cut one. */}
          <span className="ms-auto flex max-w-full items-center gap-1 text-sub text-muted">
            <span dir="auto" className="min-w-0 wrap-anywhere">
              {current}
            </span>
            <Icon name="chevronDown" size={18} />
          </span>
        </button>
      }
    />
  )
}

/** A switch alone at a row's end, with room around it for a finger. */
export const RowSwitch = ({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    className={cn("flex min-h-hit shrink-0 items-center rounded-control px-3", ringInside)}
    onClick={() => {
      haptic("select")
      set(!on)
    }}
  >
    <SwitchMark on={on} />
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
    disabled={disabled === true}
    className={cn(rowPress, "disabled:opacity-55")}
    onClick={() => {
      haptic("select")
      set(!on)
    }}
  >
    <Words title={title} sub={sub} />
    <SwitchMark on={on} />
  </button>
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
    (v) => {
      haptic("select")
      pick(v)
    },
  )
  return (
    <div role={RADIOS} aria-label={label} className={box}>
      {options.map((o, i) => (
        <button key={o.value} {...radio(i)} className={rowPress}>
          <Words title={o.title} sub={o.sub} />
          <Tick on={o.value === value} round />
        </button>
      ))}
    </div>
  )
}

/** One of two or three, each with a drawing of what it does. Three stand under each other with one pane. */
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
  const three = options.length > 2
  return (
    <div
      role={RADIOS}
      aria-label={label}
      className={cn("grid gap-3", three ? "grid-cols-3 max-md:grid-cols-1" : "grid-cols-2")}
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          {...radio(i)}
          disabled={disabled}
          data-choice={o.value}
          className={cn(
            "flex flex-col gap-2 rounded-card border-2 p-2 text-start disabled:opacity-60",
            three && "max-md:flex-row max-md:items-center",
            press,
            o.value === value ? "border-accent bg-accent-soft" : "border-rule",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex h-21 w-full shrink-0 overflow-hidden rounded-control bg-surface-2 p-2",
              three && "max-md:w-36",
            )}
          >
            {o.art}
          </span>
          <span className="flex min-w-0 flex-col px-1.5 pb-1">
            <span className="flex items-center gap-1.5 text-name font-semibold">
              {o.title}
              {o.value === value ? <Icon name="check" size={16} /> : null}
            </span>
            <span className="text-meta text-muted">{o.sub}</span>
          </span>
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
    <div role={RADIOS} aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([v, words], i) => (
        <button
          key={v}
          {...radio(i)}
          className={cn(
            "inline-flex min-h-hit items-center rounded-pill px-4 text-sub",
            press,
            v === value ? "bg-ink font-semibold text-bg" : "bg-surface-2 font-medium text-ink",
          )}
        >
          {words}
        </button>
      ))}
    </div>
  )
}

/** A line of its own that does or opens something small. */
export const TextButton = ({
  icon,
  open,
  children,
  onClick,
  label,
}: {
  icon?: IconName
  /** It opens and closes what is under it. */
  open?: boolean
  children: ReactNode
  onClick: () => void
  label?: string
}) => (
  <button
    type="button"
    {...(label ? { "aria-label": label } : {})}
    {...(open === undefined ? {} : { "aria-expanded": open })}
    className={cn(
      "inline-flex min-h-hit items-center gap-2 self-start rounded-control px-1 text-sub font-semibold text-accent-text",
      press,
    )}
    onClick={onClick}
  >
    {icon ? <Icon name={icon} size={18} /> : null}
    {children}
    {open === undefined ? null : (
      <Icon name="chevronDown" size={18} className={cn("transition-transform duration-snappy", open && "rotate-180")} />
    )}
  </button>
)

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
    <div className="mt-3 flex flex-col">
      <TextButton open={open} onClick={() => setOpen((o) => !o)}>
        {title}
      </TextButton>
      {open ? <div className="flex flex-col gap-3 pt-1">{children}</div> : null}
    </div>
  )
}

/** Something to know, with what to do about it. */
export const Note = ({
  children,
  tone = "warn",
  icon = tone === "warn" ? "info" : "shieldCheck",
  action,
}: {
  children: ReactNode
  tone?: "warn" | "info"
  icon?: IconName
  action?: ReactNode
}) => (
  <div
    role="note"
    className={cn(
      "flex items-start gap-3 rounded-control px-4 py-3 text-sub text-ink",
      tone === "warn" ? "bg-warn-soft" : "border border-rule",
    )}
  >
    <Icon name={icon} size={20} className={cn("mt-px", tone === "warn" ? "text-warn" : "text-ink-2")} />
    <div className="flex min-w-0 flex-1 flex-col items-start gap-2 wrap-anywhere">
      <div className="w-full">{children}</div>
      {action}
    </div>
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
  <Button {...(label ? { "aria-label": label } : {})} className="shrink-0 px-4" onClick={onClick}>
    {children}
  </Button>
)

/** More than one line of text, with its name above and a count near its limit. */
export const TextArea = ({
  label,
  hint,
  hideLabel = false,
  value,
  onChange,
  onBlur,
  rows,
  max,
  placeholder,
  error,
  field,
}: {
  label: string
  hint?: ReactNode
  /** A heading beside it says it already. */
  hideLabel?: boolean
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  rows: number
  max?: number
  placeholder?: string
  error?: string | null
  /** The field itself, to put the focus in it. */
  field?: Ref<HTMLTextAreaElement>
}) => {
  const id = useId()
  const near = max !== undefined && value.length > max * 0.9
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "px-1 text-name font-semibold"}>
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="m-0 -mt-1 px-1 text-meta text-muted">
          {hint}
        </p>
      ) : null}
      <textarea
        {...(field ? { ref: field } : {})}
        id={id}
        rows={rows}
        {...(value === "" ? {} : { dir: "auto" as const })}
        {...(max ? { maxLength: max } : {})}
        {...(placeholder ? { placeholder } : {})}
        {...(error ? { "aria-invalid": true } : {})}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          "w-full min-w-0 resize-y rounded-control border bg-bubble px-4 py-3 text-body leading-normal text-ink outline-none placeholder:text-muted placeholder:opacity-100 focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent",
          error ? "border-danger" : "border-control",
        )}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        onBlur={() => onBlur?.()}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 px-1 text-meta font-semibold text-danger">
          {error}
        </p>
      ) : null}
      {near ? (
        <p
          className={cn("m-0 px-1 text-end text-meta tabular-nums", value.length >= max ? "text-danger" : "text-muted")}
        >
          {t("recipe.chars", { count: value.length, max })}
        </p>
      ) : null}
    </div>
  )
}

/** Over a text field that shows text kept from an earlier visit, whose save failed (`useSavedText`): save it or not. */
export const KeptNote = ({
  field,
}: {
  field: { readonly kept: boolean; readonly sendKept: () => Promise<boolean>; readonly drop: () => void }
}) =>
  field.kept ? (
    <Note
      action={
        <span className="flex flex-wrap gap-2">
          <Button variant="main" onClick={() => void field.sendKept()}>
            {t("common.save")}
          </Button>
          <Button onClick={field.drop}>{t("bs.discard")}</Button>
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
      <b className="font-semibold">{t("bs.loadFailed")}</b> <span dir="auto">{load.error}</span>
    </Note>
  ) : load ? (
    <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-2">
      <Skeleton className="h-14 rounded-card" />
      <Skeleton className="h-14 rounded-card" />
    </div>
  ) : (
    <p className="m-0 rounded-card bg-surface-2 px-4 py-5 text-center text-sub text-muted">{empty}</p>
  )

/** What every page gets: the heading's ref, for the focus. */
export interface PageProps {
  readonly bot: import("@nawah/contracts").Bot
  readonly titleRef: Ref<HTMLHeadingElement>
}
