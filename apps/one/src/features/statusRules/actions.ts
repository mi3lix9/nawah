// statusRules.* calls. Each answer replaces my rules at once; StatusRulesChanged then keeps every device in step.
// Failures show as a toast with the server's words.
import { groupDraft, orderWithNew, type PresetParams, type StatusPreset } from "@nawah/client"
import type {
  Place,
  PlaceDraft,
  StatusRule,
  StatusRuleGroup,
  StatusRuleGroupDraft,
  StatusRuleGroupId,
  StatusRulesState,
} from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { setPin } from "./pins.ts"
import { presetText } from "./words.ts"

export const useStatusRulesActions = () => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error): undefined => {
    toast(e.message)
    return undefined
  }
  const apply = (state: StatusRulesState) => {
    session.update((s) => ({ ...s, statusRules: state }))
    return state
  }
  const rules = () => session.getState().store.statusRules
  const saveGroup = (id: string | null, draft: StatusRuleGroupDraft) =>
    session.call("statusRules.saveGroup", { id: id as StatusRuleGroupId | null, draft }).then(apply, fail)
  const reorder = (ids: ReadonlyArray<string>) => {
    const s = rules()
    apply({ ...s, groups: ids.flatMap((id) => s.groups.filter((g) => g.id === id)) })
    return session.call("statusRules.reorder", { ids: ids as never }).then(apply, fail)
  }
  /** A new group, then moved to its rank so short events sit above long ones. */
  const addGroup = async (draft: StatusRuleGroupDraft, rank: StatusPreset["rank"]) => {
    const before = new Set(rules().groups.map((g) => g.id))
    const s = await saveGroup(null, draft)
    const added = s?.groups.find((g) => !before.has(g.id))
    if (!s || !added) return s
    const ids = orderWithNew(s.groups, added.id, rank)
    const moved = ids.some((id, i) => s.groups[i]?.id !== id) ? await reorder(ids) : s
    toast(t("rules.added", { name: draft.name }))
    return moved
  }
  return {
    saveGroup,
    reorder,
    deleteGroup: (g: StatusRuleGroup) =>
      session.call("statusRules.deleteGroup", { id: g.id }).then((s) => {
        apply(s)
        toast(t("rules.deleted", { name: g.name }))
      }, fail),
    setGroupEnabled: (g: StatusRuleGroup, enabled: boolean) => saveGroup(g.id, { ...groupDraft(g), enabled }),
    /** Replaces one rule (or adds it at the end), keeping the rest. */
    saveRule: (g: StatusRuleGroup, rule: StatusRule) => {
      const at = g.rules.findIndex((r) => r.id === rule.id)
      const list = at < 0 ? [...g.rules, rule] : g.rules.map((r) => (r.id === rule.id ? rule : r))
      return saveGroup(g.id, { ...groupDraft(g), rules: list })
    },
    deleteRule: (g: StatusRuleGroup, ruleId: string) =>
      g.rules.length === 1
        ? session.call("statusRules.deleteGroup", { id: g.id }).then(apply, fail)
        : saveGroup(g.id, { ...groupDraft(g), rules: g.rules.filter((r) => r.id !== ruleId) }),
    addGroup,
    addPreset: (preset: StatusPreset, params: PresetParams) => addGroup(preset.build(params, presetText), preset.rank),
    pause: (until: number | null) => session.call("statusRules.pause", { until: until as never }).then(apply, fail),
    savePlace: (id: string | null, draft: PlaceDraft): Promise<Place | undefined> =>
      session.call("statusRules.savePlace", { id: id as never, draft }).then((p) => {
        const s = rules()
        apply({
          ...s,
          places: s.places.some((x) => x.id === p.id) ? s.places.map((x) => (x.id === p.id ? p : x)) : [...s.places, p],
        })
        return p
      }, fail),
    deletePlace: (place: Place) =>
      session.call("statusRules.deletePlace", { id: place.id }).then((s) => {
        setPin(place.id, null)
        apply(s)
        toast(t("rules.placeDeleted", { name: place.name }))
      }, fail),
  }
}
