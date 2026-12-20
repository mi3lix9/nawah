// The automation builder (specs/bot-platform §3): When → Bot → Where → Limits, then Test with a sample or Save.
// One sheet for every trigger kind; Back returns to the Bot's Automations tab.
import { momentWords, nextAutomationAt, upsertAutomation } from "@nawah/client"
import {
  type AutomationDraft,
  type AutomationTarget,
  type AutomationTrigger,
  type GroupEventKind,
  MAX_PROMPT_LENGTH,
} from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet as SheetT } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Input, Select, Switch, Textarea, useToast } from "../../ui/index.ts"
import { CommandBox } from "../group/sheets.tsx"
import { Block, DateTimeField, DayChips, localDate, SwitchLine, TimeSelect } from "../statusRules/fields.tsx"
import { Segmented } from "../bot/access.tsx"
import { draftOf } from "./AutomationsTab.tsx"
import { deviceZone, loadConnections, saveAutomation } from "./data.ts"
import { botRooms, ChoiceChips, useMyGroups } from "./parts.tsx"

type Kind = AutomationTrigger["_tag"]
const KINDS: ReadonlyArray<readonly [Kind, string]> = [
  ["weekly", "⏰"],
  ["once", "🔁"],
  ["interval", "⏱️"],
  ["check-in", "◎"],
  ["event", "⚡"],
  ["webhook", "🔗"],
  ["connection", "⇄"],
]
const EVENTS: ReadonlyArray<GroupEventKind> = ["member-joined", "new-message", "thread-closed", "tag-added", "no-reply"]
const EVERY = [15, 30, 60, 120, 240, 480, 1440]
const WORK_WEEK = [0, 1, 2, 3, 4]
const HOUR = 3_600_000

const pad = (n: number) => String(n).padStart(2, "0")
const localStamp = (at: number) => {
  const d = new Date(at)
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const parseStamp = (s: string) =>
  new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)).getTime()

const minutesLabel = (m: number) =>
  m % 1440 === 0
    ? t("ag.daysN", { count: m / 1440 })
    : m % 60 === 0
      ? t("ag.hoursN", { count: m / 60 })
      : t("ag.mins", { count: m })

const blank = (): AutomationDraft => ({
  name: "",
  enabled: true,
  when: { _tag: "weekly", days: WORK_WEEK, time: "09:00" },
  prompt: "",
  target: { _tag: "bot-chat" },
  activeHours: null,
  timeZone: deviceZone(),
  thread: "continue",
  skipIfNothingNew: false,
})

/** The trigger a kind starts from, keeping what fits from the current one. */
const triggerOf = (kind: Kind, groupId: string | null, connectionId: string | null): AutomationTrigger => {
  switch (kind) {
    case "weekly":
      return { _tag: "weekly", days: WORK_WEEK, time: "09:00" }
    case "once":
      return { _tag: "once", at: (Math.ceil(Date.now() / HOUR) * HOUR + HOUR) as never }
    case "interval":
      return { _tag: "interval", minutes: 60 }
    case "check-in":
      return { _tag: "check-in", minutes: 30 }
    case "event":
      return { _tag: "event", event: "member-joined", groupId: (groupId ?? "") as never, roomId: null }
    case "webhook":
      return { _tag: "webhook" }
    case "connection":
      return { _tag: "connection", connectionId: (connectionId ?? "") as never }
  }
}

