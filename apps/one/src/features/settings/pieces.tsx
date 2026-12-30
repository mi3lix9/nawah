// What every Settings page is made of: its frame, what a page says at its top, and the few controls only Settings has.
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { useShell } from "../../app/shellContext.ts"
import { back } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  cn,
  Failed,
  Icon,
  IconButton,
  type IconName,
  KeepLive,
  PageHeader,
  PageList,
  Popover,
  press,
  Row,
  RowGroup,
  useInSight,
  useRadios,
} from "../../ui/index.ts"
import { firstField } from "../../ui/firstField.ts"
import { ringInside } from "../../ui/press.ts"
import { SkeletonRows } from "../../ui/Skeleton.tsx"
import { pushRecent } from "@nawah/client"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import type { Loaded } from "./load.ts"
import { useSavedMark } from "./save.ts"
import { findSetting, pageTop } from "./skip.ts"
import { RADIOS } from "../../ui/radio.ts"

const NOTE = "flex items-start gap-3 rounded-card p-3 text-sub"

/** The server doesn't answer: what is set there can't change now. */
export const useOffline = () => useSessionState().connection === "offline"

export const OfflineNote = ({ local }: { local: boolean }) => (
  <div role="status" className={cn(NOTE, "bg-field text-ink-2")}>
    <Icon name="offline" size={20} className="mt-0.5" />
    <span className="min-w-0 flex-1 wrap-anywhere">{t(local ? "set.offlineLocal" : "set.offline")}</span>
  </div>
)

/** Under something that isn't a `Row` and didn't save: what `useSaves` says of it. */
export const NotSaved = ({ error, onRetry }: { error?: string; onRetry?: () => void }) =>
  error ? (
    <RowGroup>
      <Row icon="info" label={t("set.notSavedTitle")} error={error} {...(onRetry ? { onRetry } : {})} />
    </RowGroup>
  ) : null

const COLUMN = "mx-auto w-full max-w-170 px-3"

export interface ListRow {
  readonly key: string
  readonly node: ReactNode
}

/** One page: its header with Back where it is needed, one column, and the same offline, loading and failed look for all. */
export const Page = ({
  title,
  root = false,
  local = false,
  state = "ready",
  onRetry,
  end,
  list,
  children,
}: {
  title: string
  /** It has a row of its own in the list: beside the list it needs no Back. */
  root?: boolean
  /** It belongs to this device: it works offline. */
  local?: boolean
  state?: Loaded
  onRetry?: () => void
  end?: ReactNode
  /** Rows without a limit, after `children`: only those near the screen are drawn. */
  list?: ReadonlyArray<ListRow>
  children: ReactNode
}) => {
  const { single } = useShell()
  const offline = useOffline()
  const saved = useSavedMark()
  const top = (
    <div ref={pageTop as Ref<HTMLDivElement>} tabIndex={-1} className="flex w-full flex-col gap-2 outline-none">
      {offline ? <OfflineNote local={local} /> : null}
      {state === "loading" ? (
        <div className="rounded-card bg-bubble py-2">
          <SkeletonRows rows={5} />
        </div>
      ) : state === "failed" ? (
        <Failed onRetry={onRetry ?? (() => {})} />
      ) : (
        children
      )}
    </div>
  )
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        title={title}
        {...(root && !single ? {} : { onBack: back })}
        className="max-w-170"
        end={
          <>
            <span role="status" className="flex shrink-0 items-center gap-1 px-2 text-meta font-semibold text-ink-2">
              {saved ? (
                <>
                  <Icon name="check" size={16} className="text-ok" />
                  {/* On the narrowest phones the tick says it, so the title keeps its words whole. */}
                  <span className="max-[359px]:sr-only">{t("set.saved")}</span>
                </>
              ) : null}
            </span>
            {end}
            {single ? <IconButton label={t("set.search")} icon="search" onClick={findSetting} /> : null}
          </>
        }
      />
      {list && state === "ready" ? (
        <PageList
          items={list}
          itemKey={(row) => row.key}
          estimatedRowHeight={56}
          overscan={6}
          header={<div className={cn(COLUMN, "pt-1 pb-2")}>{top}</div>}
          footer={<div className="h-10" />}
          renderItem={(row, i) => (
            <div className={COLUMN}>
              <div
                className={cn(
                  "overflow-hidden bg-bubble",
                  i === 0 ? "rounded-t-card" : "border-t border-glass-border",
                  i === list.length - 1 && "rounded-b-card",
                )}
              >
                {row.node}
              </div>
            </div>
          )}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <KeepLive />
          <div className={cn(COLUMN, "pt-1 pb-10")}>{top}</div>
        </div>
      )}
    </section>
  )
}

/** The one sentence that says what the page is for. */
export const Lead = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn("m-0 px-3 py-1 text-sub wrap-anywhere text-ink-2", className)}>{children}</p>
)

