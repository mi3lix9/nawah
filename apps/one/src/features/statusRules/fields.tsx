// What a rule is made of: days, times and dates. The Bot's tasks and Connections use them too.
import { weekOrder } from "@nawah/client"
import { intlTag } from "@nawah/ui/i18n"
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn, IconButton, press, Section, Select } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"
import { clockWords, dayName, dayShort } from "./words.ts"

/** Seven days, in the order this work week reads. A narrow window wraps them: a day is never cut. */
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
  <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(44px,1fr))] gap-0.5">
    {weekOrder(order).map((d) => {
      const on = days.includes(d)
      return (
        <button
          key={d}
          type="button"
          aria-pressed={on}
          onClick={() => onChange(on ? days.filter((x) => x !== d) : [...days, d].sort())}
          className={cn(
            "flex min-h-12 items-center justify-center rounded-control text-label font-semibold whitespace-nowrap md:text-aside",
            on ? "bg-accent text-accent-ink" : "bg-field text-ink",
            press,
            ringInside,
          )}
        >
          <span aria-hidden="true">{dayShort(d)}</span>
          <span className="sr-only">{dayName(d)}</span>
        </button>
      )
    })}
  </div>
)

const pad = (n: number) => String(n).padStart(2, "0")
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`)

/** A clock time, every half hour (and the current one, when it's in between). */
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

/** A local date-time ("YYYY-MM-DDTHH:MM"): a day with a step to either side, and a time. */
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
  const shift = (by: number) => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() + by)
    onChange(`${localDate(d)}T${value.slice(11, 16)}`)
  }
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="px-1 text-sub font-semibold text-ink">
        {label}
      </span>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-h-12 min-w-52 flex-1 items-center rounded-control border border-control bg-bubble">
          <IconButton
            label={t("rules.dayBefore")}
            icon="chevronLeft"
            className="rtl:-scale-x-100"
            onClick={() => shift(-1)}
          />
          <span aria-live="polite" className="min-w-0 flex-1 text-center text-body">
            {day.toLocaleDateString(intlTag(), { weekday: "short", month: "short", day: "numeric" })}
          </span>
          <IconButton
            label={t("rules.dayAfter")}
            icon="chevronRight"
            className="rtl:-scale-x-100"
            onClick={() => shift(1)}
          />
        </div>
        <div className="min-w-32 flex-1 [&>div>span]:sr-only">
          <TimeSelect
            label={t("rules.time")}
            value={value.slice(11, 16)}
            onPick={(v) => onChange(`${value.slice(0, 10)}T${v}`)}
          />
        </div>
      </div>
    </div>
  )
}

export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** One part of a form: its heading over a card. */
export const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <Section title={title}>
    <div className="flex flex-col gap-3 rounded-card bg-field p-3">{children}</div>
  </Section>
)

/** A name and a sentence under it, with its switch at the end. */
export const SwitchLine = ({ label, sub, control }: { label: string; sub?: string; control: ReactNode }) => (
  <div className="flex items-center gap-3">
    <span className="min-w-0 flex-1">
      <span className="block text-body leading-snug wrap-anywhere">{label}</span>
      {sub ? <span className="block text-meta wrap-anywhere text-muted">{sub}</span> : null}
    </span>
    {control}
  </div>
)
