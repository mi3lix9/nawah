// A rule set as its pages edit it: a saved one changes on the server as I go, the one being made (./StatusRulesPage.tsx) stays
// on this device until it is turned on. Both read and change the same way.
import {
  defaultWorkDays,
  deviceRegion,
  groupDraft,
  newRuleId,
  type PresetPlaceRole,
  rulePlaceIds,
  type StatusPreset,
  withDays,
} from "@nawah/client"
import type { Place, PlaceId, StatusRule, StatusRuleGroupDraft } from "@nawah/contracts"
import { NEW } from "../../app/nav.ts"
import { getUi, type NewRuleSet, setUi, useUi } from "../../app/ui.ts"
import { useSessionState } from "../../session/provider.tsx"
import { useStatusRulesActions } from "./actions.ts"
import { presetText, roleName } from "./words.ts"

/** This device's usual work week (Sunday to Thursday in Saudi Arabia and the like, Monday to Friday elsewhere). */
export const deviceWorkDays = () => {
  const o = Intl.DateTimeFormat().resolvedOptions()
  return defaultWorkDays(deviceRegion(o.timeZone, o.locale))
}

/** A place of mine named like the role ("Office"), to start with. */
const guess = (places: ReadonlyArray<Place>, role: PresetPlaceRole): PlaceId | undefined => {
  const names = [role, roleName(role).toLowerCase()]
  return places.find((p) => names.includes(p.name.trim().toLowerCase()))?.id
}

/** My copy of a ready set: this device's work week, and my places that match the ones it uses. */
export const copyOf = (p: StatusPreset, places: ReadonlyArray<Place>): NewRuleSet => ({
  draft: p.build(
    {
      workDays: deviceWorkDays(),
      places: Object.fromEntries(
        p.uses.flatMap((r) => {
          const id = guess(places, r)
          return id ? [[r, id]] : []
        }),
      ),
    },
    presetText,
  ),
  rank: p.rank,
})

export const blankSet = (): NewRuleSet => ({
  draft: { name: "", emoji: "⭐", presetId: null, enabled: true, rules: [] },
  rank: 1,
})

export const blankRule = (): StatusRule => ({
  id: newRuleId(),
  name: "",
  emoji: "⭐",
  enabled: true,
  when: { _tag: "schedule", days: deviceWorkDays(), start: "09:00", end: "17:00" },
  only: null,
  set: { emoji: "⭐", text: "", dnd: false, away: false },
  maxMinutes: null,
})

/** The rule names a place that I don't have (yet): it can't run. */
export const waits = (r: StatusRule, places: ReadonlyArray<Place>) =>
  rulePlaceIds(r).some((id) => !places.some((p) => p.id === id))

/** The set at this address, and changing it: a save that failed rejects. `draft` null: there is none. */
export const useRuleSet = (id: string) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const made = useUi((u) => u.newRules)
  const isNew = id === NEW
  const group = isNew ? undefined : store.statusRules.groups.find((g) => g.id === id)
  const draft: StatusRuleGroupDraft | null = isNew ? (made?.draft ?? null) : group ? groupDraft(group) : null
  const change = async (f: (d: StatusRuleGroupDraft) => StatusRuleGroupDraft | undefined): Promise<boolean> => {
    if (!isNew) return act.changeGroup(id, f)
    const now = getUi().newRules
    const next = now && f(now.draft)
    if (now && next) setUi({ newRules: { ...now, draft: next } })
    return true
  }
  const withRules =
    (f: (rules: ReadonlyArray<StatusRule>) => ReadonlyArray<StatusRule> | undefined) => (d: StatusRuleGroupDraft) => {
      const rules = f(d.rules)
      return rules && { ...d, rules }
    }
  return {
    isNew,
    draft,
    rank: made?.rank ?? 1,
    update: (patch: Partial<StatusRuleGroupDraft>) => change((d) => ({ ...d, ...patch })),
    /** The same days for every rule that had `from`. */
    setDays: (from: ReadonlyArray<number>, to: ReadonlyArray<number>) =>
      change(withRules((rules) => withDays(rules, from, to))),
    addRule: (rule: StatusRule) => change(withRules((rules) => [...rules.filter((r) => r.id !== rule.id), rule])),
    /** Only what `f` changes; a rule deleted on another device doesn't come back. */
    editRule: (ruleId: string, f: (rule: StatusRule) => StatusRule) =>
      change(
        withRules((rules) =>
          rules.some((r) => r.id === ruleId) ? rules.map((r) => (r.id === ruleId ? f(r) : r)) : undefined,
        ),
      ),
    dropRule: (ruleId: string) => change(withRules((rules) => rules.filter((r) => r.id !== ruleId))),
  }
}