/** Something to know before the settings under it, with the one thing to do about it. */
export const Note = ({
  icon,
  title,
  children,
  action,
  warn = false,
}: {
  icon: IconName
  title: string
  children: ReactNode
  action?: ReactNode
  warn?: boolean
}) => (
  <div className={cn(NOTE, warn ? "bg-warn-soft" : "bg-field", "text-ink")}>
    <Icon name={icon} size={22} className={cn("mt-0.5", warn && "text-warn")} />
    <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
      <p className="m-0 wrap-anywhere">
        <b className="block font-semibold">{title}</b>
        {children}
      </p>
      {action}
    </div>
  </div>
)

/** A card on the accent's own tint: what something does now, in words. */
export const Says = ({ children, live = false }: { children: ReactNode; live?: boolean }) => (
  <div
    {...(live ? { "aria-live": "polite" as const } : {})}
    className="flex flex-col items-start gap-1 rounded-card bg-accent-soft p-4 text-name wrap-anywhere text-ink"
  >
    {children}
  </div>
)

/** Up and Down for something in an order; Alt with an arrow key does the same from either. The focus goes with it. */
export const Moves = ({
  name,
  index,
  count,
  onMove,
}: {
  name: string
  index: number
  count: number
  onMove: (to: number) => void
}) => {
  const box = useRef<HTMLSpanElement>(null)
  const go = (by: -1 | 1) => {
    const to = index + by
    if (to < 0 || to >= count) return
    onMove(to)
    // The row has moved in the page, and a moved element loses the focus.
    setTimeout(() => {
      const buttons = (box.current as { children?: ArrayLike<{ focus?: () => void }> } | null)?.children
      buttons?.[by < 0 ? 0 : 1]?.focus?.()
    })
  }
  const button = (by: -1 | 1) => {
    const off = by < 0 ? index === 0 : index === count - 1
    return (
      <button
        type="button"
        aria-label={t(by < 0 ? "set.moveUp" : "set.moveDown", { name })}
        aria-disabled={off}
        className={cn(
          "inline-flex h-hit w-hit shrink-0 items-center justify-center rounded-pill text-ink",
          press,
          off && "opacity-40",
        )}
        onClick={() => go(by)}
        onKeyDown={(e) => {
          if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return
          e.preventDefault()
          go(e.key === "ArrowUp" ? -1 : 1)
        }}
      >
        <Icon name={by < 0 ? "arrowUp" : "arrowDown"} size={20} />
      </button>
    )
  }
  return (
    <span ref={box} className="flex shrink-0">
      {button(-1)}
      {button(1)}
    </span>
  )
}

/** An emoji that opens every emoji. */
export const EmojiButton = ({
  emoji,
  onPick,
  onNone,
}: {
  emoji: string | null
  onPick: (emoji: string) => void
  /** It may have none. */
  onNone?: () => void
}) => {
  const [open, setOpen] = useState(false)
  const recent = useUi((u) => u.recentEmoji)
  return (
    <Popover
      label={t("chooseEmoji")}
      open={open}
      onOpenChange={setOpen}
      align="start"
      className="flex h-80 w-85 max-w-full flex-col overflow-hidden p-0"
      trigger={
        <button
          type="button"
          aria-label={t("chooseEmoji")}
          className={cn(
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-field text-emoji text-ink-2",
            press,
          )}
        >
          {emoji ?? <Icon name="smile" size={24} />}
        </button>
      }
    >
      <EmojiPicker
        recent={recent}
        onPick={(e) => {
          onPick(e)
          setUi((u) => ({ recentEmoji: pushRecent(u.recentEmoji, e) }))
          setOpen(false)
        }}
      />
      {onNone && emoji ? (
        <button
          type="button"
          className="flex min-h-hit shrink-0 items-center justify-center border-t border-rule text-sub text-ink-2"
          onClick={() => {
            onNone()
            setOpen(false)
          }}
        >
          {t("folders.noEmoji")}
        </button>
      ) : null}
    </Popover>
  )
}

const input =
  "h-12 w-full min-w-0 flex-1 rounded-control border border-control bg-bubble px-4 text-body text-ink outline-none placeholder:text-muted placeholder:opacity-100 focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent"

