// New rule set: the template list (Start blank first, then every template, one list with search), and the new set's
// editor. A template is only a starting point: tapping one opens my own copy here (name, one Days row, its rules to
// change, remove or add), and nothing is saved until Save.
import {
  defaultWorkDays,
  deviceRegion,
  missingPlace,
  type PresetPlaceRole,
  rulePlaceIds,
  sharedDays,
  STATUS_PRESETS,
  type StatusPreset,
  withDays,
} from "@nawah/client"
import type { Place, PlaceId, StatusRuleGroupDraft } from "@nawah/contracts"
import { useState } from "react"
import { type NewStatusRulesSheet as NewSet, openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, IconButton, SearchField } from "../../ui/index.ts"
import { FolderIcon } from "../folders/parts.tsx"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { EmojiPicker } from "../status/StatusPicker.tsx"
import { useStatusRulesActions } from "./actions.ts"
import { Block, DayChips } from "./fields.tsx"
import { canPin } from "./pins.ts"
import { presetName, presetSub, presetText, roleName, ruleLine, ruleText } from "./words.ts"

/** This device's default work week (Sun–Thu in Saudi Arabia and the like, Mon–Fri elsewhere). */
export const deviceWorkDays = () => {
  const o = Intl.DateTimeFormat().resolvedOptions()
  return defaultWorkDays(deviceRegion(o.timeZone, o.locale))
}

const SET_EMOJI = ["⭐", "🔀", "🏢", "🏠", "🌙", "🎯", "😴", "🏋️", "🚗", "🎓", "👨‍👩‍👧", "🗓️", "✈️", "🕌", "☕", "🎧"]

/** A place of mine named like the role ("Office"), to start with. */
const guess = (places: ReadonlyArray<Place>, role: PresetPlaceRole): PlaceId | undefined => {
  const names = [role, roleName(role).toLowerCase()]
  return places.find((p) => names.includes(p.name.trim().toLowerCase()))?.id
}

/** My copy of a template: this device's work week, and my places that match its roles. */
const copyOf = (p: StatusPreset, places: ReadonlyArray<Place>): NewSet => ({
  _tag: "NewStatusRules",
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

const blankSet = (): NewSet => ({
  _tag: "NewStatusRules",
  draft: { name: "", emoji: "⭐", presetId: null, enabled: true, rules: [] },
  rank: 1,
})

export const AddStatusRulesSheet = () => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const list = STATUS_PRESETS.filter((p) => !q || `${presetName(p)} ${presetSub(p)}`.toLowerCase().includes(q))
  return (
    <div className="flex flex-col gap-3 p-5">
      <SearchField label={t("rules.searchTemplates")} value={query} onChange={setQuery} />
      {q ? null : (
        <button
          type="button"
          onClick={() => openSheet(blankSet())}
          className="flex min-w-0 items-center gap-3 rounded-xl border border-dashed border-[var(--rule-strong)] p-3 text-start transition-colors hover:bg-[var(--hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]">
            <Icon name="plus" size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t("rules.startBlank")}</span>
            <span className="block text-xs text-[var(--muted)]">{t("rules.makeOwnSub")}</span>
          </span>
        </button>
      )}
      <SettingsGroup title={t("rules.templates")} hint={t("rules.templatesHint")}>
        {list.map((p) => (
          <SettingsRow
            key={p.id}
            lead={<FolderIcon emoji={p.emoji} />}
            label={presetName(p)}
            sub={presetSub(p)}
            onClick={() => openSheet(copyOf(p, store.statusRules.places))}
            trailing={<span className="text-sm font-medium text-[var(--accent)]">{t("rules.use")}</span>}
          />
        ))}
        {list.length === 0 ? <p className="p-4 text-sm text-[var(--muted)]">{t("rules.noTemplates")}</p> : null}
      </SettingsGroup>
    </div>
  )
}

