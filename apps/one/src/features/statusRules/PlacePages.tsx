// Settings › Status rules › Places, and one place. Where a place is stays on the phone that saved it; the server gets its name,
// emoji and size. Before the first one, a sheet says why location is needed, then asks for it, then for all the time.
import { rulePlaceIds } from "@nawah/client"
import { MAX_PLACES, PLACE_RADII, type Place, type PlaceDraft, type PlaceId } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { NEW, placeHref, replace, settingsHref } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Choice, Confirm, Empty, Icon, Row, RowGroup, Section, Sheet } from "../../ui/index.ts"
import { EmojiField, EmojiLead, Lead, Note, Page, useOffline, useSaveSoon } from "../settings/pieces.tsx"
import { markSaved } from "../settings/save.ts"
import { useStatusRulesActions } from "./actions.ts"
import { canPin, setPin, usePins } from "./pins.ts"

type Permission = "notDetermined" | "restricted" | "denied" | "whenInUse" | "always"

const permission = (): Permission => {
  try {
    return (One.Location?.getPermissionStatus() as Permission | undefined) ?? "denied"
  } catch {
    return "denied"
  }
}

/** Location is allowed only while the app is open: so are rules with places. */
const ForegroundNote = () => (
  <Note
    icon="info"
    title={t("rules.loc.openOnly")}
    action={<Button onClick={() => void One.openSettings()}>{t("push.openPhone")}</Button>}
  >
    {t("rules.loc.foregroundOnly")}
  </Note>
)

const useRulesWith = (id: string | undefined) =>
  useSessionState()
    .store.statusRules.groups.flatMap((g) => g.rules)
    .filter((r) => id && rulePlaceIds(r).includes(id as PlaceId)).length

const PlaceRow = ({ place }: { place: Place }) => {
  const pins = usePins()
  const used = useRulesWith(place.id)
  const words = [
    canPin ? t(pins[place.id] ? "rules.pinned" : "rules.notPinned") : null,
    t("rules.usedBy", { count: used }),
  ]
  return (
    <Row
      lead={<EmojiLead emoji={place.emoji} />}
      label={<bdi>{place.name}</bdi>}
      sub={words.filter(Boolean).join(" · ")}
      href={placeHref(place.id)}
    />
  )
}

export const PlacesPage = () => {
  const { places } = useSessionState().store.statusRules
  const pins = usePins()
  const offline = useOffline()
  const [perm, setPerm] = useState<Permission | null>(null)
  useEffect(() => setPerm(canPin ? permission() : null), [])
  return (
    <Page title={t("rules.places")}>
      <Lead>{t("rules.placesLead")}</Lead>
      {perm === "whenInUse" && Object.keys(pins).length > 0 ? <ForegroundNote /> : null}
      <RowGroup>
        {places.map((p) => (
          <PlaceRow key={p.id} place={p} />
        ))}
        {places.length < MAX_PLACES ? (
          <Row icon="plus" tone="accent" label={t("rules.addPlace")} disabled={offline} href={placeHref(NEW)} />
        ) : null}
      </RowGroup>
    </Page>
  )
}

interface Fix {
  readonly latitude: number
  readonly longitude: number
  /** In metres; null for one saved earlier. */
  readonly accuracy: number | null
}

/** Where this phone is, with the steps to be allowed to ask. */
const useLocate = (onFix: (fix: Fix) => void) => {
  const [step, setStep] = useState<"why" | "always" | null>(null)
  const [trouble, setTrouble] = useState<"denied" | "failed" | "openOnly" | null>(null)
  const [busy, setBusy] = useState(false)
  const pins = usePins()
  const locate = async () => {
    setBusy(true)
    setTrouble(null)
    try {
      const p = await One.Location.getCurrentPosition()
      onFix({ latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy })
    } catch {
      setTrouble("failed")
    } finally {
      setBusy(false)
    }
  }
  const start = () => {
    const now = permission()
    if (now !== "always" && now !== "whenInUse") return setStep("why")
    void locate()
    // The first place asks for all the time once; after that a note says what is missing.
    if (now === "whenInUse") {
      if (Object.keys(pins).length === 0) setStep("always")
      else setTrouble("openOnly")
    }
  }
  const allow = async () => {
    if (step === "why") {
      const r = (await One.Location.requestWhenInUsePermission().catch(() => "denied")) as Permission
      if (r !== "whenInUse" && r !== "always") {
        setStep(null)
        return setTrouble("denied")
      }
      void locate()
      setStep(r === "always" ? null : "always")
    } else {
      const r = (await One.Location.requestAlwaysAuthorization().catch(() => "denied")) as Permission
      setStep(null)
      if (r !== "always") setTrouble("openOnly")
    }
  }
  const notNow = () => {
    if (step === "always") setTrouble("openOnly")
    setStep(null)
  }
  const title = t(step === "always" ? "rules.loc.alwaysTitle" : "rules.loc.title")
  const sheet = (
    <Sheet
      open={step !== null}
      onCancel={notNow}
      label={title}
      title={title}
      foot={
        <>
          <Button variant="main" wide onClick={() => void allow()}>
            {t("rules.continue")}
          </Button>
          <Button wide onClick={notNow}>
            {t("rules.loc.notNow")}
          </Button>
        </>
      }
    >
      <div className="px-2 pb-2">
        <Lead className="px-2">{t(step === "always" ? "rules.loc.alwaysBody" : "rules.loc.body")}</Lead>
      </div>
    </Sheet>
  )
  const note =
    trouble === "openOnly" ? (
      <ForegroundNote />
    ) : trouble ? (
      <p role="alert" className="m-0 px-3 text-sub wrap-anywhere text-danger">
        {t(`rules.loc.${trouble}`)}
      </p>
    ) : null
  return { start, busy, sheet, note }
}

