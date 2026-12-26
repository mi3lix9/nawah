// Settings › Status rules: what sets my status now, with Pause; my rule sets, the higher one first; and Places. New sets start
// from a ready one or from one rule of my own.
import { activeRule, moveItem, rulesPaused, STATUS_PRESETS, type StatusPreset } from "@nawah/client"
import { MAX_RULE_GROUPS, PAUSE_FOREVER, type StatusRuleGroup } from "@nawah/contracts"
import { useState } from "react"
import { navigate, NEW, ruleHref, ruleSetHref, settingsHref } from "../../app/nav.ts"
import { customWords } from "../../app/select.ts"
import { setUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Icon, Menu, Row, RowGroup, SearchPill, Section, Sheet, Switch } from "../../ui/index.ts"
import { EmojiLead, Moves, Note, Page, Says, useOffline } from "../settings/pieces.tsx"
import { markSaved } from "../settings/save.ts"
import { plain } from "../settings/search.ts"
import { useMyStatus } from "../status/rows.tsx"
import { useStatusRulesActions } from "./actions.ts"
import { blankSet, copyOf } from "./draft.ts"
import { groupLine, momentWords, presetName, presetSub, ruleStatusWords } from "./words.ts"

const HOUR = 3_600_000

/** The end of today, here. */
const endOfToday = (now: number) => new Date(now).setHours(24, 0, 0, 0)

/** "Now", beside what sets my status. */
export const NowTag = () => (
  <span className="rounded-pill bg-accent-soft px-2 py-0.5 text-tiny font-semibold text-accent-text">
    {t("rules.now")}
  </span>
)

const NowCard = () => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const offline = useOffline()
  const status = useMyStatus()
  const s = store.statusRules
  const now = Date.now()
  if (rulesPaused(s, now))
    return (
      <Note
        icon="pause"
        title={
          s.pausedUntil === PAUSE_FOREVER
            ? t("rules.isPaused")
            : t("rules.isPausedUntil", { time: momentWords(s.pausedUntil!, now) })
        }
        action={
          <Button variant="main" disabled={offline} onClick={() => void act.pause(null).then((x) => x && markSaved())}>
            {t("rules.startAgain")}
          </Button>
        }
      >
        {t("rules.staysAsIs")}
      </Note>
    )
  const found = activeRule(s)
  const words = found ? ruleStatusWords(found.rule) : status?.custom ? customWords(status.custom) : t("rules.noStatus")
  const about = [
    found ? t("rules.fromSet", { name: iso(found.group.name) }) : t("rules.noneActive"),
    s.nextChangeAt !== null ? t("rules.changesAt", { time: momentWords(s.nextChangeAt, now) }) : null,
  ]
  return (
    <Says>
      <span className="text-meta text-muted">{t("rules.now")}</span>
      <b dir="auto" className="text-title leading-tight font-bold">
        {words}
      </b>
      <span className="text-sub text-ink-2">{about.filter(Boolean).join(" ")}</span>
      <Menu
        label={t("rules.pause")}
        align="start"
        items={[
          { value: "1h", label: t("rules.pause1h"), icon: "clock" },
          { value: "today", label: t("rules.pauseToday"), icon: "moon" },
          { value: "forever", label: t("rules.pauseForever"), icon: "pause" },
        ]}
        onPick={(v) =>
          void act
            .pause(v === "1h" ? now + HOUR : v === "today" ? endOfToday(now) : PAUSE_FOREVER)
            .then((x) => x && markSaved())
        }
        trigger={
          <Button className="mt-2" disabled={offline}>
            <Icon name="pause" size={18} />
            {t("rules.pause")}
          </Button>
        }
      />
    </Says>
  )
}

const SetRow = ({
  g,
  index,
  groups,
  ordering,
}: {
  g: StatusRuleGroup
  index: number
  groups: ReadonlyArray<StatusRuleGroup>
  ordering: boolean
}) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const offline = useOffline()
  const s = store.statusRules
  const active = s.active?.groupId === g.id && !rulesPaused(s, Date.now())
  return (
    <Row
      lead={<EmojiLead emoji={g.emoji} />}
      label={<bdi>{g.name}</bdi>}
      tag={active ? <NowTag /> : undefined}
      sub={<bdi>{groupLine(g, s.places)}</bdi>}
      flat
      href={ruleSetHref(g.id)}
      end={
        ordering ? (
          <Moves
            name={g.name}
            index={index}
            count={groups.length}
            onMove={(to) =>
              void act.reorder(moveItem(groups, index, to).map((x) => x.id)).then((x) => x && markSaved())
            }
          />
        ) : (
          <Switch
            label={g.name}
            checked={g.enabled}
            disabled={offline}
            onCheckedChange={(on) => void act.setGroupEnabled(g, on).then((x) => x && markSaved())}
          />
        )
      }
    />
  )
}

