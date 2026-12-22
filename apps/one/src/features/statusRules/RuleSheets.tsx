// A rule set's sheet (its name, one Days row, its rules: tap to edit, a switch each, add, delete) and the rule editor:
// When / Only / Set / Until, as in the owner's mock-up. The rule editor also edits a new set that isn't saved yet.
import { groupDraft, missingPlace, newRuleId, rulePlaceIds, sharedDays, withDays } from "@nawah/client"
import type { Place, PlaceId, ScheduleWindow, StatusRule, StatusRuleGroup } from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Input, Select, Switch } from "../../ui/index.ts"
import { FolderIcon } from "../folders/parts.tsx"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { EmojiPicker } from "../status/StatusPicker.tsx"
import { useStatusRulesActions } from "./actions.ts"
import { Block, DateTimeField, DayChips, localDate, SwitchLine, TimeSelect } from "./fields.tsx"
import { canPin } from "./pins.ts"
import { deviceWorkDays } from "./TemplateSheets.tsx"
import { minutesWords, ruleLine, ruleText } from "./words.ts"

const RULE_EMOJI = ["🏢", "🏠", "☕", "🌙", "🌴", "🎯", "😴", "🏋️", "🚗", "🎓", "👨‍👩‍👧", "🗓️", "🎧", "✈️", "🍽️", "⭐"]

export const StatusRuleGroupSheet = ({ groupId }: { groupId: string }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const g = store.statusRules.groups.find((x) => x.id === groupId)
  const [name, setName] = useState(g?.name ?? "")
  if (!g) return <p className="p-5 text-sm text-[var(--muted)]">{t("rules.gone")}</p>
  const places = store.statusRules.places
  const activeId = store.statusRules.active?.ruleId
  const renamed = name.trim() !== g.name && name.trim().length > 0
  const days = sharedDays(g.rules)
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex items-center gap-2">
        <FolderIcon emoji={g.emoji} size={36} />
        <Input
          aria-label={t("rules.name")}
          value={name}
          maxLength={40}
          dir="auto"
          onChange={(e) => setName(e.currentTarget.value)}
          className="flex-1"
        />
        {renamed ? (
          <Button variant="primary" onClick={() => void act.saveGroup(g.id, { ...groupDraft(g), name: name.trim() })}>
            {t("common.save")}
          </Button>
        ) : (
          <Switch
            checked={g.enabled}
            label={t("rules.groupOn", { name: g.name })}
            onCheckedChange={(on) => void act.setGroupEnabled(g, on)}
          />
        )}
      </div>
      {days ? (
        <Block title={t("rules.days")}>
          <DayChips
            label={t("rules.days")}
            days={days}
            order={deviceWorkDays()}
            onChange={(next) =>
              next.length > 0
                ? void act.saveGroup(g.id, { ...groupDraft(g), rules: withDays(g.rules, days, next) })
                : undefined
            }
          />
          <p className="text-xs text-[var(--muted)]">{t("rules.daysHint")}</p>
        </Block>
      ) : null}
      <SettingsGroup title={t("rules.groupRules")} hint={t("rules.groupHint")}>
        {g.rules.map((r) => (
          <SettingsRow
            key={r.id}
            lead={<FolderIcon emoji={r.emoji} />}
            label={
              <span className="flex items-center gap-1.5">
                <span dir="auto" className="truncate">
                  {ruleText(r)}
                </span>
                {r.id === activeId ? (
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] font-semibold text-[var(--accent)]">
                    {t("rules.activeBadge")}
                  </span>
                ) : null}
              </span>
            }
            sub={<span dir="auto">{ruleLine(r, places)}</span>}
            onClick={() => openSheet({ _tag: "EditStatusRule", groupId: g.id, ruleId: r.id })}
            trailing={
              <span onClick={(e) => e.stopPropagation()} className="flex">
                <Switch
                  checked={r.enabled}
                  label={t("rules.ruleOn", { name: r.name })}
                  onCheckedChange={(on) => void act.saveRule(g, { ...r, enabled: on })}
                />
              </span>
            }
          />
        ))}
        {g.rules.length < 10 ? (
          <SettingsRow
            icon="plus"
            tone="accent"
            label={t("rules.addRule")}
            onClick={() => openSheet({ _tag: "EditStatusRule", groupId: g.id, ruleId: null })}
          />
        ) : null}
      </SettingsGroup>
      <Button
        variant="danger"
        className="self-start"
        onClick={() => void act.deleteGroup(g).then(() => openSheet(null))}
      >
        <Icon name="trash" size={15} />
        {t("rules.deleteGroup")}
      </Button>
    </div>
  )
}

