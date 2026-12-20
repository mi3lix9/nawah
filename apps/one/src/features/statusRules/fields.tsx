// Form parts the rule editor and the preset setup share. Drawn with the kit, the same on web and phones.
import { weekOrder } from "@nawah/client"
import { intlTag } from "@nawah/ui/i18n"
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn, Icon, Select } from "../../ui/index.ts"
import { clockWords, dayShort } from "./words.ts"

/** Seven day chips, in the order this work week reads. */
export const DayChips = ({
  label,
  days,
  order,
  onChange,
}: {
  label: string
  days: ReadonlyArray<number>
  /** The work week that sets the order (Sunday or Monday first). */
  order: ReadonlyArray<number>
  onChange: (days: Array<number>) => void
}) => (
  <div role="group" aria-label={label} className="flex gap-0.5 sm:gap-1">
    {weekOrder(order).map((d) => {
      const on = days.includes(d)
      return (
        <button
          key={d}
          type="button"
          aria-pressed={on}
          aria-label={dayShort(d)}
          onClick={() => onChange(on ? days.filter((x) => x !== d) : [...days, d].sort())}
          className={cn(
            "flex h-9 min-w-0 flex-1 items-center justify-center rounded-lg border px-0.5 text-xs font-medium transition-colors",
            on
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
              : "border-[var(--rule)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
          )}
        >
          <span className="truncate">{dayShort(d)}</span>
        </button>
      )
    })}
  </div>
)

const pad = (n: number) => String(n).padStart(2, "0")
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`)

/** A clock time, every half hour (and the current value, when it's in between). */
export const TimeSelect = ({ label, value, onPick }: { label: string; value: string; onPick: (v: string) => void }) => (
  <Select
    label={label}
    value={value}
    options={(TIMES.includes(value) ? TIMES : [...TIMES, value].sort()).map((v) => ({
      value: v,
      label: clockWords(v),
    }))}
    onPick={onPick}
  />
)

/** A local date-time ("YYYY-MM-DDTHH:MM"): a day with ‹ › and a time. */
export const DateTimeField = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) => {
  const day = new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)))
  const time = value.slice(11, 16)
  const shift = (by: number) => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() + by)
    onChange(`${localDate(d)}T${time}`)
  }
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <div className="flex items-center gap-2">
        <div className="flex h-9 min-w-0 flex-1 items-center rounded-md border border-[var(--rule)] shadow-xs">
          <button
            type="button"
            aria-label={t("rules.dayBefore")}
            onClick={() => shift(-1)}
            className="flex h-full w-9 items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <Icon name="chevronLeft" size={16} className="rtl:-scale-x-100" />
          </button>
          <span className="min-w-0 flex-1 truncate text-center font-normal">
            {day.toLocaleDateString(intlTag(), { weekday: "short", month: "short", day: "numeric" })}
          </span>
          <button
            type="button"
            aria-label={t("rules.dayAfter")}
            onClick={() => shift(1)}
            className="flex h-full w-9 items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <Icon name="chevronRight" size={16} className="rtl:-scale-x-100" />
          </button>
        </div>
        <div className="w-32 shrink-0 [&>div>span]:sr-only">
          <TimeSelect label={t("rules.time")} value={time} onPick={(v) => onChange(`${value.slice(0, 10)}T${v}`)} />
        </div>
      </div>
    </div>
  )
}

export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** One editor section: a small heading (When, Only, Set, Until) over a bordered card. */
export const Block = ({ title, icon, children }: { title: string; icon?: string; children: ReactNode }) => (
  <section aria-label={title} className="flex flex-col gap-2">
    <h3 className="px-1 text-[13px] font-medium text-[var(--muted)]">
      {icon ? <span aria-hidden="true">{`${icon} `}</span> : null}
      {title}
    </h3>
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3.5 shadow-xs">
      {children}
    </div>
  </section>
)

/** A label and a sub line, with a switch at the end. */
export const SwitchLine = ({ label, sub, control }: { label: string; sub?: string; control: ReactNode }) => (
  <div className="flex items-center gap-3">
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{label}</span>
      {sub ? <span className="block text-xs text-[var(--muted)]">{sub}</span> : null}
    </span>
    {control}
  </div>
)
