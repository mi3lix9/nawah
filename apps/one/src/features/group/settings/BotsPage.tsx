// Group settings › Bots (specs/bot-model/SPEC.md §2): each Bot here, the most it may do and whether it may summarize; what
// Bots do here by themselves; ready-made sets; and Connections. An admin holds a Bot back or removes it; only its owner
// allows it more.
import {
  can,
  connectionsOn,
  findTemplate,
  groupBotsOf,
  groupSettingOf,
  type GroupView,
  limitGroupBot,
  loadGroupBots,
  sameId,
  summariesOn,
  taskLine,
  templateName,
  templateSub,
} from "@nawah/client"
import { type GroupBot, RUNTIME_MODES, type RuntimeMode } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openGroupSettings } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { Button, cn, Empty, Icon, press, Row, RowGroup, Section, useToast } from "../../../ui/index.ts"
import { loadConnections, loadGroupAutomations, useLoad } from "../../agents/data.ts"
import { botById } from "../../bot/access.tsx"
import { modeWord } from "../../bot/settings/modes.tsx"
import { PickRow } from "../../bot/settings/parts.tsx"
import { BotAvatar } from "../../shell/avatars.tsx"
import { loadGroupSettings, setGroupSetting } from "../../summaries/data.ts"
import { AskMember, type Asked, botNeeds, mayRemoveBots, useCanAct } from "../MemberActions.tsx"
import { ConnectionRow } from "./ConnectionsPage.tsx"
import { Lead, Page, Waiting } from "./Page.tsx"
import { useMembersById } from "./PeoplePick.tsx"
import { useTaskNames } from "./TasksPage.tsx"
import { UseTemplate } from "./TemplatesPage.tsx"

const load = (session: Session, groupId: string) =>
  session.run((call) => loadGroupBots(call, groupId as GroupBot["groupId"])).then(session.update)

const NONE = "none"

/** What it runs in here, by who asks; people its owner trusts are named only when they get something of their own. */
const modeLines = ({ modes: { owner, trusted, user } }: GroupBot): ReadonlyArray<string> => [
  t("bs.forMembers", { mode: modeWord(user) }),
  ...(owner === user ? [] : [t(trusted === owner ? "gb.forOwnerTrusted" : "gb.forOwner", { mode: modeWord(owner) })]),
  ...(trusted === owner || trusted === user ? [] : [t("gb.forTrusted", { mode: modeWord(trusted) })]),
]

const LIMITS = RUNTIME_MODES.filter((m) => m !== "full-access").reverse()
/** The sets shown here; all of them are on the Templates page. */
const SETS = ["support", "welcome"]
/** Tasks shown here; all of them are on their own page. */
const TASKS = 4

const BotCard = ({
  bot,
  view,
  why,
  onRemove,
}: {
  bot: GroupBot
  view: GroupView
  /** Why I can't remove it; null while that isn't known, or when I can. */
  why: string | null
  onRemove: (() => void) | null
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id as string
  const fail = (e: Error) => toast(e.message)
  // A server may keep these to the Bot's owner: then there is no switch.
  const reads = summariesOn(store) ? groupSettingOf(store, bot.botId, groupId) : undefined
  return (
    <RowGroup label={bot.displayName}>
      <Row
        lead={<BotAvatar bot={{ ...bot, id: bot.botId }} size={40} />}
        label={<bdi className="font-semibold">{bot.displayName}</bdi>}
        sub={
          <>
            <span className="block">
              {sameId(bot.ownerId, store.me?.person.id) ? t("gb.mine") : t("gb.line", { owner: iso(bot.ownerName) })}
            </span>
            {bot.kind === "group" ? <span className="block">{t("gb.only")}</span> : null}
            {why ? <span className="block">{why}</span> : null}
          </>
        }
        {...(onRemove
          ? {
              end: (
                <Button className="text-danger" onClick={onRemove}>
                  {t("gs.remove")}
                  <span className="sr-only"> {bot.displayName}</span>
                </Button>
              ),
            }
          : {})}
      />
      <PickRow
        className="px-3"
        title={t("gs.mostHere")}
        label={t("gb.limitOf", { name: iso(bot.displayName) })}
        sub={modeLines(bot).join(" · ")}
        value={bot.limitMode ?? NONE}
        options={[
          { value: NONE, label: t("gs.usesNone"), sub: t("gs.noLimitSub") },
          ...LIMITS.map((m) => ({ value: m, label: modeWord(m), sub: t(`bs.mode.${m}Hint`) })),
        ]}
        pick={(v) =>
          void session
            .run((call) => limitGroupBot(call, bot, v === NONE ? null : (v as RuntimeMode)))
            .then(session.update, fail)
        }
      />
      {reads ? (
        <Row
          label={t("gs.maySummarize")}
          on={!reads.adminOff}
          onToggle={(on) => void setGroupSetting(session, bot.botId, groupId, { adminOff: !on }).catch(fail)}
        />
      ) : null}
    </RowGroup>
  )
}

/** What Bots do here by themselves; a task of my own Bot opens. */
const Tasks = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id as string
  const { error, retry } = useLoad(groupId, loadGroupAutomations)
  const names = useTaskNames(view)
  const list = store.groupAutomations[groupId]
  return (
    <Section title={t("gs.tasksHere")} hint={t("gs.tasksHint")}>
      {list === undefined ? (
        <Waiting failed={error !== null} title={t("gs.tasksFailed")} retry={retry} />
      ) : (
        <RowGroup>
          {list.slice(0, TASKS).map((a) => {
            const bot = botById(store, a.botId)
            return (
              <Row
                key={a.id}
                icon="clock"
                label={<bdi>{a.name}</bdi>}
                sub={[bot ? iso(bot.displayName) : null, taskLine(a, names), a.enabled ? null : t("gs.paused")]
                  .filter(Boolean)
                  .join(" · ")}
                {...(sameId(bot?.ownerId, store.me?.person.id)
                  ? {
                      onClick: () => openSheet({ _tag: "EditAutomation", botId: a.botId, automationId: a.id, groupId }),
                    }
                  : {})}
              />
            )
          })}
          {list.length === 0 ? <Row icon="clock" label={t("gs.noTasks")} /> : null}
          {list.length > TASKS ? (
            <Row icon="bullets" label={t("gs.allTasks")} onClick={() => openGroupSettings(groupId, "tasks")} />
          ) : null}
        </RowGroup>
      )}
    </Section>
  )
}