type WhenKind = StatusRule["when"]["_tag"]

const pad = (n: number) => String(n).padStart(2, "0")
const nowLocal = (plusHours: number) => {
  const d = new Date(Date.now() + plusHours * 3_600_000)
  return `${localDate(d)}T${pad(d.getHours())}:00`
}

const whenOf = (kind: WhenKind, places: ReadonlyArray<Place>, prev: StatusRule["when"]): StatusRule["when"] => {
  const first = (places[0]?.id ?? "") as PlaceId
  switch (kind) {
    case "schedule":
      return { _tag: "schedule", days: deviceWorkDays(), start: "09:00", end: "17:00" }
    case "date":
      return { _tag: "date", from: nowLocal(1), to: nowLocal(25) }
    case "place":
      return { _tag: "place", placeId: prev._tag === "between" ? prev.toPlaceId : first }
    case "between":
      return {
        _tag: "between",
        fromPlaceId: prev._tag === "place" ? prev.placeId : first,
        toPlaceId: (places.find((p) => p.id !== (prev._tag === "place" ? prev.placeId : first))?.id ??
          first) as PlaceId,
        maxMinutes: 60,
      }
  }
}

const blank = (): StatusRule => ({
  id: newRuleId(),
  name: "",
  emoji: "⭐",
  enabled: true,
  when: { _tag: "schedule", days: deviceWorkDays(), start: "09:00", end: "17:00" },
  only: null,
  set: { emoji: "⭐", text: "", dnd: false, away: false },
  maxMinutes: null,
})

const CAPS = [15, 30, 60, 90, 120, 180, 240, 480, 720]
const TRIPS = [15, 30, 45, 60, 90, 120, 180]

/** What's wrong with the draft, or null. */
const problem = (r: StatusRule, places: ReadonlyArray<Place>): string | null => {
  if (!r.name.trim()) return t("rules.needName")
  const w = r.when
  if (w._tag === "schedule" && w.days.length === 0) return t("rules.needDays")
  if (w._tag === "date" && w.from >= w.to) return t("rules.needOrder")
  if (rulePlaceIds(r).some((id) => !places.some((p) => p.id === id))) return t("rules.needPlace")
  if (w._tag === "between" && w.fromPlaceId === w.toPlaceId) return t("rules.needTwoPlaces")
  if (r.only && r.only.days.length === 0) return t("rules.needDays")
  return null
}

const PlaceSelect = ({
  label,
  value,
  places,
  onPick,
}: {
  label: string
  value: string
  places: ReadonlyArray<Place>
  onPick: (id: PlaceId) => void
}) => (
  <Select
    label={label}
    value={value}
    options={places.map((p) => ({ value: p.id as string, label: `${p.emoji} ${p.name}` }))}
    onPick={(v) => onPick(v as PlaceId)}
  />
)

const WindowFields = ({ w, onChange }: { w: ScheduleWindow; onChange: (w: ScheduleWindow) => void }) => (
  <>
    <DayChips
      label={t("rules.days")}
      days={w.days}
      order={deviceWorkDays()}
      onChange={(days) => onChange({ ...w, days })}
    />
    <div className="grid grid-cols-2 gap-2">
      <TimeSelect label={t("rules.start")} value={w.start} onPick={(start) => onChange({ ...w, start })} />
      <TimeSelect label={t("rules.end")} value={w.end} onPick={(end) => onChange({ ...w, end })} />
    </div>
    {w.end <= w.start ? <p className="text-xs text-[var(--muted)]">{t("rules.pastMidnight")}</p> : null}
  </>
)

