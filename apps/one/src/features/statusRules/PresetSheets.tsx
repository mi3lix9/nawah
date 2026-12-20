// Add rules: the preset gallery (Work / Daily life / Study, Hybrid work first and large, then Make my own), and a
// preset's short setup (work days, the places it uses), which installs it at its rank.
import {
  defaultWorkDays,
  deviceRegion,
  type PresetArea,
  type PresetPlaceRole,
  STATUS_PRESETS,
  type StatusPreset,
} from "@nawah/client"
import type { Place, PlaceId } from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Select, Tabs } from "../../ui/index.ts"
import { useStatusRulesActions } from "./actions.ts"
import { Block, DayChips } from "./fields.tsx"
import { canPin } from "./pins.ts"
import { presetName, presetSub, presetText, roleName, ruleLine, ruleStatusWords } from "./words.ts"

/** This device's default work week (Sun–Thu in Saudi Arabia and the like, Mon–Fri elsewhere). */
export const deviceWorkDays = () => {
  const o = Intl.DateTimeFormat().resolvedOptions()
  return defaultWorkDays(deviceRegion(o.timeZone, o.locale))
}

/** Presets whose rules follow the work week. */
const USES_DAYS = new Set(["hybrid", "office", "remote", "shifts", "focus", "classes"])

const AREAS: ReadonlyArray<PresetArea> = ["work", "life", "study"]

const PresetCard = ({ p, big }: { p: StatusPreset; big?: boolean }) => (
  <button
    type="button"
    onClick={() => openSheet({ _tag: "StatusPreset", presetId: p.id })}
    className={cn(
      "flex min-w-0 flex-col items-start gap-1 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3 text-start shadow-xs transition-colors hover:bg-[var(--hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]",
      big && "col-span-2 border-[color-mix(in_srgb,var(--accent)_40%,var(--rule))] bg-[var(--accent-soft)] p-4",
    )}
  >
    <span aria-hidden="true" className={big ? "text-3xl" : "text-2xl"}>
      {p.emoji}
    </span>
    <span className={cn("font-semibold", big ? "text-base" : "text-sm")}>{presetName(p)}</span>
    <span className={cn("text-xs text-[var(--muted)]", !big && "line-clamp-2")}>{presetSub(p)}</span>
  </button>
)

export const AddStatusRulesSheet = () => {
  const [area, setArea] = useState<PresetArea>("work")
  const list = STATUS_PRESETS.filter((p) => p.area === area)
  return (
    <div className="flex flex-col gap-4 p-5">
      <Tabs
        label={t("rules.add")}
        value={area}
        onValueChange={(v) => setArea(v as PresetArea)}
        tabs={AREAS.map((a) => ({ value: a, label: t(`rules.area.${a}`) }))}
        className="w-full"
      />
      <div role="tabpanel" className="grid grid-cols-2 gap-2">
        {list.map((p) => (
          <PresetCard key={p.id} p={p} big={p.id === "hybrid"} />
        ))}
        <button
          type="button"
          onClick={() => openSheet({ _tag: "EditStatusRule", groupId: null, ruleId: null })}
          className="flex min-w-0 flex-col items-start gap-1 rounded-xl border border-dashed border-[var(--rule-strong)] p-3 text-start transition-colors hover:bg-[var(--hover)]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]">
            <Icon name="plus" size={18} />
          </span>
          <span className="text-sm font-semibold">{t("rules.makeOwn")}</span>
          <span className="text-xs text-[var(--muted)]">{t("rules.makeOwnSub")}</span>
        </button>
      </div>
    </div>
  )
}

const NONE = "-"

/** A place of mine named like the role ("Office"), to start with. */
const guess = (places: ReadonlyArray<Place>, role: PresetPlaceRole): PlaceId | undefined => {
  const names = [role, roleName(role).toLowerCase()]
  return places.find((p) => names.includes(p.name.trim().toLowerCase()))?.id
}

