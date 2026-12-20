// Settings › Status rules › Places, and a place's editor. The pin (where it is) stays on this phone; the server gets
// only the name, emoji and radius. Before the first pin, a screen says why location is needed and asks for While
// using, then for All the time.
import { PLACE_RADII, type Place, type PlaceDraft } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon } from "../../ui/index.ts"
import { Segmented } from "../bot/access.tsx"
import { FolderIcon } from "../folders/parts.tsx"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { EmojiPicker } from "../status/StatusPicker.tsx"
import { rulePlaceIds } from "@nawah/client"
import { useStatusRulesActions } from "./actions.ts"
import { canPin, setPin, usePins } from "./pins.ts"

const PLACE_EMOJI = ["🏢", "🏠", "🏋️", "🎓", "🕌", "☕", "🏥", "🛒", "🌳", "📍"]

type Permission = "notDetermined" | "restricted" | "denied" | "whenInUse" | "always"

const permission = (): Permission => {
  try {
    return (One.Location?.getPermissionStatus() as Permission | undefined) ?? "denied"
  } catch {
    return "denied"
  }
}

/** Location is on for Nawah only while it's open: place rules work only then. */
const ForegroundNote = () => (
  <p className="flex items-start gap-2 rounded-lg bg-[var(--warn-soft,var(--surface-2))] px-3 py-2 text-xs leading-relaxed text-[var(--ink-2)]">
    <Icon name="info" size={14} className="mt-0.5" />
    {t("rules.loc.foregroundOnly")}
  </p>
)

