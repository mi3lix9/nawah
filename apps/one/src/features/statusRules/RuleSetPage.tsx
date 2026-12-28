// One set of rules: its name, the days it works, and its rules. A saved set changes as I go; a new one (my copy of a ready
// set) waits for "Turn on these rules".
import { rulePlaceIds, sharedDays } from "@nawah/client"
import { MAX_RULES_PER_GROUP } from "@nawah/contracts"
import { useState } from "react"
import { NEW, replace, ruleHref, settingsHref } from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Confirm, Empty, Row, RowGroup, Section, Switch } from "../../ui/index.ts"
import { EmojiField, EmojiLead, Lead, NotSaved, Page, useOffline, useSavedName } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"
import { useStatusRulesActions } from "./actions.ts"
import { deviceWorkDays, useRuleSet, waits } from "./draft.ts"
import { DayChips } from "./fields.tsx"
import { NowTag } from "./StatusRulesPage.tsx"
import { ruleLine, ruleText } from "./words.ts"

export const RuleSetPage = ({ id }: { id: string }) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const offline = useOffline()
  const { isNew, draft, rank, update, setDays, editRule } = useRuleSet(id)
  const { save, row } = useSaves()
  const name = useSavedName(draft?.name ?? "", (next) => void save("set", () => update({ name: next })))
  const [asking, setAsking] = useState(false)
  const [tries, setTries] = useState(0)
  const tried = tries > 0
  const [busy, setBusy] = useState(false)
  const { places, active } = store.statusRules
  const list = settingsHref("status-rules")
  if (!draft)
    return (
      <Page title={t("rules.title")}>
        <Empty icon="clock" title={t("rules.setGone")} />
      </Page>
    )
  const shown = name.value
  const nameMissing = shown.trim() === ""
  const days = sharedDays(draft.rules)
  // What still waits for a place can't be saved: the server knows only places I have.
  const ready = draft.rules.filter((r) => !waits(r, places))
  const turnOn = async () => {
    setTries((n) => n + 1)
    if (nameMissing || ready.length === 0 || busy) return
    setBusy(true)
    const done = await act.addGroup({ ...draft, name: shown.trim(), rules: ready }, rank)
    setBusy(false)
    if (!done) return
    await replace(list)
    setUi({ newRules: null })
  }
  return (
    <Page title={isNew ? t("rules.newSet") : draft.name}>
      {isNew ? <Lead>{t("rules.yourCopy")}</Lead> : null}
      <EmojiField
        emoji={draft.emoji}
        onEmoji={(emoji) => void save("set", () => update({ emoji }))}
        label={t("rules.name")}
        placeholder={t("rules.setNamePlaceholder")}
        max={40}
        value={shown}
        onChange={name.onChange}
        error={nameMissing && (tried || !isNew) ? t("rules.needName") : null}
        tries={tries}
      />
      <NotSaved {...row("set")} />
      {days ? (
        <Section title={t("rules.workDays")} hint={t("rules.daysHint")}>
          <div className="rounded-card bg-bubble p-3">
            <DayChips
              label={t("rules.workDays")}
              days={days}
              order={deviceWorkDays()}
              // At least one day stays.
              onChange={(next) =>
                next.length > 0 && !offline ? void save("set", () => setDays(days, next)) : undefined
              }
            />
          </div>
        </Section>
      ) : null}
      <Section title={t("rules.inSet")} hint={t(isNew ? "rules.waitHint" : "rules.higherWinsHere")}>
        <RowGroup>
          {draft.rules.map((r) => {
            const wait = waits(r, places)
            return (
              <Row
                key={r.id}
                lead={<EmojiLead emoji={r.set.emoji ?? r.emoji} />}
                label={<bdi>{ruleText(r)}</bdi>}
                tag={active?.ruleId === r.id ? <NowTag /> : undefined}
                sub={
                  wait ? (
                    <b className="font-semibold text-warn">
                      {t(rulePlaceIds(r).length > 1 ? "rules.choosePlaces" : "rules.choosePlace")}
                    </b>
                  ) : (
                    <bdi>{ruleLine(r, places)}</bdi>
                  )
                }
                flat={!wait}
                href={ruleHref(id, r.id)}
                end={
                  wait ? null : (
                    <Switch
                      label={ruleText(r)}
                      checked={r.enabled}
                      disabled={offline}
                      onCheckedChange={(enabled) => void save("set", () => editRule(r.id, (x) => ({ ...x, enabled })))}
                    />
                  )
                }
              />
            )
          })}
          {draft.rules.length < MAX_RULES_PER_GROUP ? (
            <Row icon="plus" tone="accent" label={t("rules.addRule")} href={ruleHref(id, NEW)} />
          ) : null}
        </RowGroup>
      </Section>
      {isNew ? (
        <div className="flex flex-col gap-2 py-2">
          <Button variant="main" wide busy={busy} disabled={offline} onClick={() => void turnOn()}>
            {t("rules.turnOnSet")}
          </Button>
          {tried && ready.length === 0 ? (
            <p role="alert" className="m-0 px-3 text-sub text-danger">
              {t("rules.needRule")}
            </p>
          ) : null}
        </div>
      ) : (
        <RowGroup>
          <Row
            icon="trash"
            tone="danger"
            label={t("rules.deleteNamed", { name: iso(draft.name) })}
            flat
            disabled={offline}
            onClick={() => setAsking(true)}
          />
        </RowGroup>
      )}
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("rules.deleteTitle", { name: iso(draft.name) })}
        text={t("rules.deleteText")}
        action={t("rules.delete")}
        icon="trash"
        onConfirm={() => {
          const group = store.statusRules.groups.find((g) => g.id === id)
          if (group) void act.deleteGroup(group).then((ok) => (ok ? replace(list) : undefined))
        }}
      />
    </Page>
  )
}