export const EditStatusRuleSheet = ({ s }: { s: Extract<Sheet, { _tag: "EditStatusRule" }> }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const places = store.statusRules.places
  const group: StatusRuleGroup | undefined = store.statusRules.groups.find((g) => g.id === s.groupId)
  const existing = (s.draft ? s.draft.draft.rules : group?.rules)?.find((r) => r.id === s.ruleId)
  const [r, setR] = useState<StatusRule>(() => existing ?? blank())
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<StatusRule>) => setR((x) => ({ ...x, ...patch }))
  const setSet = (patch: Partial<StatusRule["set"]>) => setR((x) => ({ ...x, set: { ...x.set, ...patch } }))
  const back = () =>
    openSheet(s.draft ?? (group ? { _tag: "StatusRuleGroup", groupId: group.id } : { _tag: "AddStatusRules" }))
  /** In a new set: its rules with this one replaced, or added at the end. */
  const draftWith = (rule: StatusRule | null) => {
    const d = s.draft!.draft
    const rest = d.rules.filter((x) => x.id !== s.ruleId)
    const rules =
      rule === null ? rest : existing ? d.rules.map((x) => (x.id === rule.id ? rule : x)) : [...d.rules, rule]
    return { ...s.draft!, draft: { ...d, rules } }
  }
  const inDraft = (rule: StatusRule | null) => openSheet(draftWith(rule))
  /** In a new set on a phone: the place this rule still needs, to add as a new place (keeping my edits so far). */
  const newPlaceSlot =
    s.draft && canPin
      ? missingPlace(
          [r],
          places.map((p) => p.id),
        )
      : null
  const wrong = problem(r, places)
  const kinds: ReadonlyArray<{ value: WhenKind; label: string }> = [
    { value: "schedule", label: t("rules.when.schedule") },
    { value: "date", label: t("rules.when.date") },
    { value: "place", label: t("rules.when.place") },
    { value: "between", label: t("rules.when.between") },
  ]
  const w = r.when
  const usesPlace = w._tag === "place" || w._tag === "between"
  const save = async () => {
    if (wrong || saving) return
    setSaving(true)
    // The status text defaults to the rule's name, and its emoji to the rule's.
    const rule: StatusRule = {
      ...r,
      name: r.name.trim(),
      set: { ...r.set, emoji: r.set.emoji || r.emoji, text: (r.set.text ?? "").trim() || r.name.trim() },
    }
    if (s.draft) {
      setSaving(false)
      return inDraft(rule)
    }
    const ok = group ? await act.saveRule(group, rule) : undefined
    setSaving(false)
    if (ok) back()
  }
  return (
    <form
      className="flex flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex h-11 items-center gap-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] ps-1.5 pe-1 shadow-xs focus-within:border-[var(--accent)]">
        <EmojiPicker
          emoji={r.emoji}
          options={RULE_EMOJI}
          pick={(emoji) => setR((x) => ({ ...x, emoji, set: { ...x.set, emoji } }))}
        />
        <input
          aria-label={t("rules.name")}
          placeholder={t("rules.namePlaceholder")}
          maxLength={40}
          dir="auto"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)]"
          value={r.name}
          onChange={(e) => set({ name: e.currentTarget.value })}
        />
      </div>

      <Block title={t("rules.when")}>
        <Select
          label={t("rules.trigger")}
          value={w._tag}
          options={kinds}
          onPick={(v) => set({ when: whenOf(v as WhenKind, places, w) })}
        />
        {w._tag === "schedule" ? (
          <WindowFields w={w} onChange={(x) => set({ when: { _tag: "schedule", ...x } })} />
        ) : w._tag === "date" ? (
          <>
            <DateTimeField label={t("rules.from")} value={w.from} onChange={(from) => set({ when: { ...w, from } })} />
            <DateTimeField label={t("rules.to")} value={w.to} onChange={(to) => set({ when: { ...w, to } })} />
          </>
        ) : places.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">{t("rules.noPlacesYet")}</p>
        ) : w._tag === "place" ? (
          <PlaceSelect
            label={t("rules.arriveAt")}
            value={w.placeId}
            places={places}
            onPick={(placeId) => set({ when: { ...w, placeId } })}
          />
        ) : (
          <>
            <PlaceSelect
              label={t("rules.leave")}
              value={w.fromPlaceId}
              places={places}
              onPick={(fromPlaceId) => set({ when: { ...w, fromPlaceId } })}
            />
            <PlaceSelect
              label={t("rules.untilArrive")}
              value={w.toPlaceId}
              places={places}
              onPick={(toPlaceId) => set({ when: { ...w, toPlaceId } })}
            />
            <Select
              label={t("rules.tripMax")}
              value={String(w.maxMinutes)}
              options={TRIPS.map((m) => ({ value: String(m), label: minutesWords(m) }))}
              onPick={(v) => set({ when: { ...w, maxMinutes: Number(v) } })}
            />
          </>
        )}
        {newPlaceSlot ? (
          <button
            type="button"
            onClick={() => openSheet({ _tag: "EditPlace", placeId: null, back: draftWith(r), slot: newPlaceSlot })}
            className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-[var(--accent)]"
          >
            <Icon name="plus" size={14} />
            {t("rules.addNewPlace")}
          </button>
        ) : null}
      </Block>

      <Block title={t("rules.only")}>
        <SwitchLine
          label={t("rules.onlyWindow")}
          sub={t("rules.onlyWindowSub")}
          control={
            <Switch
              checked={r.only !== null}
              label={t("rules.onlyWindow")}
              onCheckedChange={(on) =>
                set({ only: on ? { days: [0, 1, 2, 3, 4, 5, 6], start: "07:00", end: "18:00" } : null })
              }
            />
          }
        />
        {r.only ? <WindowFields w={r.only} onChange={(only) => set({ only })} /> : null}
      </Block>

      <Block title={t("rules.set")}>
        <div className="flex h-10 items-center gap-1 rounded-md border border-[var(--rule)] ps-1.5 pe-1 shadow-xs focus-within:border-[var(--accent)]">
          <EmojiPicker emoji={r.set.emoji ?? ""} options={RULE_EMOJI} pick={(emoji) => setSet({ emoji })} />
          <input
            aria-label={t("me.statusText")}
            placeholder={r.name || t("me.statusPlaceholder")}
            maxLength={100}
            dir="auto"
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--muted)]"
            value={r.set.text ?? ""}
            onChange={(e) => setSet({ text: e.currentTarget.value })}
          />
        </div>
        <SwitchLine
          label={t("presence.dnd")}
          sub={t("dndAbout")}
          control={
            <Switch
              tone="danger"
              checked={r.set.dnd}
              label={t("presence.dnd")}
              onCheckedChange={(dnd) => setSet({ dnd })}
            />
          }
        />
        <SwitchLine
          label={t("rules.away")}
          sub={t("rules.awaySub")}
          control={<Switch checked={r.set.away} label={t("rules.away")} onCheckedChange={(away) => setSet({ away })} />}
        />
      </Block>

      <Block title={t("rules.until")}>
        <p className="text-sm">
          {w._tag === "place"
            ? t("rules.untilLeave")
            : w._tag === "between"
              ? t("rules.untilArrived")
              : t("rules.untilEnds")}
        </p>
        <SwitchLine
          label={t("rules.cap")}
          sub={t("rules.capSub")}
          control={
            <Switch
              checked={r.maxMinutes !== null}
              label={t("rules.cap")}
              onCheckedChange={(on) => set({ maxMinutes: on ? 180 : null })}
            />
          }
        />
        {r.maxMinutes !== null ? (
          <Select
            label={t("rules.capFor")}
            value={String(r.maxMinutes)}
            options={(CAPS.includes(r.maxMinutes) ? CAPS : [...CAPS, r.maxMinutes].sort((a, b) => a - b)).map((m) => ({
              value: String(m),
              label: minutesWords(m),
            }))}
            onPick={(v) => set({ maxMinutes: Number(v) })}
          />
        ) : null}
      </Block>

      {usesPlace ? <p className="text-xs text-[var(--muted)]">{t("rules.privacy")}</p> : null}

      <div className="flex items-center gap-2">
        {existing && s.draft ? (
          <Button variant="ghost" className="-ms-2 text-[var(--danger)]" onClick={() => inDraft(null)}>
            {t("rules.delete")}
          </Button>
        ) : existing && group ? (
          <Button
            variant="ghost"
            className="-ms-2 text-[var(--danger)]"
            onClick={() =>
              void act
                .deleteRule(group, existing.id)
                .then((ok) => (ok ? (group.rules.length > 1 ? back() : openSheet(null)) : undefined))
            }
          >
            {t("rules.delete")}
          </Button>
        ) : null}
        <Button variant="ghost" className="ms-auto" onClick={back}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={wrong !== null || saving}>
          {t("common.save")}
        </Button>
      </div>
      {wrong && r.name.trim() ? <p className="-mt-3 text-end text-xs text-[var(--muted)]">{wrong}</p> : null}
    </form>
  )
}
