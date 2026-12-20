import {
  findRule,
  isPaused,
  type PlaceId,
  type StatusRule,
  type StatusRuleGroup,
  type StatusRuleGroupDraft,
  type StatusRuleGroupId,
  type StatusRulesState,
} from "@nawah/contracts"

// Selectors over my status rules (specs/status-rules/SPEC.md). Pure; the UI words them.

/** The rule setting my status now, with its group. */
export const activeRule = (s: StatusRulesState): { group: StatusRuleGroup; rule: StatusRule } | null =>
  s.active ? findRule(s.groups, s.active.ruleId) : null

export const rulesPaused = (s: StatusRulesState, now: number): boolean => isPaused(s.pausedUntil, now)

/** The places a rule's trigger uses. */
export const rulePlaceIds = (r: StatusRule): Array<PlaceId> =>
  r.when._tag === "place" ? [r.when.placeId] : r.when._tag === "between" ? [r.when.fromPlaceId, r.when.toPlaceId] : []

export const groupPlaceIds = (g: Pick<StatusRuleGroupDraft, "rules">): Array<PlaceId> => [
  ...new Set(g.rules.flatMap(rulePlaceIds)),
]

/** Places used by a rule that is on (in a group that is on): the ones a phone has to watch. */
export const watchedPlaceIds = (s: StatusRulesState): Array<PlaceId> => [
  ...new Set(s.groups.filter((g) => g.enabled).flatMap((g) => g.rules.filter((r) => r.enabled).flatMap(rulePlaceIds))),
]

/** Rules on, out of all, in a group. */
export const groupCounts = (g: StatusRuleGroup): { on: number; all: number } => ({
  on: g.rules.filter((r) => r.enabled).length,
  all: g.rules.length,
})

/** The ids after moving one group up (-1) or down (+1), or null at an end. */
export const moveGroup = (
  groups: ReadonlyArray<Pick<StatusRuleGroup, "id">>,
  id: StatusRuleGroupId,
  delta: -1 | 1,
): Array<StatusRuleGroupId> | null => {
  const ids = groups.map((g) => g.id)
  const at = ids.indexOf(id)
  const to = at + delta
  if (at < 0 || to < 0 || to >= ids.length) return null
  ids.splice(at, 1)
  ids.splice(to, 0, id)
  return ids
}

/** The draft of a saved group (to save it again with a change). */
export const groupDraft = (g: StatusRuleGroup): StatusRuleGroupDraft => ({
  name: g.name,
  emoji: g.emoji,
  presetId: g.presetId,
  enabled: g.enabled,
  rules: g.rules,
})

/** Day indexes (0 = Sunday) in the order a week reads for that work week: Sunday first or Monday first. */
export const weekOrder = (workDays: ReadonlyArray<number>): Array<number> =>
  workDays.includes(0) && !workDays.includes(5) ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0]
