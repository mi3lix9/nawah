// The fake server's status rules: the same limits and hand-back as `statusRules.*` and the Presence entity on the
// server (specs/status-rules/SPEC.md). The pure engine in @nawah/contracts decides; this applies it to my status.
import {
  type ActiveRule,
  type CustomStatus,
  evaluateRules,
  findRule,
  insidePlaces,
  manualHolds,
  MAX_PLACES,
  MAX_RULE_GROUPS,
  MAX_RULES_PER_GROUP,
  nextRulesChange,
  type Place,
  type PlaceDraft,
  type PlaceEventKind,
  type PlaceId,
  type PlaceSignal,
  ruleCustom,
  type RulesInput,
  type Status,
  type StatusRuleGroup,
  type StatusRuleGroupDraft,
  type StatusRuleGroupId,
  type StatusRulesState,
} from "@nawah/contracts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

interface Manual {
  readonly custom: CustomStatus | null
  readonly dnd: boolean
  /** When `dnd` ends by itself. */
  readonly dndUntil: number | null
  /** I turned `dnd` on myself: it outlasts the rules. */
  readonly dndByHand: boolean
  /** The rules took the text over: only `dnd` still holds. */
  readonly textOver: boolean
  /** The rule active when I set it; the status holds only while that rule is still the winner. */
  readonly heldRule: string | null
}

const placeIds = (g: StatusRuleGroupDraft): Array<PlaceId> =>
  g.rules.flatMap((r) =>
    r.when._tag === "place"
      ? [r.when.placeId]
      : r.when._tag === "between"
        ? [r.when.fromPlaceId, r.when.toPlaceId]
        : [],
  )

/** No rule has this id: a manual status that holds it no longer wins. */
const ENDED = "ended"

export class FakeStatusRules {
  groups: Array<StatusRuleGroup> = []
  places: Array<Place> = []
  pausedUntil: number | null = null
  timeZone: string | null = null
  active: ActiveRule | null = null
  /** placeId → deviceId → last signal. */
  readonly signals = new Map<string, Map<string, PlaceSignal>>()
  /** What I last set by hand (null: never). */
  manual: Manual | null = null
  /** What I last set by hand with no rule active: what I fall back to when nothing matches. */
  base: Pick<Manual, "custom" | "dnd" | "dndUntil"> = { custom: null, dnd: false, dndUntil: null }
  private last = ""

  constructor(private readonly db: FakeDb) {}

  /** The newest signal per place, from any of my devices. */
  private placeSignals(): Map<PlaceId, PlaceSignal> {
    const out = new Map<PlaceId, PlaceSignal>()
    for (const [placeId, byDevice] of this.signals) {
      let newest: PlaceSignal | undefined
      for (const s of byDevice.values()) if (!newest || s.at > newest.at) newest = s
      if (newest) out.set(placeId as PlaceId, newest)
    }
    return out
  }

  private input(): RulesInput {
    return {
      groups: this.groups,
      places: this.placeSignals(),
      now: this.db.now(),
      timeZone: this.timeZone,
      pausedUntil: this.pausedUntil,
    }
  }

  get state(): StatusRulesState {
    const input = this.input()
    return {
      groups: [...this.groups],
      places: [...this.places],
      pausedUntil: this.pausedUntil !== null && this.pausedUntil > input.now ? this.pausedUntil : null,
      timeZone: this.timeZone,
      active: this.active,
      nextChangeAt: nextRulesChange(input),
      inside: insidePlaces(input.places, input.now),
    }
  }

  /** Runs the engine, writes my status like the Presence entity does, and pushes what changed. */
  evaluate() {
    const input = this.input()
    if (!this.manual) {
      // The status I had before any rule: what I set by hand, with no rule behind it.
      const cur = this.db.status.get(this.db.meId)!
      this.base = { custom: cur.custom, dnd: cur.dnd, dndUntil: cur.dndUntil }
      this.manual = { ...this.base, dndByHand: cur.dnd, textOver: false, heldRule: null }
    }
    if (this.pausedUntil !== null && this.pausedUntil <= input.now) this.pausedUntil = null
    const next = evaluateRules(input)
    // Keep `since` stable for the same rule, so the "since" line doesn't jump.
    this.active =
      next && this.active && next.ruleId === this.active.ruleId && next.since === this.active.since ? this.active : next
    this.apply(input.now)
    const state = this.state
    const key = JSON.stringify(state)
    if (key !== this.last) {
      this.last = key
      this.db.emit({ _tag: "StatusRulesChanged", state })
    }
  }

