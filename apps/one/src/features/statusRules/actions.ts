// statusRules.* calls. Each answer replaces my rules at once; StatusRulesChanged then keeps every device in step.
// Failures show as a toast with the server's words.
import { groupDraft, moveItem, orderWithNew, type PresetRank } from "@nawah/client"
import type {
  Place,
  PlaceDraft,
  StatusRuleGroup,
  StatusRuleGroupDraft,
  StatusRuleGroupId,
  StatusRulesState,
} from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { inOrder } from "../../session/inOrder.ts"
import { useSession } from "../../session/provider.tsx"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import { useToast } from "../../ui/index.ts"
import { setPin } from "./pins.ts"

const QUEUE = "statusRules"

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
  // Every answer tells of all the sets, so all of these wait for each other.
  const turn = <A>(f: () => Promise<A>) => inOrder(QUEUE, f)
  const order = (change: (ids: ReadonlyArray<string>) => ReadonlyArray<string> | undefined) =>
    saveInTurn(
      inStore<ReadonlyArray<string>>(
        session,
        "ruleOrder",
        (s) => s.statusRules.groups.map((g) => g.id),
        (s, ids) => ({
          ...s,
          statusRules: {
            ...s.statusRules,
            groups: ids.flatMap((id) => s.statusRules.groups.filter((g) => g.id === id)),
          },
        }),
        QUEUE,
      ),
      change,
      (ids) => session.call("statusRules.reorder", { ids: ids as never }).then((s) => apply(s).groups.map((g) => g.id)),
    )
  /** A saved set, changed: rejects when it didn't save. */
  const changeGroup = (id: string, change: (draft: StatusRuleGroupDraft) => StatusRuleGroupDraft | undefined) =>
    saveInTurn(
      inStore<StatusRuleGroupDraft>(
        session,
        `ruleSet:${id}`,
        (s) => {
          const g = s.statusRules.groups.find((x) => x.id === id)
          return g && groupDraft(g)
        },
        (s, draft) => ({
          ...s,
          statusRules: {
            ...s.statusRules,
            groups: s.statusRules.groups.map((g) => (g.id === id ? { ...g, ...draft } : g)),
          },
        }),
        QUEUE,
      ),
      change,
      (draft) =>
        session.call("statusRules.saveGroup", { id: id as StatusRuleGroupId, draft }).then((s) => {
          const g = apply(s).groups.find((x) => x.id === id)
          return g ? groupDraft(g) : draft
        }),
    )
  /** A new group, then moved to its rank so short events sit above long ones. */
  const addGroup = async (draft: StatusRuleGroupDraft, rank: PresetRank) => {
    let before: ReadonlySet<string> = new Set()
    const s = await turn(() => {
      before = new Set(rules().groups.map((g) => g.id))
      return session.call("statusRules.saveGroup", { id: null, draft }).then(apply)
    }).catch(fail)
    const added = s?.groups.find((g) => !before.has(g.id))
    if (!s || !added) return s
    const ids: ReadonlyArray<string> = orderWithNew(s.groups, added.id, rank)
    if (ids.some((id, i) => s.groups[i]?.id !== id))
      await order((now) => (now.length === ids.length && now.every((id) => ids.includes(id)) ? ids : now)).catch(fail)
    toast(t("rules.added", { name: draft.name }))
    return s
  }
  return {
    changeGroup,
    /** Moves one; the others may be moving too. */
    move: (id: string, to: number) =>
      order((ids) => (ids.includes(id) ? moveItem(ids, ids.indexOf(id), to) : undefined)).catch(fail),
    /** True once it is gone. */
    deleteGroup: (g: StatusRuleGroup) =>
      turn(() => session.call("statusRules.deleteGroup", { id: g.id })).then((s) => {
        apply(s)
        toast(t("rules.deleted", { name: g.name }))
        return true
      }, fail),
    setGroupEnabled: (g: StatusRuleGroup, enabled: boolean) =>
      changeGroup(g.id, (draft) => ({ ...draft, enabled })).catch(fail),
    addGroup,
    pause: (until: number | null) =>
      turn(() => session.call("statusRules.pause", { until: until as never })).then(apply, fail),
    savePlace: (id: string | null, draft: PlaceDraft): Promise<Place | undefined> =>
      turn(() => session.call("statusRules.savePlace", { id: id as never, draft })).then((p) => {
        const s = rules()
        apply({
          ...s,
          places: s.places.some((x) => x.id === p.id) ? s.places.map((x) => (x.id === p.id ? p : x)) : [...s.places, p],
        })
        return p
      }, fail),
    deletePlace: (place: Place) =>
      turn(() => session.call("statusRules.deletePlace", { id: place.id })).then((s) => {
        setPin(place.id, null)
        apply(s)
        toast(t("rules.placeDeleted", { name: place.name }))
        return true
      }, fail),
  }
}
