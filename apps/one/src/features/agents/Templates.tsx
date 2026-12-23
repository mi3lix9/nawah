// Group settings → Templates (specs/bot-platform §7): a gallery by area. Applying one asks which of my Bots plays
// each role and which room it uses, lists what it will add, then makes the normal RPC calls (runPlan).
import {
  connectionsOn,
  defaultAutomationTarget,
  findTemplate,
  type GroupView,
  mayJoin,
  missingChoices,
  planLines,
  planTemplate,
  runPlan,
  TEMPLATE_AREAS,
  type TemplateRole,
  templateAreaName,
  templateName,
  templateRoleName,
  templatesIn,
  templateSub,
  triggerWords,
} from "@nawah/client"
import { useState } from "react"
import { openSheet, type Sheet as SheetT } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Select, useToast } from "../../ui/index.ts"
import { reloadGroup } from "../group/data.ts"
import { connectionEmoji } from "./ConnectionsTab.tsx"
import { deviceZone, loadConnections, loadGroupAutomations } from "./data.ts"
import { SectionTitle } from "./parts.tsx"

export const TemplatesTab = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  // A template that makes a Connection has no use on a server without them.
  const areas = TEMPLATE_AREAS.map((area) => ({
    area,
    templates: templatesIn(area).filter((tpl) => connectionsOn(store) || tpl.connections.length === 0),
  })).filter((x) => x.templates.length > 0)
  return (
    <div className="flex flex-col gap-5">
      <p className="px-1 text-xs text-[var(--muted)]">{t("ag.templatesHint")}</p>
      {areas.map(({ area, templates }) => (
        <section key={area} className="flex flex-col gap-2">
          <h3 className="px-1 text-[13px] font-semibold tracking-wide text-[var(--muted)] uppercase">
            {templateAreaName(area)}
          </h3>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {templates.map((tpl) => (
              <li key={tpl.id}>
                <button
                  type="button"
                  className="flex w-full items-start gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3 text-start shadow-xs transition hover:border-[var(--accent)]"
                  onClick={() => openSheet({ _tag: "ApplyTemplate", groupId: view.group.id, templateId: tpl.id })}
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-lg"
                  >
                    {tpl.emoji}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold">{templateName(tpl)}</span>
                    <span className="text-xs text-[var(--muted)]">{templateSub(tpl)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export const ApplyTemplateSheet = ({ s }: { s: Extract<SheetT, { _tag: "ApplyTemplate" }> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const tpl = findTemplate(s.templateId)
  const view = store.groups[s.groupId]
  const mine = store.bots.map((b) => b.bot).filter((b) => mayJoin(b, s.groupId))
  const rooms = view?.rooms.map((r) => r.room) ?? []
  const [bots, setBots] = useState<Partial<Record<TemplateRole, string>>>(() =>
    Object.fromEntries(
      (tpl?.roles ?? []).map((r, i) => [r, mine[i % Math.max(1, mine.length)]?.id ?? ""]).filter(([, b]) => b),
    ),
  )
  const [roomId, setRoomId] = useState<string>(rooms[0]?.id ?? "")
  const [busy, setBusy] = useState(false)
  if (!tpl || !view) return null
  const room = rooms.find((r) => r.id === roomId) ?? null
  const choices = {
    groupId: s.groupId,
    roomId: tpl.needsRoom ? (room?.id ?? null) : null,
    conversationId: tpl.needsRoom ? (room?.conversationId ?? null) : null,
    bots,
    timeZone: deviceZone(),
  }
  const missing = missingChoices(tpl, choices)
  const ready = missing.roles.length === 0 && !missing.room
  const botOf = (id: string) => mine.find((b) => b.id === id)!
  const plan = ready
    ? planTemplate(
        tpl,
        choices,
        (id) => botOf(id).gates,
        (id) => botOf(id).gatesFollowMode,
        (id) => defaultAutomationTarget(store, botOf(id)) ?? { _tag: "quiet" },
      )
    : []
  const name = (id: string) => mine.find((b) => b.id === id)?.displayName ?? id
  const back = () => openSheet({ _tag: "GroupSettings", groupId: s.groupId, tab: "templates" })
  const apply = () => {
    setBusy(true)
    runPlan(plan, (tag, payload) => session.call(tag, payload as never)).then(
      () => {
        void loadConnections(session, s.groupId)
        void loadGroupAutomations(session, s.groupId)
        void reloadGroup(session, s.groupId)
        toast(t("ag.templateAdded", { name: templateName(tpl) }))
        openSheet({ _tag: "GroupSettings", groupId: s.groupId, tab: "automations" })
      },
      (e: Error) => {
        setBusy(false)
        toast(e.message)
      },
    )
  }
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-5 p-5">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-2)] text-xl"
          >
            {tpl.emoji}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-base font-semibold">{templateName(tpl)}</span>
            <span className="text-xs text-[var(--muted)]">{templateSub(tpl)}</span>
          </span>
        </div>
        {mine.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">{t("ag.needBot")}</p>
        ) : (
          <section className="flex flex-col gap-3">
            <SectionTitle title={t("ag.whoPlays")} />
            {tpl.roles.map((role) => (
              <Select
                key={role}
                label={templateRoleName(role)}
                value={bots[role] ?? ""}
                options={mine.map((b) => ({ value: b.id, label: `${b.displayName} @${b.handle}` }))}
                onPick={(v) => setBots((x) => ({ ...x, [role]: v }))}
              />
            ))}
            {tpl.needsRoom ? (
              <Select
                label={t("ag.room")}
                value={roomId}
                options={rooms.map((r) => ({ value: r.id, label: `#${r.name}` }))}
                onPick={setRoomId}
              />
            ) : null}
          </section>
        )}
        {ready ? (
          <section aria-label={t("ag.willAdd")} className="flex flex-col gap-2">
            <SectionTitle title={t("ag.willAdd")} />
            <ul className="flex flex-wrap gap-1.5">
              {planLines(plan).map((l, i) => (
                <li
                  key={i}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--rule)] bg-[var(--surface-2)] px-2.5 py-1 text-xs"
                >
                  {l.kind === "bot" ? (
                    <span className="truncate">{`🤖 ${name(l.botId)}: ${t("ag.roleSet")}`}</span>
                  ) : l.kind === "connection" ? (
                    <span className="truncate">{`${connectionEmoji(l.connection)} ${l.name} → #${room?.name ?? ""}`}</span>
                  ) : (
                    <span className="truncate">{`⚡ ${triggerWords(l.when)} → ${name(l.botId)}: ${l.name}`}</span>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs text-[var(--muted)]">{t("ag.editableAfter")}</p>
          </section>
        ) : null}
      </div>
      <footer className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]">
        <Button variant="secondary" onClick={back}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" disabled={!ready || busy} onClick={apply}>
          {t("ag.addToGroup")}
        </Button>
      </footer>
    </div>
  )
}