  private apply(now: number) {
    const found = this.active ? findRule(this.groups, this.active.ruleId) : null
    let custom: CustomStatus | null
    let dnd: boolean
    let dndUntil: number | null = null
    // Do not disturb ends at its time and leaves the text; with no text there is nothing left to hold.
    const over = (s: Pick<Manual, "dnd" | "dndUntil">) => s.dnd && s.dndUntil !== null && s.dndUntil <= now
    if (over(this.base)) this.base = { ...this.base, dnd: false, dndUntil: null }
    if (this.manual && over(this.manual))
      this.manual = {
        ...this.manual,
        dnd: false,
        dndUntil: null,
        textOver: false,
        heldRule: this.manual.custom === null ? ENDED : this.manual.heldRule,
      }
    if (this.manual && !this.manual.textOver && !manualHolds(this.manual, this.active, now))
      if (this.manual.dnd && this.manual.dndByHand) this.manual = { ...this.manual, custom: null, textOver: true }
    let away = false
    if (!this.manual?.textOver && manualHolds(this.manual, this.active, now)) {
      custom = this.manual!.custom
      dnd = this.manual!.dnd
      dndUntil = this.manual!.dndUntil
    } else if (found) {
      custom = ruleCustom(found.rule)
      dnd = found.rule.set.dnd
      away = found.rule.set.away
    } else {
      const expired = this.base.custom?.until !== undefined && this.base.custom.until <= now
      custom = expired ? null : this.base.custom
      dnd = this.base.dnd
      dndUntil = this.base.dndUntil
    }
    if (this.manual?.textOver) {
      dnd = true
      dndUntil = this.manual.dndUntil
    }
    const cur = this.db.status.get(this.db.meId)!
    const presence: Status["presence"] = cur.presence === "offline" ? "offline" : dnd ? "dnd" : away ? "away" : "online"
    if (
      JSON.stringify([cur.custom, cur.dnd, cur.dndUntil, cur.presence]) ===
      JSON.stringify([custom, dnd, dndUntil, presence])
    )
      return
    this.db.status.set(this.db.meId, { ...cur, custom, dnd, dndUntil, presence })
    this.db.emit({
      _tag: "PresenceChanged",
      memberId: this.db.meId as never,
      presence,
      dnd,
      dndUntil,
      custom,
      lastSeen: null,
    })
  }

  /** `me.setStatus`: a status I pick holds until its `until`, or until the active rule changes. */
  setManual(custom: CustomStatus | null, dnd: boolean, until?: number | null): Status {
    this.evaluate()
    // Left out (an older app): an end already set stays while Do not disturb stays on.
    const dndUntil = !dnd ? null : until === undefined ? this.db.status.get(this.db.meId)!.dndUntil : until
    const heldRule = this.active?.ruleId ?? null
    // On already because of a rule, and nothing said of an end: it is still the rule's.
    const dndByHand =
      dnd && (until !== undefined || !this.db.status.get(this.db.meId)!.dnd || (this.manual?.dndByHand ?? false))
    this.manual = { custom, dnd, dndUntil, dndByHand, textOver: false, heldRule }
    if (!dnd) this.base = { ...this.base, dnd: false, dndUntil: null }
    if (heldRule === null) this.base = { custom, dnd, dndUntil }
    this.evaluate()
    return this.db.status.get(this.db.meId)!
  }

  private findGroup(id: string): number {
    const at = this.groups.findIndex((g) => g.id === id)
    if (at < 0) throw new FakeError("NotFound", "rule group")
    return at
  }