export const PlacesPage = () => {
  const { store } = useSessionState()
  const pins = usePins()
  const places = store.statusRules.places
  const used = (p: Place) =>
    store.statusRules.groups.flatMap((g) => g.rules).filter((r) => rulePlaceIds(r).includes(p.id)).length
  const [perm, setPerm] = useState<Permission | null>(null)
  useEffect(() => setPerm(canPin ? permission() : null), [])
  return (
    <div className="flex flex-col gap-6">
      {canPin && perm === "whenInUse" && Object.keys(pins).length > 0 ? <ForegroundNote /> : null}
      <SettingsGroup title={t("rules.places")} hint={canPin ? t("rules.placesHint") : t("rules.placesWebHint")}>
        {places.map((p) => (
          <SettingsRow
            key={p.id}
            lead={<FolderIcon emoji={p.emoji} />}
            label={p.name}
            sub={[
              t("rules.radiusM", { m: p.radius }),
              t("rules.usedBy", { count: used(p) }),
              canPin ? (pins[p.id] ? t("rules.pinned") : t("rules.pinHere")) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            onClick={() => openSheet({ _tag: "EditPlace", placeId: p.id })}
            chevron="always"
          />
        ))}
        {places.length === 0 ? (
          <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("rules.placesNone")}</li>
        ) : null}
        {canPin && places.length < 20 ? (
          <SettingsRow
            icon="plus"
            tone="accent"
            label={t("rules.addPlace")}
            onClick={() => openSheet({ _tag: "EditPlace", placeId: null })}
          />
        ) : null}
      </SettingsGroup>
    </div>
  )
}

type Step = "form" | "why" | "always"

export const EditPlaceSheet = ({ s }: { s: Extract<Sheet, { _tag: "EditPlace" }> }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const pins = usePins()
  const place = store.statusRules.places.find((p) => p.id === s.placeId)
  const [draft, setDraft] = useState<PlaceDraft>(() =>
    place
      ? { name: place.name, emoji: place.emoji, radius: place.radius }
      : { name: s.role ? t(`rules.role.${s.role}`) : "", emoji: s.role ? ROLE_EMOJI[s.role] : "📍", radius: 200 },
  )
  const saved = place ? pins[place.id] : undefined
  const [fix, setFix] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null)
  const [step, setStep] = useState<Step>("form")
  const [note, setNote] = useState<"foreground" | "denied" | "failed" | null>(null)
  const [busy, setBusy] = useState(false)

  const locate = async () => {
    setBusy(true)
    try {
      const p = await One.Location.getCurrentPosition()
      setFix({ latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy })
    } catch {
      setNote("failed")
    } finally {
      setBusy(false)
    }
  }
  const usePosition = () => {
    const now = permission()
    if (now === "always") void locate()
    else if (now === "whenInUse") {
      void locate()
      // The first pin asks for All the time once; after that, only the note.
      if (Object.keys(pins).length === 0) setStep("always")
      else setNote("foreground")
    } else setStep("why")
  }
  const askWhenInUse = async () => {
    const r = (await One.Location.requestWhenInUsePermission().catch(() => "denied")) as Permission
    if (r === "whenInUse" || r === "always") {
      void locate()
      setStep(r === "always" ? "form" : "always")
    } else {
      setNote("denied")
      setStep("form")
    }
  }
  const askAlways = async () => {
    const r = (await One.Location.requestAlwaysAuthorization().catch(() => "denied")) as Permission
    setNote(r === "always" ? null : "foreground")
    setStep("form")
  }

  const done = (id: string | null) =>
    openSheet(
      s.back
        ? s.back._tag === "StatusPreset" && s.role && id
          ? { ...s.back, places: { ...s.back.places, [s.role]: id } }
          : s.back
        : null,
    )

  const save = async () => {
    if (!draft.name.trim() || busy) return
    setBusy(true)
    const p = await act.savePlace(place?.id ?? null, { ...draft, name: draft.name.trim() })
    setBusy(false)
    if (!p) return
    const at = fix ?? saved
    if (at) setPin(p.id, { latitude: at.latitude, longitude: at.longitude, radius: p.radius })
    done(p.id)
  }

  if (step !== "form")
    return (
      <div className="flex flex-col items-center gap-4 p-6 text-center">
        <span
          aria-hidden="true"
          className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"
        >
          <Icon name="mapPin" size={28} />
        </span>
        <h3 className="text-lg font-semibold">{step === "why" ? t("rules.loc.title") : t("rules.loc.alwaysTitle")}</h3>
        <p className="max-w-sm text-sm text-[var(--ink-2)]">
          {step === "why" ? t("rules.loc.body") : t("rules.loc.alwaysBody")}
        </p>
        <p className="flex max-w-sm items-start gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-start text-xs leading-relaxed text-[var(--ink-2)]">
          <Icon name="lock" size={14} className="mt-0.5" />
          {t("rules.loc.private")}
        </p>
        <div className="flex w-full max-w-sm flex-col gap-2 pt-2">
          <Button variant="primary" onClick={() => void (step === "why" ? askWhenInUse() : askAlways())}>
            {step === "why" ? t("rules.continue") : t("rules.loc.allowAlways")}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (step === "always") setNote("foreground")
              setStep("form")
            }}
          >
            {t("rules.loc.notNow")}
          </Button>
        </div>
      </div>
    )

  const pinned = fix ?? saved
  return (
    <form
      className="flex flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex h-11 items-center gap-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] ps-1.5 pe-1 shadow-xs focus-within:border-[var(--accent)]">
        <EmojiPicker emoji={draft.emoji} options={PLACE_EMOJI} pick={(emoji) => setDraft({ ...draft, emoji })} />
        <input
          aria-label={t("rules.placeName")}
          placeholder={t("rules.placeName")}
          maxLength={32}
          dir="auto"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)]"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
        />
      </div>
      <Segmented
        label={t("rules.radius")}
        value={String(draft.radius)}
        options={PLACE_RADII.map((m) => ({ value: String(m), label: t("rules.radiusM", { m }) }))}
        pick={(v) => setDraft({ ...draft, radius: Number(v) as PlaceDraft["radius"] })}
      />
      {canPin ? (
        <section aria-label={t("rules.pin")} className="flex flex-col gap-2">
          <div className="flex items-center gap-3 rounded-xl border border-[var(--rule)] p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]">
              <Icon name="mapPin" size={18} />
            </span>
            <span className="min-w-0 flex-1 text-sm">
              <span className="block font-medium">{pinned ? t("rules.pinned") : t("rules.pinHere")}</span>
              <span className="block text-xs text-[var(--muted)]">
                {fix ? t("rules.accuracy", { m: Math.round(fix.accuracy) }) : t("rules.pinAbout")}
              </span>
            </span>
          </div>
          <Button variant="secondary" disabled={busy} onClick={usePosition}>
            <Icon name="locate" size={16} />
            {busy ? t("rules.locating") : t("rules.useLocation")}
          </Button>
          {note === "foreground" ? <ForegroundNote /> : null}
          {note === "denied" ? <p className="text-xs text-[var(--danger)]">{t("rules.loc.denied")}</p> : null}
          {note === "failed" ? <p className="text-xs text-[var(--danger)]">{t("rules.loc.failed")}</p> : null}
          <p className="text-xs text-[var(--muted)]">{t("rules.loc.private")}</p>
        </section>
      ) : (
        <p className="flex items-start gap-2 text-xs text-[var(--muted)]">
          <Icon name="phone" size={14} className="mt-0.5" />
          {t("rules.webPin")}
        </p>
      )}
      <div className="flex items-center gap-2">
        {place ? (
          <Button
            variant="ghost"
            className="-ms-2 text-[var(--danger)]"
            onClick={() => void act.deletePlace(place).then(() => openSheet(null))}
          >
            {t("rules.delete")}
          </Button>
        ) : null}
        <Button variant="ghost" className="ms-auto" onClick={() => done(null)}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={!draft.name.trim() || busy}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  )
}

const ROLE_EMOJI = { office: "🏢", home: "🏠", gym: "🏋️", campus: "🎓" } as const
