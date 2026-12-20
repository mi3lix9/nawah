import type {
  PlaceId,
  ScheduleWindow,
  StatusRule,
  StatusRuleGroup,
  StatusRuleGroupDraft,
  StatusRuleGroupId,
  StatusRuleId,
} from "@nawah/contracts"

// Status rule presets (specs/status-rules/SPEC.md): one tap installs a group of rules. Shared by web and phone.

export type PresetArea = "work" | "life" | "study"
/** Where a preset's group goes in my list: short events above long ones. */
export type PresetRank = 0 | 1 | 2

/** The places a preset can use. */
export type PresetPlaceRole = "office" | "home" | "gym" | "campus"

export interface PresetParams {
  /** 0 = Sunday … 6 = Saturday. */
  readonly workDays: ReadonlyArray<number>
  readonly places: Partial<Record<PresetPlaceRole, PlaceId>>
}

/** The words a preset writes into the rules, in the app's language. */
export type PresetText = (key: PresetTextKey) => string

export const PRESET_TEXT_EN = {
  "hybrid.name": "Hybrid work",
  "office.name": "Office",
  "remote.name": "Remote",
  "shifts.name": "Shifts",
  "focus.name": "Focus",
  "sleep.name": "Sleep",
  "gym.name": "Gym",
  "commute.name": "Commute",
  "family.name": "Family time",
  "classes.name": "Classes",
  "rule.lunch": "Lunch",
  "rule.onSite": "On site",
  "rule.remote": "Working remotely",
  "rule.offWork": "Off work",
  "rule.weekend": "Weekend",
  "rule.onShift": "On shift",
  "rule.focus": "Focusing",
  "rule.sleep": "Sleeping",
  "rule.gym": "At the gym",
  "rule.toWork": "On the way to work",
  "rule.toHome": "On the way home",
  "rule.family": "Family time",
  "rule.inClass": "In class",
} as const
export type PresetTextKey = keyof typeof PRESET_TEXT_EN

