// One rule: When, what it shows, and until when, with the whole rule in a sentence on top. A saved rule changes as I go, as
// long as it makes sense; a new one waits for its button.
import { rulePlaceIds } from "@nawah/client"
import type { Place, PlaceId, ScheduleWindow, StatusRule } from "@nawah/contracts"
import { useState } from "react"
import { NEW, replace, ruleSetHref, settingsHref } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Choice,
  Confirm,
  Empty,
  Row,
  RowGroup,
  Section,
  Select,
  Sheet,
  useInSight,
  useToast,
} from "../../ui/index.ts"
import { EmojiField, NotSaved, Page, Says, useOffline, useSaveSoon } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"
import { useStatusRulesActions } from "./actions.ts"
import { blankRule, deviceWorkDays, useRuleSet } from "./draft.ts"
import { DateTimeField, DayChips, localDate, TimeSelect } from "./fields.tsx"
import { PlaceForm } from "./PlacePages.tsx"
import { minutesWords, ruleStatusWords, ruleText, saysWords } from "./words.ts"

type When = StatusRule["when"]
type Kind = When["_tag"]

const KINDS = [
  ["schedule", "clock"],
  ["date", "calendar"],
  ["place", "mapPin"],
  ["between", "route"],
] as const satisfies ReadonlyArray<readonly [Kind, string]>
const CAPS = [15, 30, 60, 90, 120, 180, 240, 480, 720]
const TRIPS = [15, 30, 45, 60, 90, 120, 180]

const inHours = (hours: number) => {
  const d = new Date(Date.now() + hours * 3_600_000)
  return `${localDate(d)}T${String(d.getHours()).padStart(2, "0")}:00`
}

/** A first answer of the other kind, with the place it already had. */
const whenOf = (kind: Kind, places: ReadonlyArray<Place>, prev: When): When => {
  const first = (
    prev._tag === "place" ? prev.placeId : prev._tag === "between" ? prev.toPlaceId : places[0]?.id
  ) as PlaceId
  switch (kind) {
    case "schedule":
      return { _tag: "schedule", days: deviceWorkDays(), start: "09:00", end: "17:00" }
    case "date":
      return { _tag: "date", from: inHours(1), to: inHours(25) }
    case "place":
      return { _tag: "place", placeId: first ?? ("" as PlaceId) }
    case "between":
      return {
        _tag: "between",
        fromPlaceId: first ?? ("" as PlaceId),
        toPlaceId: places.find((p) => p.id !== first)?.id ?? ("" as PlaceId),
        maxMinutes: 60,
      }
  }
}

/** What is still wrong with it, or null. */
const problem = (r: StatusRule, places: ReadonlyArray<Place>): string | null => {
  const w = r.when
  if ((r.set.text ?? "").trim() === "") return t("rules.needText")
  if (w._tag === "schedule" && w.days.length === 0) return t("rules.needDays")
  if (w._tag === "date" && w.from >= w.to) return t("rules.needOrder")
  if (rulePlaceIds(r).some((id) => !places.some((p) => p.id === id))) return t("rules.needPlace")
  if (w._tag === "between" && w.fromPlaceId === w.toPlaceId) return t("rules.needTwoPlaces")
  if (r.only && r.only.days.length === 0) return t("rules.needDays")
  return null
}

/** As it is saved: its name in the list is what it shows. */
const settled = (r: StatusRule): StatusRule => {
  const text = (r.set.text ?? "").trim()
  const emoji = r.set.emoji || r.emoji
  return { ...r, name: text.slice(0, 40), emoji, set: { ...r.set, emoji, text } }
}

/** Changes to a rule, by field: what isn't in here isn't mine to save. */
type Edits = Partial<Omit<StatusRule, "set">> & { readonly set?: Partial<StatusRule["set"]> }
const edited = (r: StatusRule, e: Edits): StatusRule => ({ ...r, ...e, set: { ...r.set, ...e.set } })

const WindowFields = ({ w, onChange }: { w: ScheduleWindow; onChange: (w: ScheduleWindow) => void }) => (
  <div className="flex flex-col gap-3 p-3">
    <DayChips
      label={t("rules.days")}
      days={w.days}
      order={deviceWorkDays()}
      onChange={(days) => onChange({ ...w, days })}
    />
    <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2">
      <TimeSelect label={t("rules.start")} value={w.start} onPick={(start) => onChange({ ...w, start })} />
      <TimeSelect label={t("rules.end")} value={w.end} onPick={(end) => onChange({ ...w, end })} />
    </div>
    {w.end <= w.start ? <p className="m-0 text-meta text-muted">{t("rules.pastMidnight")}</p> : null}
  </div>
)

