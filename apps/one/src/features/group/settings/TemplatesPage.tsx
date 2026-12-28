// Group settings › Templates (specs/bot-platform §7): ready-made tasks by area. Adding one asks which of my Bots does
// it and in which Room, says what it adds, then makes the normal calls (runPlan).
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
import { openGroupSettings } from "../../../app/nav.ts"
import { openNewBot } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Empty, Icon, Row, RowGroup, Section, Select, Sheet, useToast } from "../../../ui/index.ts"
import { deviceZone, loadConnections, loadGroupAutomations } from "../../agents/data.ts"
import { reloadGroup } from "../data.ts"
import { CONNECTION_ICON } from "./ConnectionsPage.tsx"
import { Lead, Page } from "./Page.tsx"

const Emoji = ({ children }: { children: string }) => (
  <span aria-hidden="true" className="flex w-6 shrink-0 justify-center text-heading leading-none">
    {children}
  </span>
)

export const TemplatesPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const [open, setOpen] = useState<string | null>(null)
  const [last, setLast] = useState<string | null>(null)
  if (open !== null && open !== last) setLast(open)
  // A template that makes a Connection has no use on a server without them.
  const areas = TEMPLATE_AREAS.map((area) => ({
    area,
    templates: templatesIn(area).filter((x) => connectionsOn(store) || x.connections.length === 0),
  })).filter((x) => x.templates.length > 0)
  return (
    <Page title={t("gs.templates")}>
      <Lead>{t("gs.templatesLead")}</Lead>
      {areas.map(({ area, templates }) => (
        <Section key={area} title={templateAreaName(area)}>
          <RowGroup>
            {templates.map((x) => (
              <Row
                key={x.id}
                lead={<Emoji>{x.emoji}</Emoji>}
                label={templateName(x)}
                sub={templateSub(x)}
                onClick={() => setOpen(x.id)}
              />
            ))}
          </RowGroup>
        </Section>
      ))}
      {last ? (
        <UseTemplate key={last} view={view} templateId={last} open={open !== null} onClose={() => setOpen(null)} />
      ) : null}
    </Page>
  )
}

/** Which Bot, which Room, what it adds; then it is added. */
export const UseTemplate = ({
  view,
  templateId,
  open,
  onClose,
}: {
  view: GroupView
  templateId: string
  open: boolean
  onClose: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const tpl = findTemplate(templateId)
  const mine = store.bots.map((b) => b.bot).filter((b) => mayJoin(b, groupId))
  const rooms = view.rooms.map((r) => r.room)
  const [bots, setBots] = useState<Partial<Record<TemplateRole, string>>>(() =>
    Object.fromEntries(
      (tpl?.roles ?? []).map((r, i) => [r, mine[i % Math.max(1, mine.length)]?.id ?? ""]).filter(([, b]) => b),
    ),
  )
  const [roomId, setRoomId] = useState<string>(rooms[0]?.id ?? "")
  const [busy, setBusy] = useState(false)
  if (!tpl) return null
  const room = rooms.find((r) => r.id === roomId) ?? null
  const choices = {
    groupId,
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
  const add = () => {
    setBusy(true)
    runPlan(plan, (tag, payload) => session.call(tag, payload as never)).then(
      () => {
        void loadConnections(session, groupId).catch(() => {})
        void loadGroupAutomations(session, groupId).catch(() => {})
        void reloadGroup(session, groupId)
        toast(t("ag.templateAdded", { name: templateName(tpl) }))
        onClose()
        openGroupSettings(groupId, "tasks")
      },
      (e: Error) => {
        setBusy(false)
        toast(e.message)
      },
    )
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={templateName(tpl)}
      title={templateName(tpl)}
      className="md:max-w-115"
      foot={
        mine.length === 0 ? null : (
          <Button variant="main" wide disabled={!ready} busy={busy} onClick={add}>
            {t("gs.addTask")}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 px-4 pb-3">
        <p className="m-0 text-sub text-ink-2">{templateSub(tpl)}</p>
        {mine.length === 0 ? (
          <Empty
            icon="bot"
            title={t("ag.needBot")}
            {...(store.myServer.canCreateBots
              ? {
                  action: (
                    <Button
                      variant="main"
                      onClick={() => {
                        onClose()
                        openNewBot(groupId)
                      }}
                    >
                      {t("gs.newBot")}
                    </Button>
                  ),
                }
              : {})}
          />
        ) : (
          <>
            {tpl.roles.map((role) => (
              <Select
                key={role}
                label={tpl.roles.length === 1 ? t("gs.whichBot") : templateRoleName(role)}
                value={bots[role] ?? ""}
                options={mine.map((b) => ({ value: b.id as string, label: `${b.displayName} @${b.handle}` }))}
                onPick={(v) => setBots((x) => ({ ...x, [role]: v }))}
                field
              />
            ))}
            {tpl.needsRoom ? (
              <Select
                label={t("gs.whichRoom")}
                value={roomId}
                options={rooms.map((r) => ({ value: r.id as string, label: iso(`#${r.name}`) }))}
                onPick={setRoomId}
                field
              />
            ) : null}
          </>
        )}
        {ready && mine.length > 0 ? (
          <Section title={t("ag.willAdd")} hint={t("ag.editableAfter")}>
            <ul className="m-0 flex list-none flex-col gap-2 p-0 px-1 text-sub text-ink">
              {planLines(plan).map((l, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Icon
                    name={l.kind === "bot" ? "bot" : l.kind === "connection" ? CONNECTION_ICON[l.connection] : "clock"}
                    size={18}
                    className="mt-0.5 text-ink-2"
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {l.kind === "bot"
                      ? `${iso(botOf(l.botId).displayName)}: ${t("ag.roleSet")}`
                      : l.kind === "connection"
                        ? t("gs.landsIn", { kind: l.name, room: iso(`#${room?.name ?? ""}`) })
                        : `${iso(l.name)} · ${triggerWords(l.when)} · ${iso(botOf(l.botId).displayName)}`}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </Sheet>
  )
}