export const PresetSetupSheet = ({ s }: { s: Extract<Sheet, { _tag: "StatusPreset" }> }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const places = store.statusRules.places
  const preset = STATUS_PRESETS.find((p) => p.id === s.presetId)
  const [workDays, setWorkDays] = useState<ReadonlyArray<number>>(() => s.workDays ?? deviceWorkDays())
  const [chosen, setChosen] = useState<Partial<Record<PresetPlaceRole, string>>>(() => ({
    ...Object.fromEntries((preset?.uses ?? []).map((r) => [r, guess(places, r)])),
    ...s.places,
  }))
  const [saving, setSaving] = useState(false)
  if (!preset) return <p className="p-5 text-sm text-[var(--muted)]">{t("rules.unknownPreset")}</p>
  const picked = Object.fromEntries(
    Object.entries(chosen).filter(([, id]) => id && places.some((p) => p.id === id)),
  ) as Partial<Record<PresetPlaceRole, PlaceId>>
  const missing = preset.needs.filter((r) => !picked[r])
  const ready = missing.length === 0 && (!USES_DAYS.has(preset.id) || workDays.length > 0)
  const preview = ready ? preset.build({ workDays, places: picked }, presetText) : null
  const addPlace = (role: PresetPlaceRole) =>
    openSheet({
      _tag: "EditPlace",
      placeId: null,
      role,
      back: { _tag: "StatusPreset", presetId: preset.id, workDays, places: chosen },
    })
  return (
    <form
      className="flex flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || saving) return
        setSaving(true)
        void act
          .addPreset(preset, { workDays, places: picked })
          .then((ok) => (ok ? openSheet(null) : undefined))
          .finally(() => setSaving(false))
      }}
    >
      <header className="flex items-start gap-3">
        <span aria-hidden="true" className="text-3xl">
          {preset.emoji}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold">{presetName(preset)}</span>
          <span className="block text-sm text-[var(--muted)]">{presetSub(preset)}</span>
        </span>
      </header>
      {USES_DAYS.has(preset.id) ? (
        <Block title={t("rules.workDays")}>
          <DayChips
            label={t("rules.workDays")}
            days={workDays}
            order={workDays.length ? workDays : deviceWorkDays()}
            onChange={setWorkDays}
          />
          <p className="text-xs text-[var(--muted)]">{t("rules.workDaysHint")}</p>
        </Block>
      ) : null}
      {preset.uses.length > 0 ? (
        <Block title={t("rules.places")}>
          {preset.uses.map((role) => {
            const needed = preset.needs.includes(role)
            return (
              <div key={role} className="flex flex-col gap-1.5">
                {places.length > 0 ? (
                  <Select
                    label={roleName(role)}
                    value={chosen[role] ?? NONE}
                    options={[
                      ...places.map((p) => ({ value: p.id as string, label: `${p.emoji} ${p.name}` })),
                      ...(needed ? [] : [{ value: NONE, label: t("rules.noPlace") }]),
                      ...(needed && !chosen[role] ? [{ value: NONE, label: t("rules.choosePlace") }] : []),
                    ]}
                    onPick={(v) => setChosen((c) => ({ ...c, [role]: v === NONE ? undefined : v }))}
                  />
                ) : (
                  <span className="text-sm font-medium">{roleName(role)}</span>
                )}
                {canPin ? (
                  <button
                    type="button"
                    onClick={() => addPlace(role)}
                    className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-[var(--accent)]"
                  >
                    <Icon name="plus" size={14} />
                    {t("rules.addNamedPlace", { place: roleName(role) })}
                  </button>
                ) : !picked[role] ? (
                  <p className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                    <Icon name="phone" size={13} />
                    {needed
                      ? t("rules.addOnPhone", { place: roleName(role) })
                      : t("rules.addOnPhoneLater", { place: roleName(role) })}
                  </p>
                ) : null}
              </div>
            )
          })}
        </Block>
      ) : null}
      {preview ? (
        <Block title={t("rules.willAdd")}>
          <ul className="flex flex-col gap-2.5">
            {preview.rules.map((r) => (
              <li key={r.id} className="flex items-start gap-2.5 text-sm">
                <span aria-hidden="true" className="w-6 text-center text-lg leading-6">
                  {r.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block font-medium">
                    {ruleStatusWords(r)}
                  </span>
                  <span dir="auto" className="block text-xs text-[var(--muted)]">
                    {ruleLine(r, places)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--muted)]">{t("rules.editLater")}</p>
        </Block>
      ) : null}
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={() => openSheet(null)}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" className="ms-auto" disabled={!ready || saving}>
          {t("rules.usePreset", { name: presetName(preset) })}
        </Button>
      </div>
    </form>
  )
}