/** A row with a place in it: my places to choose from, or a new one. */
const PlaceRow = ({ label, value, onPick }: { label: string; value: string; onPick: (id: PlaceId) => void }) => {
  const { places } = useSessionState().store.statusRules
  const [open, setOpen] = useState<"pick" | "new" | null>(null)
  const now = places.find((p) => p.id === value)
  const close = () => setOpen(null)
  const pick = (id: PlaceId) => {
    onPick(id)
    close()
  }
  const title = t(open === "new" ? "rules.newPlace" : "rules.pickPlace")
  return (
    <>
      <Row
        label={label}
        value={
          now ? <bdi>{`${now.emoji} ${now.name}`}</bdi> : <b className="font-semibold text-warn">{t("rules.choose")}</b>
        }
        onClick={() => setOpen(places.length ? "pick" : "new")}
      />
      <Sheet
        open={open !== null}
        onCancel={close}
        label={title}
        title={title}
        sizeKey={open ?? ""}
        className="md:max-w-110"
        {...(open === "new" && places.length ? { onBack: () => setOpen("pick") } : {})}
      >
        <div className="flex flex-col gap-2 px-2 pb-3">
          {open === "new" ? (
            <PlaceForm place={null} onDone={(id) => id && pick(id)} />
          ) : (
            <>
              <Choice
                className="bg-field"
                label={label}
                value={value}
                options={places.map((p) => ({ value: p.id as string, label: `${p.emoji} ${p.name}` }))}
                onPick={(id) => pick(id as PlaceId)}
              />
              <RowGroup className="bg-field">
                <Row icon="plus" tone="accent" label={t("rules.addPlace")} onClick={() => setOpen("new")} />
              </RowGroup>
            </>
          )}
        </div>
      </Sheet>
    </>
  )
}

const longest = (list: ReadonlyArray<number>, now: number) =>
  (list.includes(now) ? list : [...list, now].sort((a, b) => a - b)).map((m) => ({
    value: String(m),
    label: minutesWords(m),
  }))

