// How status rules read: days, times, triggers and a group's summary line, in the app's language.
import {
  type PresetPlaceRole,
  type PresetText,
  type PresetTextKey,
  type StatusPreset,
  timeLabel,
  weekOrder,
} from "@nawah/client"
import type { Place, ScheduleWindow, StatusRule, StatusRuleGroup } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { type AllKey, iso, t } from "../../i18n.ts"

/** A preset's words in the app's language. */
export const presetText: PresetText = (key: PresetTextKey) => t(`preset.${key}` as AllKey)

export const presetName = (p: StatusPreset) => presetText(`${p.id}.name` as PresetTextKey)
export const presetSub = (p: StatusPreset) => t(`rules.preset.${p.id}` as AllKey)
export const roleName = (r: PresetPlaceRole) => t(`rules.role.${r}` as AllKey)

export const dayShort = (d: number) => t(`rules.day${d}` as AllKey)
/** The whole name. August 2, 2026 is a Sunday. */
export const dayName = (d: number) => new Date(2026, 7, 2 + d).toLocaleDateString(intlTag(), { weekday: "long" })

/** "Every day", "Sun–Thu", "Mon, Wed". Runs of 3+ days read as a range. */
export const daysWords = (days: ReadonlyArray<number>): string => {
  if (days.length === 7) return t("rules.everyDay")
  const order = weekOrder(days)
  const on = order.filter((d) => days.includes(d))
  const runs: Array<Array<number>> = []
  for (const d of on) {
    const last = runs.at(-1)
    if (last && order.indexOf(d) === order.indexOf(last.at(-1)!) + 1) last.push(d)
    else runs.push([d])
  }
  return runs
    .flatMap((r) => (r.length >= 3 ? [`${dayShort(r[0]!)}–${dayShort(r.at(-1)!)}`] : r.map(dayShort)))
    .join(t("rules.listSep"))
}

/** "12:30" in the app's clock. */
export const clockWords = (hhmm: string) => {
  const d = new Date(2000, 0, 1, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)))
  return d.toLocaleTimeString(intlTag(), { hour: "2-digit", minute: "2-digit" })
}

export const windowWords = (w: ScheduleWindow) =>
  w.start === w.end
    ? `${daysWords(w.days)}${t("rules.listSep")}${t("rules.allDay")}`
    : `${daysWords(w.days)}${t("rules.listSep")}${clockWords(w.start)}–${clockWords(w.end)}`

export const localWords = (s: string) =>
  new Date(
    Number(s.slice(0, 4)),
    Number(s.slice(5, 7)) - 1,
    Number(s.slice(8, 10)),
    Number(s.slice(11, 13)),
    Number(s.slice(14, 16)),
  ).toLocaleString(intlTag(), { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })

export const placeWords = (places: ReadonlyArray<Place>, id: string) => {
  const p = places.find((x) => x.id === id)
  // Not chosen yet, in a rule being made.
  if (id === "") return t("rules.somePlace")
  return p ? `${p.emoji} ${iso(p.name)}` : t("rules.unknownPlace")
}

/** "1 h 30 min". */
export const minutesWords = (m: number) => {
  const h = Math.floor(m / 60)
  const min = m % 60
  return [h ? t("rules.hours", { count: h }) : null, min ? t("rules.minutes", { count: min }) : null]
    .filter(Boolean)
    .join(" ")
}

/** The rule's When, in a line: "Sun–Thu, 09:00–17:00", "At 🏢 Office", "🏠 Home → 🏢 Office". */
export const whenWords = (r: StatusRule, places: ReadonlyArray<Place>): string => {
  const w = r.when
  switch (w._tag) {
    case "schedule":
      return windowWords(w)
    case "date":
      return `${localWords(w.from)} – ${localWords(w.to)}`
    case "place":
      return t("rules.atPlace", { place: placeWords(places, w.placeId) })
    case "between":
      // One piece, left to right as its arrow, also in an Arabic line.
      return `\u2066${placeWords(places, w.fromPlaceId)} → ${placeWords(places, w.toPlaceId)}\u2069`
  }
}

/** The whole rule's When as a sentence, at the top of its page. */
export const saysWords = (r: StatusRule, places: ReadonlyArray<Place>): string => {
  const w = r.when
  switch (w._tag) {
    case "schedule":
      return w.start === w.end
        ? windowWords(w)
        : t("rules.saysTimes", { days: daysWords(w.days), start: clockWords(w.start), end: clockWords(w.end) })
    case "date":
      return t("rules.saysDate", { from: localWords(w.from), to: localWords(w.to) })
    case "place":
      return t("rules.saysPlace", { place: placeWords(places, w.placeId) })
    case "between":
      return t("rules.saysBetween", {
        from: placeWords(places, w.fromPlaceId),
        to: placeWords(places, w.toPlaceId),
      })
  }
}

/** The rule in a line: when, then what it adds (only, DND, Away, a cap). */
export const ruleLine = (r: StatusRule, places: ReadonlyArray<Place>): string =>
  [
    whenWords(r, places),
    r.only ? windowWords(r.only) : null,
    r.set.dnd ? t("presence.dnd") : null,
    r.set.away ? t("rules.awayShort") : null,
    r.maxMinutes !== null ? t("rules.atMost", { time: minutesWords(r.maxMinutes) }) : null,
  ]
    .filter(Boolean)
    .join(" · ")

/** The rule's status text alone, for rows that show its emoji apart. */
export const ruleText = (r: StatusRule) => r.set.text || r.name

export const ruleStatusWords = (r: StatusRule) => [r.set.emoji, r.set.text].filter(Boolean).join(" ") || r.name

/** The group's line in the list: "4 rules · Sun–Thu", or its one rule's line. */
export const groupLine = (g: StatusRuleGroup, places: ReadonlyArray<Place>): string => {
  const on = g.rules.filter((r) => r.enabled)
  if (g.rules.length === 1) return ruleLine(g.rules[0]!, places)
  const days = [...new Set(on.flatMap((r) => (r.when._tag === "schedule" ? r.when.days : [])))]
  const work = on.find((r) => r.when._tag === "schedule" && r.when.days.length < 7)
  return [
    t("rules.count", { count: g.rules.length }),
    work && work.when._tag === "schedule" ? daysWords(work.when.days) : days.length === 7 ? t("rules.everyDay") : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** A moment, as "14:30" today or "Tue 09:00" otherwise. */
export const momentWords = (at: number, now: number = Date.now()) => {
  const d = new Date(at)
  if (d.toDateString() === new Date(now).toDateString()) return timeLabel(at)
  return d.toLocaleString(intlTag(), { weekday: "short", hour: "2-digit", minute: "2-digit" })
}