/** Ready sets to start from, and a rule of my own. */
const ReadySheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { places } = useSessionState().store.statusRules
  const [query, setQuery] = useState("")
  const q = plain(query.trim())
  const list = STATUS_PRESETS.filter((p) => plain(`${presetName(p)} ${presetSub(p)}`).includes(q))
  const start = (p: StatusPreset | null) => {
    onClose()
    setUi({ newRules: p ? copyOf(p, places) : blankSet() })
    void navigate(p ? ruleSetHref(NEW) : ruleHref(NEW, NEW))
  }
  return (
    <Sheet open={open} onCancel={onClose} label={t("rules.add")} title={t("rules.add")} className="md:max-w-110">
      <div className="flex flex-col gap-2 px-2 pt-1 pb-3">
        <SearchPill
          label={t("rules.searchTemplates")}
          placeholder={t("rules.searchFor")}
          value={query}
          onChange={setQuery}
        />
        {list.length ? (
          <RowGroup className="bg-field">
            {list.map((p) => (
              <Row
                key={p.id}
                lead={<EmojiLead emoji={p.emoji} />}
                label={presetName(p)}
                sub={presetSub(p)}
                value={
                  <span role="img" aria-label={t(p.uses.length ? "rules.usesPlaces" : "rules.usesTimes")}>
                    <Icon name={p.uses.length ? "mapPin" : "clock"} size={18} />
                  </span>
                }
                onClick={() => start(p)}
              />
            ))}
          </RowGroup>
        ) : (
          <p role="status" className="m-0 px-3 py-6 text-center text-sub text-muted">
            {t("rules.noTemplates")}
          </p>
        )}
        <RowGroup className="bg-field">
          <Row icon="plus" tone="accent" label={t("rules.makeOwn")} onClick={() => start(null)} />
        </RowGroup>
      </div>
    </Sheet>
  )
}

export const StatusRulesPage = () => {
  const { groups, places } = useSessionState().store.statusRules
  const offline = useOffline()
  const [ready, setReady] = useState(false)
  const [ordering, setOrdering] = useState(false)
  const placesRow = (
    <Row
      icon="mapPin"
      label={t("rules.places")}
      value={places.map((p) => p.name).join(", ") || t("set.none")}
      href={settingsHref("places")}
    />
  )
  return (
    <Page title={t("rules.title")} root>
      {groups.length === 0 ? (
        <>
          <Empty
            icon="clock"
            title={t("rules.empty")}
            text={t("rules.emptySub")}
            action={
              <Button variant="main" disabled={offline} onClick={() => setReady(true)}>
                {t("rules.chooseReady")}
              </Button>
            }
          />
          <RowGroup>{placesRow}</RowGroup>
        </>
      ) : (
        <>
          <NowCard />
          <Section title={t("rules.mine")} hint={t("rules.higherWins")}>
            <RowGroup>
              {groups.map((g, i) => (
                <SetRow key={g.id} g={g} index={i} groups={groups} ordering={ordering && !offline} />
              ))}
              {groups.length < MAX_RULE_GROUPS ? (
                <Row
                  icon="plus"
                  tone="accent"
                  label={t("rules.add")}
                  disabled={offline}
                  onClick={() => setReady(true)}
                />
              ) : null}
            </RowGroup>
          </Section>
          <RowGroup>
            {groups.length > 1 ? (
              <Row
                icon={ordering ? "check" : "arrowUpDown"}
                label={t(ordering ? "set.done" : "rules.order")}
                flat
                disabled={offline}
                onClick={() => setOrdering(!ordering)}
              />
            ) : null}
            {placesRow}
          </RowGroup>
        </>
      )}
      <ReadySheet open={ready} onClose={() => setReady(false)} />
    </Page>
  )
}