const Sets = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const [open, setOpen] = useState<string | null>(null)
  const [last, setLast] = useState<string | null>(null)
  if (open !== null && open !== last) setLast(open)
  const sets = SETS.flatMap((id) => findTemplate(id) ?? []).filter(
    (x) => connectionsOn(store) || x.connections.length === 0,
  )
  return (
    <Section title={t("gs.sets")} hint={t("gs.setsHint")}>
      <div className="grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
        {sets.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setOpen(x.id)}
            className={cn("flex min-h-24 flex-col gap-1 rounded-card bg-bubble p-3 text-start text-ink", press)}
          >
            <span aria-hidden="true" className="text-title leading-none">
              {x.emoji}
            </span>
            <span className="text-name leading-snug font-semibold">{templateName(x)}</span>
            <span className="text-meta leading-snug wrap-anywhere text-muted">{templateSub(x)}</span>
          </button>
        ))}
      </div>
      <RowGroup>
        <Row icon="file" label={t("gs.allSets")} onClick={() => openGroupSettings(view.group.id, "templates")} />
      </RowGroup>
      {last ? (
        <UseTemplate key={last} view={view} templateId={last} open={open !== null} onClose={() => setOpen(null)} />
      ) : null}
    </Section>
  )
}

const Connections = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const groupId = view.group.id as string
  const { error, retry } = useLoad(groupId, loadConnections)
  const list = store.connections[groupId]
  return (
    <Section title={t("gs.connections")}>
      {list === undefined ? (
        <Waiting failed={error !== null} title={t("gs.connectionsFailed")} retry={retry} />
      ) : (
        <RowGroup>
          {list.map((c) => (
            <ConnectionRow key={c.id} c={c} view={view} />
          ))}
          <Row
            icon="plus"
            tone="accent"
            label={t("gs.addConnection")}
            onClick={() => openGroupSettings(groupId, "connections")}
          />
        </RowGroup>
      )}
    </Section>
  )
}

export const BotsPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const groupId = view.group.id
  const { error, retry } = useLoad(groupId, load)
  const may = useCanAct(groupId)
  const [asked, setAsked] = useState<Asked | null>(null)
  const bots = groupBotsOf(store, groupId)
  // Their roles here say which I may remove.
  const { loading } = useMembersById(
    view,
    (bots ?? []).map((b) => b.botId),
  )
  const ids = summariesOn(store) ? (bots ?? []).map((b) => b.botId).join(" ") : ""
  useEffect(() => {
    for (const id of ids ? ids.split(" ") : []) loadGroupSettings(session, id).catch(() => {})
  }, [session, ids])
  // Tasks, sets and Connections are for whoever changes the Group.
  const admin = can(view.myPermissions, "ManageGroup")
  const why = loading ? null : mayRemoveBots(view) ? t("gs.higher") : botNeeds()
  return (
    <Page title={t("gs.bots")}>
      {bots === undefined ? (
        <Waiting failed={error !== null} title={t("gs.botsFailed")} retry={retry} />
      ) : (
        <>
          {bots.length === 0 ? (
            <Empty icon="bot" title={t("gs.noBots")} text={t("gs.noBotsText")} />
          ) : (
            <Lead>{t("gs.botsLead")}</Lead>
          )}
          {bots.map((bot) => {
            const mine = may.remove(bot.botId)
            return (
              <BotCard
                key={bot.botId}
                bot={bot}
                view={view}
                why={mine ? null : why}
                onRemove={mine ? () => setAsked({ what: "remove", id: bot.botId, name: bot.displayName }) : null}
              />
            )
          })}
          {can(view.myPermissions, "AddBots") ? (
            <Button wide onClick={() => openSheet({ _tag: "AddMembers", groupId, first: "bots" })}>
              <Icon name="plus" size={20} />
              {t("gs.addBot")}
            </Button>
          ) : null}
          {admin ? (
            <>
              <Tasks view={view} />
              <Sets view={view} />
              {connectionsOn(store) ? <Connections view={view} /> : null}
            </>
          ) : null}
        </>
      )}
      <AskMember
        groupId={groupId}
        asked={asked}
        onClose={() => setAsked(null)}
        onDone={() => void load(session, groupId).catch(() => {})}
      />
    </Page>
  )
}