  private requireDraft(draft: StatusRuleGroupDraft, groupId: string | null) {
    if (draft.rules.length < 1 || draft.rules.length > MAX_RULES_PER_GROUP)
      throw new FakeError("Invalid", `1 to ${MAX_RULES_PER_GROUP} rules`)
    const ids = draft.rules.map((r) => r.id)
    if (new Set(ids).size !== ids.length) throw new FakeError("Invalid", "Rule ids must be unique")
    const taken = new Set(this.groups.filter((g) => g.id !== groupId).flatMap((g) => g.rules.map((r) => r.id)))
    if (ids.some((x) => taken.has(x))) throw new FakeError("Invalid", "Rule ids must be unique")
    for (const p of placeIds(draft))
      if (!this.places.some((x) => x.id === p)) throw new FakeError("Invalid", "That place isn't yours")
  }

  saveGroup(id: string | null, draft: StatusRuleGroupDraft): StatusRulesState {
    this.requireDraft(draft, id)
    if (id === null) {
      if (this.groups.length >= MAX_RULE_GROUPS) throw new FakeError("Invalid", `At most ${MAX_RULE_GROUPS} groups`)
      this.groups.push({ id: this.db.nextId("sg") as StatusRuleGroupId, ...draft })
    } else {
      const at = this.findGroup(id)
      this.groups[at] = { id: this.groups[at]!.id, ...draft }
    }
    return this.changed()
  }

  deleteGroup(id: string): StatusRulesState {
    this.groups.splice(this.findGroup(id), 1)
    return this.changed()
  }

  reorder(ids: ReadonlyArray<string>): StatusRulesState {
    if (ids.length !== this.groups.length || new Set(ids).size !== ids.length)
      throw new FakeError("Invalid", "Every group, once each")
    this.groups = ids.map((x) => this.groups[this.findGroup(x)]!)
    return this.changed()
  }

  /** Freezes my status as it is (a manual status with no rule behind it), or resumes (null). */
  pause(until: number | null): StatusRulesState {
    if (until !== null && until > this.db.now()) {
      const cur = this.db.status.get(this.db.meId)!
      this.manual = {
        custom: cur.custom,
        dnd: cur.dnd,
        dndUntil: cur.dndUntil,
        dndByHand: cur.dnd && (this.manual?.dndByHand ?? false),
        textOver: false,
        heldRule: null,
      }
      this.pausedUntil = until
    } else this.pausedUntil = null
    return this.changed()
  }

  setTimeZone(timeZone: string) {
    this.timeZone = timeZone
    this.evaluate()
  }

  savePlace(id: string | null, draft: PlaceDraft): Place {
    let place: Place
    if (id === null) {
      if (this.places.length >= MAX_PLACES) throw new FakeError("Invalid", `At most ${MAX_PLACES} places`)
      place = { id: this.db.nextId("pl") as PlaceId, ...draft }
      this.places.push(place)
    } else {
      const at = this.places.findIndex((p) => p.id === id)
      if (at < 0) throw new FakeError("NotFound", "place")
      place = { id: this.places[at]!.id, ...draft }
      this.places[at] = place
    }
    this.changed()
    return place
  }

  /** Rules that use the place turn off. */
  deletePlace(id: string): StatusRulesState {
    if (!this.places.some((p) => p.id === id)) throw new FakeError("NotFound", "place")
    this.places = this.places.filter((p) => p.id !== id)
    this.signals.delete(id)
    this.groups = this.groups.map((g) => ({
      ...g,
      rules: g.rules.map((r) =>
        placeIds({ ...g, rules: [r] }).includes(id as PlaceId) ? { ...r, enabled: false } : r,
      ),
    }))
    return this.changed()
  }

  placeEvent(placeId: string, kind: PlaceEventKind, at: number, deviceId: string) {
    if (!this.places.some((p) => p.id === placeId)) throw new FakeError("NotFound", "place")
    const byDevice = this.signals.get(placeId) ?? new Map<string, PlaceSignal>()
    const prev = byDevice.get(deviceId)
    if (!prev || prev.at <= at) byDevice.set(deviceId, { inside: kind === "arrived", at })
    this.signals.set(placeId, byDevice)
    this.evaluate()
  }

  private changed(): StatusRulesState {
    this.evaluate()
    return this.state
  }
}