const RADIUS_WORDS = { 100: "rules.near100", 200: "rules.near200", 500: "rules.near500" } as const

/** A place's name, where it is and how far counts. `place` null: a new one, saved by its button. */
export const PlaceForm = ({
  place,
  onDone,
}: {
  place: Place | null
  /** Saved: its id. */
  onDone: (id: PlaceId | null) => void
}) => {
  const act = useStatusRulesActions()
  const offline = useOffline()
  const pins = usePins()
  const [draft, setDraft] = useState<PlaceDraft>(() =>
    place ? { name: place.name, emoji: place.emoji, radius: place.radius } : { name: "", emoji: "📍", radius: 200 },
  )
  const [fix, setFix] = useState<Fix | null>(null)
  const [tries, setTries] = useState(0)
  const tried = tries > 0
  const [busy, setBusy] = useState(false)
  const pin = place ? pins[place.id] : undefined
  const at = fix ?? (pin ? { latitude: pin.latitude, longitude: pin.longitude, accuracy: null } : null)
  const save = async (d: PlaceDraft, where: Fix | null) => {
    const p = await act.savePlace(place?.id ?? null, { ...d, name: d.name.trim() })
    if (p && where) setPin(p.id, { latitude: where.latitude, longitude: where.longitude, radius: p.radius })
    if (p) markSaved()
    return p
  }
  const { soon: saveSoon } = useSaveSoon((d: PlaceDraft) => void save(d, at))
  const set = (patch: Partial<PlaceDraft>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    if (place && next.name.trim() !== "") saveSoon(next)
  }
  const {
    start,
    busy: locating,
    sheet,
    note,
  } = useLocate((f) => {
    setFix(f)
    if (place) void save(draft, f)
  })
  const missing = draft.name.trim() === ""
  const here = (main: boolean) => (
    <Button variant={main ? "main" : "plain"} busy={locating} onClick={start}>
      <Icon name="mapPin" size={18} />
      {t(locating ? "rules.locating" : "rules.useHere")}
    </Button>
  )
  return (
    <>
      <EmojiField
        emoji={draft.emoji}
        onEmoji={(emoji) => set({ emoji })}
        label={t("rules.placeName")}
        placeholder={t("rules.placeExample")}
        max={32}
        value={draft.name}
        onChange={(name) => set({ name })}
        error={missing && (tried || place) ? t("rules.needName") : null}
        tries={tries}
      />
      {!canPin ? (
        <Note icon="mobile" title={t(place ? "rules.onPhone" : "rules.finishOnPhone")}>
          {t(place ? "rules.onPhoneText" : "rules.finishOnPhoneText")}
        </Note>
      ) : at ? (
        <Section
          hint={
            at.accuracy === null ? t("rules.pinned") : t("rules.pinnedTo", { m: Math.max(1, Math.round(at.accuracy)) })
          }
        >
          <div className="flex h-37 items-center justify-center rounded-card bg-accent-soft text-accent-text">
            <span className="flex h-24 w-24 items-center justify-center rounded-pill border-2 border-accent bg-selected">
              <Icon name="mapPin" size={26} />
            </span>
          </div>
          <div className="px-3">{here(false)}</div>
        </Section>
      ) : (
        <Note icon="mapPin" title={t("rules.goThere")} action={here(true)}>
          {t("rules.goThereText")}
        </Note>
      )}
      {note}
      <Section title={t("rules.howFar")}>
        <Choice
          label={t("rules.howFar")}
          value={String(draft.radius)}
          options={PLACE_RADII.map((m) => ({ value: String(m), label: t(RADIUS_WORDS[m]) }))}
          onPick={(v) => set({ radius: Number(v) as PlaceDraft["radius"] })}
        />
      </Section>
      {place ? null : (
        <div className="py-2">
          <Button
            variant="main"
            wide
            busy={busy}
            disabled={offline}
            onClick={() => {
              setTries((n) => n + 1)
              if (missing || busy) return
              setBusy(true)
              void save(draft, at).then((p) => {
                setBusy(false)
                if (p) onDone(p.id)
              })
            }}
          >
            {t("rules.savePlace")}
          </Button>
        </div>
      )}
      {sheet}
    </>
  )
}

export const PlacePage = ({ id }: { id: string | null }) => {
  const { places } = useSessionState().store.statusRules
  const act = useStatusRulesActions()
  const offline = useOffline()
  const place = places.find((p) => p.id === id) ?? null
  const used = useRulesWith(id ?? undefined)
  const [asking, setAsking] = useState(false)
  const list = settingsHref("places")
  if (id !== null && !place)
    return (
      <Page title={t("rules.places")}>
        <Empty icon="mapPin" title={t("rules.placeGone")} />
      </Page>
    )
  return (
    <Page title={place ? place.name : t("rules.newPlace")}>
      <PlaceForm place={place} onDone={() => void replace(list)} />
      {place ? (
        <RowGroup>
          <Row
            icon="trash"
            tone="danger"
            label={t("rules.deletePlace")}
            {...(used ? { sub: t("rules.placeUsed", { count: used }) } : {})}
            flat
            disabled={offline}
            onClick={() => setAsking(true)}
          />
        </RowGroup>
      ) : null}
      {place ? (
        <Confirm
          open={asking}
          onClose={() => setAsking(false)}
          title={t("rules.deleteTitle", { name: iso(place.name) })}
          {...(used ? { text: t("rules.placeUsed", { count: used }) } : {})}
          action={t("rules.delete")}
          icon="trash"
          onConfirm={() => void act.deletePlace(place).then((ok) => (ok ? replace(list) : undefined))}
        />
      ) : null}
    </Page>
  )
}
