import { Effect, Schema } from "effect"
import { Millis } from "./ids.ts"

// Status rules (specs/status-rules/SPEC.md): When something happens → set a status → until it ends.
// They belong to my account; `StatusRulesChanged` keeps every app of mine in step. Others only ever see the status
// they set, never that a rule set it.

/** A rule group (`sg_…`): a preset's rules, or one rule I made by hand. */
export const StatusRuleGroupId = Schema.String.pipe(Schema.brand("StatusRuleGroupId"))
export type StatusRuleGroupId = typeof StatusRuleGroupId.Type
/** A rule (`sr_…`), unique within my account. */
export const StatusRuleId = Schema.String.pipe(Schema.brand("StatusRuleId"))
export type StatusRuleId = typeof StatusRuleId.Type
/** A place (`pl_…`). Its pin (coordinates) lives only on the phone that made it, never on the server. */
export const PlaceId = Schema.String.pipe(Schema.brand("PlaceId"))
export type PlaceId = typeof PlaceId.Type

export const MAX_RULE_GROUPS = 30
export const MAX_RULES_PER_GROUP = 10
/** iOS watches at most 20 regions per app. */
export const MAX_PLACES = 20
/** A place signal older than this is ignored, so a dead phone never leaves me "At the gym". */
export const PLACE_STALE_MS = 12 * 60 * 60 * 1000
export const PLACE_RADII = [100, 200, 500] as const

/** `HH:MM`, 00:00–23:59. */
export const ClockTime = Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/))
/** A local date-time, `YYYY-MM-DDTHH:MM`, read in my time zone. */
export const LocalDateTime = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/))
/** 0 = Sunday … 6 = Saturday. */
export const Weekday = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))

const RuleName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40))
const Emoji = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))

/**
 * A weekly window. `end` at or before `start` runs past midnight into the next day (Sleep 23:00–07:00); equal
 * times are a whole day from `start`.
 */
export const ScheduleWindow = Schema.Struct({
  days: Schema.Array(Weekday).check(Schema.isMinLength(1), Schema.isMaxLength(7)),
  start: ClockTime,
  end: ClockTime,
})
export type ScheduleWindow = typeof ScheduleWindow.Type

export const RuleTrigger = Schema.Union([
  Schema.TaggedStruct("schedule", ScheduleWindow.fields),
  /** From `from` to `to`, once (a trip, a day off). */
  Schema.TaggedStruct("date", { from: LocalDateTime, to: LocalDateTime }),
  /** While I'm inside the place. */
  Schema.TaggedStruct("place", { placeId: PlaceId }),
  /** From leaving `fromPlaceId` until I arrive at `toPlaceId`, at most `maxMinutes` (the commute). */
  Schema.TaggedStruct("between", {
    fromPlaceId: PlaceId,
    toPlaceId: PlaceId,
    maxMinutes: Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 180 })),
  }),
])
export type RuleTrigger = typeof RuleTrigger.Type

export const RuleSet = Schema.Struct({
  emoji: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(16))),
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(100))),
  dnd: Schema.Boolean,
  /** Show as Away even while online (never turns offline into away). */
  away: Schema.Boolean,
})
export type RuleSet = typeof RuleSet.Type

export const StatusRule = Schema.Struct({
  id: StatusRuleId,
  name: RuleName,
  emoji: Emoji,
  enabled: Schema.Boolean,
  when: RuleTrigger,
  /** Narrows the trigger to a weekly window ("at Gym, only 05:00–23:00"). */
  only: Schema.NullOr(ScheduleWindow),
  set: RuleSet,
  /** Ends with the trigger, or after this many minutes from its start, whichever is first. */
  maxMinutes: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 1440 }))),
})
export type StatusRule = typeof StatusRule.Type

export const StatusRuleGroupDraft = Schema.Struct({
  name: RuleName,
  emoji: Emoji,
  /** The preset it came from, if any. */
  presetId: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  /** In priority order: the first matching rule wins. */
  rules: Schema.Array(StatusRule).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_RULES_PER_GROUP)),
})
export type StatusRuleGroupDraft = typeof StatusRuleGroupDraft.Type

export const StatusRuleGroup = Schema.Struct({ id: StatusRuleGroupId, ...StatusRuleGroupDraft.fields })
export type StatusRuleGroup = typeof StatusRuleGroup.Type

export const PlaceRadius = Schema.Literals(PLACE_RADII)
export const PlaceDraft = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  emoji: Emoji,
  radius: PlaceRadius,
})
export type PlaceDraft = typeof PlaceDraft.Type
export const Place = Schema.Struct({ id: PlaceId, ...PlaceDraft.fields })
export type Place = typeof Place.Type

/** What is setting my status right now, and what comes next. */
export const ActiveRule = Schema.Struct({
  groupId: StatusRuleGroupId,
  ruleId: StatusRuleId,
  since: Millis,
})
export type ActiveRule = typeof ActiveRule.Type

/** `paused` "forever" until I resume. */
export const PAUSE_FOREVER = 8_640_000_000_000_000

/** All my rules, places and where they stand. Sent only to me. */
export const StatusRulesState = Schema.Struct({
  /** In priority order. */
  groups: Schema.Array(StatusRuleGroup),
  places: Schema.Array(Place),
  /** Rules don't run until then (PAUSE_FOREVER until I resume); null when running. */
  pausedUntil: Schema.NullOr(Millis),
  /** IANA zone the rules run in; null until a device of mine set it. */
  timeZone: Schema.NullOr(Schema.String),
  active: Schema.NullOr(ActiveRule),
  /** When the rules may next change my status, if known. */
  nextChangeAt: Schema.NullOr(Millis),
  /** Places I'm inside, as my devices last reported (fresh only). */
  inside: Schema.Array(PlaceId).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type StatusRulesState = typeof StatusRulesState.Type

export const EMPTY_STATUS_RULES: StatusRulesState = {
  groups: [],
  places: [],
  pausedUntil: null,
  timeZone: null,
  active: null,
  nextChangeAt: null,
  inside: [],
}

export const PlaceEventKind = Schema.Literals(["arrived", "left"])
export type PlaceEventKind = typeof PlaceEventKind.Type