export const NewStatusRulesSheet = ({ s }: { s: NewSet }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const [saving, setSaving] = useState(false)
  const places = store.statusRules.places
  const mine = places.map((p) => p.id as string)
  const d = s.draft
  const update = (patch: Partial<StatusRuleGroupDraft>) => openSheet({ ...s, draft: { ...d, ...patch } })
  const days = sharedDays(d.rules)
  const waiting = (r: StatusRuleGroupDraft["rules"][number]) => rulePlaceIds(r).some((id) => !mine.includes(id))
  const kept = d.rules.filter((r) => !waiting(r))
  const ready = d.name.trim().length > 0 && kept.length > 0 && !saving
  /** A rule's missing place: pick one of mine in its editor, or add one here (only a phone can pin places). */
  const choosePlace = (ruleId: string) => {
    const slot = missingPlace(
      d.rules.filter((r) => r.id === ruleId),
      mine,
    )
    if (places.length === 0 && canPin && slot) openSheet({ _tag: "EditPlace", placeId: null, back: s, slot })
    else openSheet({ _tag: "EditStatusRule", groupId: null, ruleId, draft: s })
  }
  const save = async () => {
    if (!ready) return
    setSaving(true)
    const ok = await act.addGroup({ ...d, name: d.name.trim(), rules: kept }, s.rank)
    setSaving(false)
    if (ok) openSheet(null)
  }
  return (
    <form
      className="flex flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex h-11 items-center gap-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] ps-1.5 pe-1 shadow-xs focus-within:border-[var(--accent)]">
          <EmojiPicker emoji={d.emoji} options={SET_EMOJI} pick={(emoji) => update({ emoji })} />
          <input
            aria-label={t("rules.name")}
            placeholder={t("rules.setNamePlaceholder")}
            maxLength={40}
            dir="auto"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)]"
            value={d.name}
            onChange={(e) => update({ name: e.currentTarget.value })}
          />
        </div>
        {d.presetId ? (
          <p className="text-xs text-[var(--muted)]">
            {t("rules.fromTemplate", { name: presetText(`${d.presetId}.name` as never) })}
          </p>
        ) : null}
      </div>

      {days ? (
        <Block title={t("rules.days")}>
          <DayChips
            label={t("rules.days")}
            days={days}
            order={deviceWorkDays()}
            onChange={(next) => (next.length > 0 ? update({ rules: withDays(d.rules, days, next) }) : undefined)}
          />
          <p className="text-xs text-[var(--muted)]">{t("rules.daysHint")}</p>
        </Block>
      ) : null}

      <SettingsGroup title={t("rules.groupRules")} hint={t("rules.groupHint")}>
        {d.rules.map((r) => {
          const wait = waiting(r)
          return (
            <SettingsRow
              key={r.id}
              lead={<FolderIcon emoji={r.emoji} />}
              label={<span dir="auto">{ruleText(r)}</span>}
              sub={
                wait ? (
                  <span className="font-medium text-[var(--warn)]">{t("rules.choosePlace")}</span>
                ) : (
                  <span dir="auto">{ruleLine(r, places)}</span>
                )
              }
              onClick={() =>
                wait ? choosePlace(r.id) : openSheet({ _tag: "EditStatusRule", groupId: null, ruleId: r.id, draft: s })
              }
              trailing={
                <span onClick={(e) => e.stopPropagation()} className="flex">
                  <IconButton
                    label={t("rules.removeRule", { name: r.name })}
                    icon="close"
                    onClick={() => update({ rules: d.rules.filter((x) => x.id !== r.id) })}
                  />
                </span>
              }
            />
          )
        })}
        {d.rules.length < 10 ? (
          <SettingsRow
            icon="plus"
            tone="accent"
            label={t("rules.addRule")}
            onClick={() => openSheet({ _tag: "EditStatusRule", groupId: null, ruleId: null, draft: s })}
          />
        ) : null}
      </SettingsGroup>

      {d.rules.some(waiting) ? (
        <p className="flex items-start gap-1.5 text-xs text-[var(--muted)]">
          <Icon name={canPin ? "pin" : "phone"} size={13} />
          {canPin ? t("rules.skipNoPlace") : t("rules.skipNoPlaceWeb")}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button variant="ghost" className="ms-auto" onClick={() => openSheet({ _tag: "AddStatusRules" })}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={!ready}>
          {t("common.save")}
        </Button>
      </div>
      {!ready && !saving ? (
        <p className="-mt-3 text-end text-xs text-[var(--muted)]">
          {!d.name.trim() ? t("rules.needName") : t("rules.needRule")}
        </p>
      ) : null}
    </form>
  )
}