/** An emoji and the words beside it: a status, a rule set, a place. */
export const EmojiField = ({
  emoji,
  onEmoji,
  onNone,
  label,
  placeholder = label,
  value,
  onChange,
  max,
  autoFocus,
  error,
  tries = 0,
}: {
  emoji: string | null
  onEmoji: (emoji: string) => void
  onNone?: () => void
  label: string
  placeholder?: string
  value: string
  onChange: (value: string) => void
  max: number
  autoFocus?: boolean
  error?: string | null
  /** How often its button was pressed: each time, what is wrong comes into sight. */
  tries?: number
}) => {
  const said = useInSight<HTMLParagraphElement>(tries)
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2">
      <div className="flex items-center gap-2">
        <EmojiButton emoji={emoji} onPick={onEmoji} {...(onNone ? { onNone } : {})} />
        <input
          aria-label={label}
          aria-invalid={error ? true : undefined}
          placeholder={placeholder}
          maxLength={max}
          {...(value === "" ? {} : { dir: "auto" as const })}
          {...(autoFocus ? { "data-autofocus": "", ...firstField({ "data-autofocus": "" }) } : {})}
          className={cn(input, error && "border-danger")}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      </div>
      {error ? (
        // Above it stands the field, which comes into sight with it.
        <p ref={said} role="alert" className="m-0 scroll-mt-16 px-1 text-meta wrap-anywhere text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

const chip =
  "inline-flex min-h-hit items-center gap-1.5 rounded-pill px-4 text-start text-sub font-medium wrap-anywhere"

/** One of a few short answers, as chips that wrap: none is ever cut. */
export const ChipChoice = <V extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string
  value: V | null
  options: ReadonlyArray<readonly [V, string]>
  onPick: (value: V) => void
}) => {
  const radio = useRadios(
    options.map(([v]) => v),
    value,
    onPick,
  )
  return (
    <div role={RADIOS} aria-label={label} className="flex flex-wrap gap-2 px-3 py-1">
      {options.map(([v, words], i) => (
        <button key={v} {...radio(i)} className={cn(chip, press, v === value ? "bg-ink text-bg" : "bg-field text-ink")}>
          {words}
        </button>
      ))}
    </div>
  )
}

/** Something to press among chips. */
export const ChipButton = ({
  children,
  on = false,
  accent = false,
  disabled = false,
  onClick,
}: {
  children: ReactNode
  on?: boolean
  /** It leads to more, and applies nothing by itself. */
  accent?: boolean
  disabled?: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    disabled={disabled}
    {...(accent ? {} : { "aria-pressed": on })}
    className={cn(
      chip,
      press,
      on ? "bg-ink text-bg" : "bg-field text-ink",
      accent && "font-semibold text-accent-text",
      disabled && "opacity-50",
      ringInside,
    )}
    onClick={onClick}
  >
    {children}
  </button>
)

/** An emoji in the place of a row's icon. */
export const EmojiLead = ({ emoji }: { emoji: string }) => (
  <span aria-hidden="true" className="flex w-7 shrink-0 justify-center text-heading leading-none">
    {emoji}
  </span>
)

/** Steps to take somewhere else, numbered. */
export const Steps = ({ steps }: { steps: ReadonlyArray<ReactNode> }) => (
  <ol className="m-0 flex list-none flex-col gap-3 px-4 py-2">
    {steps.map((step, i) => (
      <li key={i} className="flex items-start gap-3 text-body text-ink">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-accent-soft text-meta font-bold text-accent-text"
        >
          {i + 1}
        </span>
        <span className="min-w-0 flex-1 pt-0.5 wrap-anywhere">{step}</span>
      </li>
    ))}
  </ol>
)

/** Hands `save` what was typed once the typing stops, and at once when the page goes. */
export const useSaveSoon = <A,>(save: (value: A) => void, ms = 700) => {
  const waiting = useRef<{ readonly value: A; readonly timer: ReturnType<typeof setTimeout> } | null>(null)
  const last = useRef(save)
  last.current = save
  const flush = () => {
    const w = waiting.current
    if (!w) return
    clearTimeout(w.timer)
    waiting.current = null
    last.current(w.value)
  }
  useEffect(() => flush, [])
  const cancel = () => {
    if (waiting.current) clearTimeout(waiting.current.timer)
    waiting.current = null
  }
  return {
    soon: (value: A) => {
      cancel()
      waiting.current = { value, timer: setTimeout(flush, ms) }
    },
    cancel,
  }
}

/** A name that saves as I stop typing. It shows what I typed until then, and after that what is saved.
 *  `refused`: the server said no to these words, so they stay to be changed. */
export const useSavedName = (saved: string, save: (name: string) => void, refused = false) => {
  const [typed, setTyped] = useState<{ readonly text: string; readonly waits: boolean } | null>(null)
  const { soon, cancel } = useSaveSoon((name: string) => {
    setTyped((x) => x && { ...x, waits: false })
    save(name)
  })
  // Once it is sent, only spaces at its ends may differ from what is saved.
  const value = typed && (typed.waits || refused || typed.text.trim() === saved.trim()) ? typed.text : saved
  return {
    value,
    onChange: (text: string) => {
      setTyped({ text, waits: true })
      const name = text.trim()
      if (name === "") cancel()
      else soon(name)
    },
  }
}