export const EditAutomationSheet = ({ s }: { s: Extract<SheetT, { _tag: "EditAutomation" }> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useMyGroups()
  const saved = s.automationId
    ? [...(store.automations[s.botId] ?? []), ...Object.values(store.groupAutomations).flat()].find(
        (a) => a.id === s.automationId,
      )
    : undefined
  const [d, setD] = useState<AutomationDraft>(() => (saved ? draftOf(saved) : blank()))
  const [sample, setSample] = useState("")
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<AutomationDraft>) => setD((x) => ({ ...x, ...patch }))
  const rooms = botRooms(store, s.botId)
  const groups = [...new Map(rooms.map((r) => [r.groupId, r.groupName])).entries()]
  const connections = groups.flatMap(([g]) => store.connections[g] ?? [])
  const back = () =>
    openSheet(
      s.groupId
        ? { _tag: "GroupSettings", groupId: s.groupId, tab: "automations" }
        : { _tag: "BotSettings", botId: s.botId, tab: "automations" },
    )
  const w = d.when
  const eventish = w._tag === "event" || w._tag === "connection"
  const valid =
    d.name.trim() !== "" &&
    d.prompt.trim() !== "" &&
    (w._tag !== "weekly" || w.days.length > 0) &&
    (w._tag !== "event" || w.groupId !== "") &&
    (w._tag !== "connection" || w.connectionId !== "") &&
    (d.target._tag !== "in-place" || eventish)

  const save = async (): Promise<string | null> => {
    if (!valid || busy) return null
    setBusy(true)
    try {
      const a = await saveAutomation(session, s.botId, s.automationId, {
        ...d,
        name: d.name.trim(),
        prompt: d.prompt.trim(),
      })
      return a.id
    } catch (e) {
      toast((e as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  const pickKind = (kind: Kind) => {
    const groupId = groups[0]?.[0] ?? null
    if (kind === "connection") for (const [g] of groups) void loadConnections(session, g)
    const when = triggerOf(kind, groupId, connections[0]?.id ?? null)
    const target: AutomationTarget =
      d.target._tag === "in-place" && kind !== "event" && kind !== "connection"
        ? { _tag: "bot-chat" }
        : kind === "connection"
          ? { _tag: "in-place" }
          : d.target
    set({
      when,
      target,
      ...(kind === "check-in" ? { thread: "fresh" as const, skipIfNothingNew: true } : {}),
    })
  }

  const next = d.enabled ? nextAutomationAt(w, Date.now(), d.timeZone) : null

  return (
    <form
      aria-label={t("ag.builder")}
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        void save().then((id) => id && back())
      }}
    >
      <div className="flex flex-col gap-5 p-5">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("ag.name")}
          <Input
            dir="auto"
            maxLength={60}
            value={d.name}
            placeholder={t("ag.namePlaceholder")}
            onChange={(e) => set({ name: e.currentTarget.value })}
          />
        </label>

        <Block title={t("ag.when")}>
          <ChoiceChips
            label={t("ag.when")}
            value={w._tag}
            options={KINDS.map(([k, icon]) => ({ value: k, icon, label: t(`ag.kind.${k}`) }))}
            pick={pickKind}
          />
          {w._tag === "weekly" ? (
            <>
              <DayChips
                label={t("ag.days")}
                days={w.days}
                order={WORK_WEEK}
                onChange={(days) => set({ when: { ...w, days } })}
              />
              <TimeSelect label={t("ag.time")} value={w.time} onPick={(time) => set({ when: { ...w, time } })} />
            </>
          ) : w._tag === "once" ? (
            <DateTimeField
              label={t("ag.at")}
              value={localStamp(w.at)}
              onChange={(v) => set({ when: { _tag: "once", at: parseStamp(v) as never } })}
            />
          ) : w._tag === "interval" || w._tag === "check-in" ? (
            <>
              <Select
                label={t("ag.every")}
                value={String(w.minutes)}
                options={EVERY.map((m) => ({ value: String(m), label: minutesLabel(m) }))}
                onPick={(v) => set({ when: { ...w, minutes: Number(v) } })}
              />
              {w._tag === "check-in" ? <p className="text-xs text-[var(--muted)]">{t("ag.checkInHint")}</p> : null}
            </>
          ) : w._tag === "event" ? (
            groups.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("ag.noGroups")}</p>
            ) : (
              <>
                <Select
                  label={t("ag.event")}
                  value={w.event}
                  options={EVENTS.map((e) => ({ value: e, label: t(`ag.event.${e}`) }))}
                  onPick={(v) => set({ when: { ...w, event: v as GroupEventKind } })}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label={t("ag.group")}
                    value={w.groupId || groups[0]![0]}
                    options={groups.map(([id, name]) => ({ value: id, label: name }))}
                    onPick={(v) => set({ when: { ...w, groupId: v as never, roomId: null } })}
                  />
                  <Select
                    label={t("ag.room")}
                    value={w.roomId ?? "any"}
                    options={[
                      { value: "any", label: t("ag.anyRoom") },
                      ...rooms
                        .filter((r) => r.groupId === w.groupId)
                        .map((r) => ({ value: r.roomId, label: `#${r.name}` })),
                    ]}
                    onPick={(v) => set({ when: { ...w, roomId: (v === "any" ? null : v) as never } })}
                  />
                </div>
                {w.event === "tag-added" ? (
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    {t("ag.tag")}
                    <Input
                      dir="auto"
                      maxLength={40}
                      value={w.tag ?? ""}
                      onChange={(e) => {
                        const tag = e.currentTarget.value.replace(/^#/, "")
                        const { tag: _old, ...rest } = w
                        set({ when: tag ? { ...rest, tag } : rest })
                      }}
                    />
                  </label>
                ) : null}
                {w.event === "no-reply" ? (
                  <Select
                    label={t("ag.idle")}
                    value={String(w.idleMinutes ?? 60)}
                    options={[30, 60, 120, 240, 1440].map((m) => ({ value: String(m), label: minutesLabel(m) }))}
                    onPick={(v) => set({ when: { ...w, idleMinutes: Number(v) } })}
                  />
                ) : null}
              </>
            )
          ) : w._tag === "webhook" ? (
            <WebhookUrl automationId={s.automationId} url={saved?.webhookUrl ?? null} />
          ) : (
            <Select
              label={t("ag.connection")}
              value={w.connectionId || "none"}
              options={
                connections.length === 0
                  ? [{ value: "none", label: t("ag.noConnections") }]
                  : connections.map((c) => ({ value: c.id, label: `${c.name} → #${roomName(rooms, c.roomId)}` }))
              }
              onPick={(v) => v !== "none" && set({ when: { _tag: "connection", connectionId: v as never } })}
            />
          )}
          {next !== null ? (
            <p className="text-xs text-[var(--muted)]">{t("ag.nextRun", { when: momentWords(next) })}</p>
          ) : null}
        </Block>

        <Block title={t("ag.botDoes")}>
          <Textarea
            dir="auto"
            rows={4}
            maxLength={MAX_PROMPT_LENGTH}
            value={d.prompt}
            aria-label={t("ag.botDoes")}
            placeholder={t("ag.promptPlaceholder")}
            onChange={(e) => set({ prompt: e.currentTarget.value })}
          />
        </Block>

        <Block title={t("ag.where")}>
          <ChoiceChips
            label={t("ag.where")}
            value={d.target._tag}
            options={(["bot-chat", "conversation", ...(eventish ? (["in-place"] as const) : []), "quiet"] as const).map(
              (k) => ({
                value: k,
                label: t(`ag.target.${k}`),
              }),
            )}
            pick={(k) =>
              set({
                target:
                  k === "conversation"
                    ? { _tag: "conversation", conversationId: (rooms[0]?.conversationId ?? "") as never }
                    : ({ _tag: k } as AutomationTarget),
              })
            }
          />
          {d.target._tag === "conversation" ? (
            rooms.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("ag.noRooms")}</p>
            ) : (
              <Select
                label={t("ag.room")}
                value={d.target.conversationId}
                options={rooms.map((r) => ({ value: r.conversationId, label: `${r.groupName} › #${r.name}` }))}
                onPick={(v) => set({ target: { _tag: "conversation", conversationId: v as never } })}
              />
            )
          ) : null}
          {d.target._tag === "conversation" ? <p className="text-xs text-[var(--muted)]">{t("ag.roomGate")}</p> : null}
        </Block>

        <Block title={t("ag.limits")}>
          <SwitchLine
            label={t("ag.activeHours")}
            sub={t("ag.activeHoursHint")}
            control={
              <Switch
                label={t("ag.activeHours")}
                checked={d.activeHours !== null}
                onCheckedChange={(on) =>
                  set({ activeHours: on ? { days: WORK_WEEK, start: "09:00", end: "18:00" } : null })
                }
              />
            }
          />
          {d.activeHours ? (
            <>
              <DayChips
                label={t("ag.days")}
                days={d.activeHours.days}
                order={WORK_WEEK}
                onChange={(days) => days.length > 0 && set({ activeHours: { ...d.activeHours!, days } })}
              />
              <div className="grid grid-cols-2 gap-3">
                <TimeSelect
                  label={t("ag.from")}
                  value={d.activeHours.start}
                  onPick={(start) => set({ activeHours: { ...d.activeHours!, start } })}
                />
                <TimeSelect
                  label={t("ag.to")}
                  value={d.activeHours.end}
                  onPick={(end) => set({ activeHours: { ...d.activeHours!, end } })}
                />
              </div>
            </>
          ) : null}
          <Segmented
            label={t("ag.eachRun")}
            value={d.thread}
            options={[
              { value: "continue", label: t("ag.thread.continue") },
              { value: "fresh", label: t("ag.thread.fresh") },
            ]}
            pick={(v) => set({ thread: v as AutomationDraft["thread"] })}
          />
          <SwitchLine
            label={t("ag.skip")}
            sub={t("ag.skipHint")}
            control={
              <Switch
                label={t("ag.skip")}
                checked={d.skipIfNothingNew}
                onCheckedChange={(skipIfNothingNew) => set({ skipIfNothingNew })}
              />
            }
          />
        </Block>

        <Block title={t("ag.test")}>
          <Textarea
            dir="auto"
            rows={2}
            maxLength={4000}
            value={sample}
            aria-label={t("ag.sample")}
            placeholder={t("ag.samplePlaceholder")}
            onChange={(e) => setSample(e.currentTarget.value)}
          />
          <Button
            variant="secondary"
            className="self-start"
            disabled={!valid || busy}
            onClick={() =>
              void save().then(
                (id) =>
                  id &&
                  session
                    .call("automations.runNow", {
                      id: id as never,
                      ...(sample.trim() ? { sample: sample.trim() } : {}),
                    })
                    .then(
                      () => {
                        toast(t("ag.testStarted"))
                        if (!s.automationId) openSheet({ _tag: "EditAutomation", botId: s.botId, automationId: id })
                      },
                      (e: Error) => toast(e.message),
                    ),
              )
            }
          >
            <Icon name="send" size={14} />
            {t("ag.testRun")}
          </Button>
        </Block>

        {s.automationId ? (
          <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-4">
            <SwitchLine
              label={t("ag.on")}
              control={
                <Switch label={t("ag.on")} checked={d.enabled} onCheckedChange={(enabled) => set({ enabled })} />
              }
            />
            <Button
              variant="danger"
              onClick={() =>
                session
                  .call("automations.delete", { id: s.automationId as never })
                  .then(back, (e: Error) => toast(e.message))
              }
            >
              <Icon name="trash" size={15} />
              {t("ag.delete")}
            </Button>
          </div>
        ) : null}
      </div>
      <footer className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]">
        <Button variant="secondary" onClick={back}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={!valid || busy}>
          {t("common.save")}
        </Button>
      </footer>
    </form>
  )
}

const roomName = (rooms: ReturnType<typeof botRooms>, roomId: string) =>
  rooms.find((r) => r.roomId === roomId)?.name ?? "?"

/** A webhook's secret URL with Copy and Rotate; a new automation gets one when saved. */
const WebhookUrl = ({ automationId, url }: { automationId: string | null; url: string | null }) => {
  const session = useSession()
  const toast = useToast()
  if (!automationId || !url) return <p className="text-xs text-[var(--muted)]">{t("ag.webhookAfterSave")}</p>
  return (
    <div className="flex flex-col gap-2">
      <CommandBox text={url} label={t("ag.kind.webhook")} />
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="h-8 px-2.5 text-xs"
          onClick={() =>
            session.call("automations.rotateWebhook", { id: automationId as never }).then(
              (a) => session.update((st) => upsertAutomation(st, a)),
              (e: Error) => toast(e.message),
            )
          }
        >
          {t("ag.rotate")}
        </Button>
      </div>
      <p className="text-xs text-[var(--muted)]">{t("ag.webhookHint")}</p>
    </div>
  )
}
