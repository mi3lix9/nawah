// Settings › Status › Status rules (specs/status-rules): what sets my status now, Pause, my rule groups in priority
// order (drag to reorder, a switch each, tap to open), Places, and Add rules.
import { activeRule, moveGroup, moveItem, rulesPaused } from "@nawah/client"
import { PAUSE_FOREVER, type StatusRuleGroup } from "@nawah/contracts"
import { myStatus, customWords } from "../../app/select.ts"
import { settingsHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, Menu, type MenuItem, Switch } from "../../ui/index.ts"
import { DragRow, FolderIcon } from "../folders/parts.tsx"
import { Chevron, SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { useStatusRulesActions } from "./actions.ts"
import { groupLine, momentWords, ruleStatusWords } from "./words.ts"

const ROW = 64

/** The end of today, here. */
export const endOfToday = (now: number) => {
  const d = new Date(now)
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

/** What sets my status now, since when, and what comes next; Pause beside it. */
const NowCard = () => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const s = store.statusRules
  const now = Date.now()
  const paused = rulesPaused(s, now)
  const found = activeRule(s)
  const st = store.me ? myStatus(store, store.me) : null
  const status = found ? ruleStatusWords(found.rule) : st?.custom ? customWords(st.custom) : t("rules.noStatus")
  const pauseItems: ReadonlyArray<MenuItem> = [
    { value: "1h", label: t("rules.pause1h"), icon: "clock" },
    { value: "today", label: t("rules.pauseToday"), icon: "moon" },
    { value: "forever", label: t("rules.pauseForever"), icon: "pause" },
  ]
  return (
    <section
      aria-label={t("rules.now")}
      className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs"
    >
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-[var(--muted)]">{t("rules.now")}</span>
          <span dir="auto" className="mt-0.5 block truncate text-lg font-semibold">
            {status}
          </span>
          <span className="mt-0.5 block text-xs leading-relaxed text-[var(--muted)]">
            {paused
              ? s.pausedUntil === PAUSE_FOREVER
                ? t("rules.pausedForever")
                : t("rules.pausedUntil", { time: momentWords(s.pausedUntil!, now) })
              : [
                  found && s.active ? t("rules.since", { time: momentWords(s.active.since, now) }) : null,
                  found ? t("rules.via", { name: `${found.group.emoji} ${found.group.name}` }) : t("rules.noneActive"),
                  s.nextChangeAt !== null ? t("rules.next", { time: momentWords(s.nextChangeAt, now) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
        </span>
      </div>
      {s.groups.length > 0 ? (
        paused ? (
          <Button variant="primary" className="self-start" onClick={() => void act.pause(null)}>
            <Icon name="play" size={14} />
            {t("rules.resume")}
          </Button>
        ) : (
          <Menu
            label={t("rules.pause")}
            align="start"
            items={pauseItems}
            onPick={(v) =>
              void act.pause(v === "1h" ? now + 60 * 60_000 : v === "today" ? endOfToday(now) : PAUSE_FOREVER)
            }
            trigger={
              <Button variant="secondary" className="self-start">
                <Icon name="pause" size={14} />
                {t("rules.pause")}
              </Button>
            }
          />
        )
      ) : null}
    </section>
  )
}

const GroupRow = ({
  g,
  index,
  groups,
}: {
  g: StatusRuleGroup
  index: number
  groups: ReadonlyArray<StatusRuleGroup>
}) => {
  const { store } = useSessionState()
  const act = useStatusRulesActions()
  const active = store.statusRules.active?.groupId === g.id
  const items: ReadonlyArray<MenuItem> = [
    ...(index > 0 ? [{ value: "up", label: t("rules.moveUp"), icon: "arrowUp" as const }] : []),
    ...(index < groups.length - 1 ? [{ value: "down", label: t("rules.moveDown"), icon: "arrowDown" as const }] : []),
    { value: "delete", label: t("rules.delete"), icon: "trash", danger: true, separated: groups.length > 1 },
  ]
  return (
    <DragRow
      index={index}
      count={groups.length}
      height={ROW}
      label={t("rules.drag", { name: g.name })}
      onMove={(to) => void act.reorder(moveItem(groups, index, to).map((x) => x.id))}
    >
      <button
        type="button"
        onClick={() => openSheet({ _tag: "StatusRuleGroup", groupId: g.id })}
        className="flex h-full min-w-0 flex-1 items-center gap-3 text-start text-sm transition-colors outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
      >
        <FolderIcon emoji={g.emoji} />
        <span className={cn("min-w-0 flex-1", !g.enabled && "opacity-60")}>
          <span className="flex items-center gap-1.5">
            <span dir="auto" className="truncate font-medium">
              {g.name}
            </span>
            {active ? (
              <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 text-[11px] font-semibold text-[var(--accent)]">
                {t("rules.activeBadge")}
              </span>
            ) : null}
          </span>
          <span dir="auto" className="block truncate text-xs text-[var(--muted)]">
            {groupLine(g, store.statusRules.places)}
          </span>
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-1 pe-2 ps-2">
        <Switch
          checked={g.enabled}
          label={t("rules.groupOn", { name: g.name })}
          onCheckedChange={(on) => void act.setGroupEnabled(g, on)}
        />
        <Menu
          label={t("rules.groupMenu", { name: g.name })}
          items={items}
          onPick={(v) => {
            if (v === "delete") void act.deleteGroup(g)
            else {
              const ids = moveGroup(groups, g.id, v === "up" ? -1 : 1)
              if (ids) void act.reorder(ids)
            }
          }}
          trigger={<IconButton label={t("rules.groupMenu", { name: g.name })} icon="more" />}
        />
      </span>
    </DragRow>
  )
}

export const StatusRulesPage = () => {
  const { store } = useSessionState()
  const s = store.statusRules
  const places = s.places
  return (
    <div className="flex flex-col gap-6">
      <NowCard />
      {s.groups.length === 0 ? (
        <section
          aria-label={t("rules.empty")}
          className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--rule-strong)] px-6 py-8 text-center"
        >
          <span aria-hidden="true" className="text-3xl">
            🔀
          </span>
          <h3 className="text-base font-semibold">{t("rules.empty")}</h3>
          <p className="max-w-sm text-sm text-[var(--muted)]">{t("rules.emptySub")}</p>
          <Button variant="primary" className="mt-2" onClick={() => openSheet({ _tag: "AddStatusRules" })}>
            <Icon name="plus" size={16} />
            {t("rules.add")}
          </Button>
        </section>
      ) : (
        <SettingsGroup title={t("rules.list")} hint={t("rules.listHint")}>
          {s.groups.map((g, i) => (
            <GroupRow key={g.id} g={g} index={i} groups={s.groups} />
          ))}
          <SettingsRow
            icon="plus"
            tone="accent"
            label={t("rules.add")}
            onClick={() => openSheet({ _tag: "AddStatusRules" })}
          />
        </SettingsGroup>
      )}
      <SettingsGroup title={t("rules.places")}>
        <SettingsRow
          href={settingsHref("places")}
          lead={<FolderIcon emoji="📍" />}
          label={t("rules.places")}
          sub={places.length ? places.map((p) => `${p.emoji} ${p.name}`).join(", ") : t("rules.placesNone")}
          trailing={<Chevron />}
        />
      </SettingsGroup>
    </div>
  )
}