export interface StatusPreset {
  readonly id: string
  readonly area: PresetArea
  readonly emoji: string
  readonly rank: PresetRank
  /** Places it must have to work at all. */
  readonly needs: ReadonlyArray<PresetPlaceRole>
  /** Places it uses when I have them. */
  readonly uses: ReadonlyArray<PresetPlaceRole>
  readonly build: (params: PresetParams, text: PresetText) => StatusRuleGroupDraft
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

/** A fresh rule id. */
export const newRuleId = (): StatusRuleId =>
  `sr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` as StatusRuleId

const win = (days: ReadonlyArray<number>, start: string, end: string): ScheduleWindow => ({
  days: [...days].sort(),
  start,
  end,
})

const rule = (
  name: string,
  emoji: string,
  when: StatusRule["when"],
  set: { dnd?: boolean; away?: boolean } = {},
  extra: { only?: ScheduleWindow; maxMinutes?: number } = {},
): StatusRule => ({
  id: newRuleId(),
  name,
  emoji,
  enabled: true,
  when,
  only: extra.only ?? null,
  set: { emoji, text: name, dnd: set.dnd ?? false, away: set.away ?? false },
  maxMinutes: extra.maxMinutes ?? null,
})

const schedule = (days: ReadonlyArray<number>, start: string, end: string): StatusRule["when"] => ({
  _tag: "schedule",
  ...win(days, start, end),
})

const offDays = (workDays: ReadonlyArray<number>) => ALL_DAYS.filter((d) => !workDays.includes(d))

/** Off work in the evening and night, and whole days off. */
const offRules = (p: PresetParams, text: PresetText): Array<StatusRule> => {
  const off = offDays(p.workDays)
  return [
    rule(text("rule.offWork"), "🌙", schedule(p.workDays, "17:00", "09:00"), { dnd: true }),
    ...(off.length > 0 ? [rule(text("rule.weekend"), "🌴", schedule(off, "00:00", "00:00"), { dnd: true })] : []),
  ]
}

const lunch = (p: PresetParams, text: PresetText) =>
  rule(text("rule.lunch"), "☕", schedule(p.workDays, "12:30", "13:30"), { away: true })

const onSite = (p: PresetParams, text: PresetText, office: PlaceId) =>
  rule(text("rule.onSite"), "🏢", { _tag: "place", placeId: office }, {}, { only: win(p.workDays, "07:00", "18:00") })

const draft = (id: string, emoji: string, text: PresetText, rules: Array<StatusRule>): StatusRuleGroupDraft => ({
  name: text(`${id}.name` as PresetTextKey),
  emoji,
  presetId: id,
  enabled: true,
  rules,
})

export const STATUS_PRESETS: ReadonlyArray<StatusPreset> = [
  {
    id: "hybrid",
    area: "work",
    emoji: "🔀",
    rank: 1,
    needs: [],
    uses: ["office"],
    build: (p, text) =>
      draft("hybrid", "🔀", text, [
        lunch(p, text),
        ...(p.places.office ? [onSite(p, text, p.places.office)] : []),
        rule(text("rule.remote"), "🏠", schedule(p.workDays, "09:00", "17:00")),
        ...offRules(p, text),
      ]),
  },
  {
    id: "office",
    area: "work",
    emoji: "🏢",
    rank: 1,
    needs: ["office"],
    uses: ["office"],
    build: (p, text) =>
      draft("office", "🏢", text, [lunch(p, text), onSite(p, text, p.places.office!), ...offRules(p, text)]),
  },
  {
    id: "remote",
    area: "work",
    emoji: "🏠",
    rank: 1,
    needs: [],
    uses: [],
    build: (p, text) =>
      draft("remote", "🏠", text, [
        lunch(p, text),
        rule(text("rule.remote"), "🏠", schedule(p.workDays, "09:00", "17:00")),
        ...offRules(p, text),
      ]),
  },
  {
    id: "shifts",
    area: "work",
    emoji: "🔁",
    rank: 1,
    needs: [],
    uses: [],
    build: (p, text) =>
      draft("shifts", "🔁", text, [rule(text("rule.onShift"), "🔁", schedule(p.workDays, "07:00", "15:00"))]),
  },
  {
    id: "focus",
    area: "work",
    emoji: "🎯",
    rank: 0,
    needs: [],
    uses: [],
    build: (p, text) =>
      draft("focus", "🎯", text, [
        rule(text("rule.focus"), "🎯", schedule(p.workDays, "09:00", "11:00"), { dnd: true }),
      ]),
  },
  {
    id: "sleep",
    area: "life",
    emoji: "😴",
    rank: 2,
    needs: [],
    uses: [],
    build: (_p, text) =>
      draft("sleep", "😴", text, [rule(text("rule.sleep"), "😴", schedule(ALL_DAYS, "23:00", "07:00"), { dnd: true })]),
  },
  {
    id: "gym",
    area: "life",
    emoji: "🏋️",
    rank: 0,
    needs: ["gym"],
    uses: ["gym"],
    build: (p, text) =>
      draft("gym", "🏋️", text, [
        rule(text("rule.gym"), "🏋️", { _tag: "place", placeId: p.places.gym! }, { dnd: true }, { maxMinutes: 180 }),
      ]),
  },
  {
    id: "commute",
    area: "life",
    emoji: "🚗",
    rank: 0,
    needs: ["home", "office"],
    uses: ["home", "office"],
    build: (p, text) =>
      draft("commute", "🚗", text, [
        rule(text("rule.toWork"), "🚗", {
          _tag: "between",
          fromPlaceId: p.places.home!,
          toPlaceId: p.places.office!,
          maxMinutes: 60,
        }),
        rule(text("rule.toHome"), "🚗", {
          _tag: "between",
          fromPlaceId: p.places.office!,
          toPlaceId: p.places.home!,
          maxMinutes: 60,
        }),
      ]),
  },
  {
    id: "family",
    area: "life",
    emoji: "👨‍👩‍👧",
    rank: 0,
    needs: [],
    uses: ["home"],
    build: (p, text) =>
      draft("family", "👨‍👩‍👧", text, [
        p.places.home
          ? rule(
              text("rule.family"),
              "👨‍👩‍👧",
              { _tag: "place", placeId: p.places.home },
              { dnd: true },
              { only: win(ALL_DAYS, "18:00", "22:00") },
            )
          : rule(text("rule.family"), "👨‍👩‍👧", schedule(ALL_DAYS, "18:00", "22:00"), { dnd: true }),
      ]),
  },
  {
    id: "classes",
    area: "study",
    emoji: "🎓",
    rank: 1,
    needs: [],
    uses: ["campus"],
    build: (p, text) =>
      draft("classes", "🎓", text, [
        p.places.campus
          ? rule(
              text("rule.inClass"),
              "🎓",
              { _tag: "place", placeId: p.places.campus },
              { dnd: true },
              { only: win(p.workDays, "08:00", "14:00") },
            )
          : rule(text("rule.inClass"), "🎓", schedule(p.workDays, "08:00", "14:00"), { dnd: true }),
      ]),
  },
]

export const presetById = (id: string | null): StatusPreset | undefined => STATUS_PRESETS.find((p) => p.id === id)

/** A hand-made group sits in the middle. */
export const groupRank = (g: Pick<StatusRuleGroup, "presetId">): PresetRank => presetById(g.presetId)?.rank ?? 1

/**
 * The order after adding a group of `rank` at the end: it moves up to just after the last group of the same or a
 * higher place (lower rank number), so Gym lands above Hybrid work and Sleep stays last.
 */
export const orderWithNew = (
  groups: ReadonlyArray<Pick<StatusRuleGroup, "id" | "presetId">>,
  newId: StatusRuleGroupId,
  rank: PresetRank,
): Array<StatusRuleGroupId> => {
  const rest = groups.filter((g) => g.id !== newId)
  let at = rest.length
  while (at > 0 && groupRank(rest[at - 1]!) > rank) at--
  const ids = rest.map((g) => g.id)
  ids.splice(at, 0, newId)
  return ids
}

/** Countries whose work week runs Sunday to Thursday. */
const SUN_THU = new Set(["SA", "KW", "QA", "BH", "OM", "JO", "EG", "IL", "IQ", "DZ", "LY", "SD", "SY", "YE"])
const ZONE_COUNTRY: Record<string, string> = {
  "Asia/Riyadh": "SA",
  "Asia/Kuwait": "KW",
  "Asia/Qatar": "QA",
  "Asia/Bahrain": "BH",
  "Asia/Muscat": "OM",
  "Asia/Amman": "JO",
  "Africa/Cairo": "EG",
  "Asia/Jerusalem": "IL",
  "Asia/Tel_Aviv": "IL",
  "Asia/Baghdad": "IQ",
  "Africa/Algiers": "DZ",
  "Africa/Tripoli": "LY",
  "Africa/Khartoum": "SD",
  "Asia/Damascus": "SY",
  "Asia/Aden": "YE",
}

/** The device's country: from its time zone first (people often run phones in English abroad), else the locale. */
export const deviceRegion = (timeZone: string | undefined, locale: string | undefined): string | null => {
  const byZone = timeZone ? ZONE_COUNTRY[timeZone] : undefined
  if (byZone) return byZone
  const m = locale?.match(/[-_]([A-Za-z]{2})(?:$|[-_])/)
  return m ? m[1]!.toUpperCase() : null
}

/** The default work week for a region: Sun–Thu where that is the norm, Mon–Fri elsewhere. */
export const defaultWorkDays = (region: string | null): Array<number> =>
  region && SUN_THU.has(region) ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5]