export const RulePage = ({ setId, ruleId }: { setId: string; ruleId: string }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const offline = useOffline()
  const { isNew: inNewSet, draft, rank, addRule, editRule, dropRule } = useRuleSet(setId)
  const { save, row } = useSaves()
  const toast = useToast()
  const { places } = store.statusRules
  const existing = draft?.rules.find((r) => r.id === ruleId)
  const isNew = ruleId === NEW
  const [blank] = useState(blankRule)
  // Only what I changed here and isn't sent yet: the rest is the rule as it is now, on every device.
  const [mine, setMine] = useState<Edits>({})
  const [typed, setTyped] = useState("")
  const base = isNew ? blank : existing
  const rule = base ? edited(base, mine) : null
  const [tries, setTries] = useState(0)
  const tried = tries > 0
  const said = useInSight<HTMLParagraphElement>(tries)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const { soon, cancel } = useSaveSoon((edits: Edits) => {
    setMine({})
    void save("rule", () => editRule(ruleId, (r) => settled(edited(r, edits))))
  })
  if (!draft || !rule)
    return (
      <Page title={t("rules.title")}>
        <Empty icon="clock" title={t("rules.gone")} />
      </Page>
    )
  const wrong = problem(rule, places)
  const set = (patch: Edits) => {
    const next: Edits = { ...mine, ...patch, set: { ...mine.set, ...patch.set } }
    setMine(next)
    if (isNew) return
    // What makes no sense yet waits, with all that was changed before it.
    if (problem(edited(rule, next), places) === null) soon(next)
    else cancel()
  }
  const show = (patch: Partial<StatusRule["set"]>) => set({ set: patch })
  const text = rule.set.text ?? ""
  const w = rule.when
  const toPlace = w._tag === "place" || w._tag === "between"
  /** A rule of my own, in no set yet: turning it on makes its set. */
  const alone = inNewSet && draft.rules.length === 0 && draft.name === ""
  const turnOn = async () => {
    setTries((n) => n + 1)
    if (wrong || busy) return
    const r = settled(rule)
    setBusy(true)
    const done = alone
      ? (await act.addGroup({ ...draft, name: r.name, emoji: r.emoji, rules: [r] }, rank)) !== undefined
      : await addRule(r).catch((e: Error) => toast(e.message))
    setBusy(false)
    if (!done) return
    await replace(alone ? settingsHref("status-rules") : ruleSetHref(setId))
    if (alone) setUi({ newRules: null })
  }
  const remove = async () => {
    // A set can't be empty: with its last rule it goes too.
    const group = store.statusRules.groups.find((g) => g.id === setId)
    const last = !inNewSet && draft.rules.length === 1
    const done = last
      ? group !== undefined && (await act.deleteGroup(group))
      : await dropRule(ruleId).catch((e: Error) => toast(e.message))
    if (done) await replace(last ? settingsHref("status-rules") : ruleSetHref(setId))
  }
  return (
    <Page title={isNew ? t("rules.newRule") : ruleText(existing ?? rule)}>
      <Says live>
        <span>{saysWords(rule, places)}</span>
        <b dir="auto">
          {ruleStatusWords(rule) || t("rules.noText")}
          {rule.set.dnd ? ` · ${t("presence.dnd")}` : ""}
        </b>
      </Says>
      {wrong && (tried || !isNew) ? (
        <p ref={said} role="alert" className="m-0 px-3 text-sub wrap-anywhere text-danger">
          {isNew ? wrong : `${wrong} ${t("rules.notYetSaved")}`}
        </p>
      ) : null}

      <NotSaved {...row("rule")} />

      <Section title={t("rules.when")}>
        <Choice<Kind>
          label={t("rules.when")}
          value={w._tag}
          options={KINDS.map(([value, icon]) => ({ value, icon, label: t(`rules.kind.${value}`) }))}
          onPick={(kind) => kind !== w._tag && set({ when: whenOf(kind, places, w) })}
        />
      </Section>
      <Section hint={toPlace ? t("rules.privacy") : undefined}>
        <RowGroup>
          {w._tag === "schedule" ? (
            <WindowFields w={w} onChange={(x) => set({ when: { _tag: "schedule", ...x } })} />
          ) : w._tag === "date" ? (
            <div className="flex flex-col gap-3 p-3">
              <DateTimeField
                label={t("rules.start")}
                value={w.from}
                onChange={(from) => set({ when: { ...w, from } })}
              />
              <DateTimeField label={t("rules.end")} value={w.to} onChange={(to) => set({ when: { ...w, to } })} />
            </div>
          ) : w._tag === "place" ? (
            <PlaceRow
              label={t("rules.place")}
              value={w.placeId}
              onPick={(placeId) => set({ when: { ...w, placeId } })}
            />
          ) : (
            <>
              <PlaceRow
                label={t("rules.leave")}
                value={w.fromPlaceId}
                onPick={(fromPlaceId) => set({ when: { ...w, fromPlaceId } })}
              />
              <PlaceRow
                label={t("rules.untilArrive")}
                value={w.toPlaceId}
                onPick={(toPlaceId) => set({ when: { ...w, toPlaceId } })}
              />
              <div className="p-3">
                <Select
                  label={t("rules.stopAfter")}
                  value={String(w.maxMinutes)}
                  options={longest(TRIPS, w.maxMinutes)}
                  onPick={(v) => set({ when: { ...w, maxMinutes: Number(v) } })}
                />
              </div>
            </>
          )}
          {toPlace || rule.only ? (
            <Row
              label={t("rules.onlyWindow")}
              on={rule.only !== null}
              onToggle={(on) =>
                set({ only: on ? { days: [0, 1, 2, 3, 4, 5, 6], start: "07:00", end: "18:00" } : null })
              }
            />
          ) : null}
          {rule.only ? <WindowFields w={rule.only} onChange={(only) => set({ only })} /> : null}
        </RowGroup>
      </Section>

      <Section title={t("rules.show")}>
        <RowGroup>
          <EmojiField
            emoji={rule.set.emoji || rule.emoji}
            onEmoji={(emoji) => show({ emoji })}
            label={t("me.statusText")}
            placeholder={t("rules.textPlaceholder")}
            max={100}
            value={typed.trim() === text.trim() ? typed : text}
            onChange={(next) => {
              setTyped(next)
              show({ text: next })
            }}
          />
          <Row
            icon="moon"
            label={t("presence.dnd")}
            sub={t("rules.dndSub")}
            on={rule.set.dnd}
            onToggle={(dnd) => show({ dnd })}
          />
          <Row
            icon="eye"
            label={t("rules.away")}
            sub={t("rules.awaySub")}
            on={rule.set.away}
            onToggle={(away) => show({ away })}
          />
        </RowGroup>
      </Section>

      <Section title={t("rules.until")}>
        <RowGroup>
          <Row icon="check" label={t(`rules.until.${w._tag}`)} />
          <Row
            icon="clock"
            label={t("rules.cap")}
            sub={t("rules.capSub")}
            on={rule.maxMinutes !== null}
            onToggle={(on) => set({ maxMinutes: on ? 180 : null })}
          />
          {rule.maxMinutes !== null ? (
            <div className="p-3">
              <Select
                label={t("rules.stopAfter")}
                value={String(rule.maxMinutes)}
                options={longest(CAPS, rule.maxMinutes)}
                onPick={(v) => set({ maxMinutes: Number(v) })}
              />
            </div>
          ) : null}
        </RowGroup>
      </Section>

      {isNew ? (
        <div className="py-2">
          <Button variant="main" wide busy={busy} disabled={offline} onClick={() => void turnOn()}>
            {t(alone || !inNewSet ? "rules.turnOnRule" : "rules.addRule")}
          </Button>
        </div>
      ) : (
        <RowGroup>
          <Row
            icon="trash"
            tone="danger"
            label={t("rules.deleteRule")}
            flat
            disabled={offline}
            onClick={() => setAsking(true)}
          />
        </RowGroup>
      )}
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("rules.deleteRuleTitle")}
        {...(!inNewSet && draft.rules.length === 1 ? { text: t("rules.lastRule") } : {})}
        action={t("rules.delete")}
        icon="trash"
        onConfirm={() => void remove()}
      />
    </Page>
  )
}
