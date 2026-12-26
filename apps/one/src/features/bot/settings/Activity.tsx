// Bot settings › Activity: what the Bot does now, what comes next, and what it did: its own tasks and the turns people
// started, in one list by time.
import {
  ACTIVITY_PAGE,
  activityMinutes,
  activityState,
  approvalOfTurn,
  approvalWords,
  botActivityOf,
  directory,
  otherApprovals,
  reasonWords,
  runSummaryWords,
  t3ThreadUrl,
  taskMoment,
  teamRunBots,
  whoOf,
  withActivity,
} from "@nawah/client"
import type { Approval, AutomationRun, BotActivityItem } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { Button, cn, Icon, useToast } from "../../../ui/index.ts"
import { loadActivityArea, loadAutomations, useLoad } from "../../agents/data.ts"
import { OUTCOME_CLASS, outcomeWords } from "../../agents/parts.tsx"
import { openUrl } from "../../conversation/message/open.ts"
import { openApproval } from "../../thread/actions.ts"
import { PersonAvatar } from "../../shell/avatars.tsx"
import { botById } from "../access.tsx"
import { Heading, List, NoRows, Page, PageHead, type PageProps, rowClass, SmallButton, Words } from "./parts.tsx"
import { TASK_ICONS } from "./Tasks.tsx"

const STATE_CLASS = {
  done: "text-ok",
  failed: "text-danger",
  stopped: "text-muted",
  waiting: "text-warn",
  running: "text-accent-text",
} as const

const loadTurns = (session: Session, botId: string, before: number | null) =>
  session.call("bots.activity", { botId: botId as never, before, limit: ACTIVITY_PAGE }).then((page) => {
    session.update((s) => withActivity(s, botId, page, before !== null))
    return page.length
  })

export const Activity = ({ bot, titleRef }: PageProps) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [end, setEnd] = useState(false)
  const turns = (before: number | null) => loadTurns(session, bot.id, before).then((n) => setEnd(n < ACTIVITY_PAGE))
  const load = useLoad(bot.id, (s, id) => Promise.all([loadActivityArea(s, id), loadAutomations(s, id), turns(null)]))
  const area = store.agentActivity[bot.id]
  const people = botActivityOf(store, bot.id)
  const known = area !== undefined && store.botActivity[bot.id] !== undefined
  const tasks = new Map((store.automations[bot.id] ?? []).map((a) => [a.id as string, a]))
  const dir = directory(store)

  const icon = (id: string) => {
    const a = tasks.get(id)
    return <Icon name={a ? TASK_ICONS[a.when._tag] : "clock"} size={22} className="text-ink-2" />
  }
  const row = (key: string, lead: ReactNode, title: string, sub: ReactNode, end: ReactNode) => (
    <li key={key} className={rowClass}>
      {lead}
      <Words auto title={title} sub={sub} />
      {end}
    </li>
  )
  /** Waiting for me: said in place of how it goes, with the way to the card. */
  const waits = (approval: Approval) => (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <span className="text-meta font-medium text-warn">{t("bs.waitsForYou")}</span>
      <SmallButton
        onClick={() =>
          void openApproval(session, bot, approval).then(
            (found) => found || toast(t("bs.cardGone")),
            (e: Error) => toast(e.message),
          )
        }
      >
        {t("bs.toCard")}
      </SmallButton>
    </span>
  )
  const asks = (x: { readonly turnId: AutomationRun["turnId"] }) => approvalOfTurn(store, bot.id, x.turnId)
  const runRow = (r: AutomationRun) => {
    const approval = asks(r)
    return row(
      r.id,
      icon(r.automationId),
      tasks.get(r.automationId)?.name ?? reasonWords(r.reason),
      <>
        {taskMoment(r.startedAt)}
        {r.summary && !approval ? ` · ${iso(runSummaryWords(r.summary))}` : null}
      </>,
      approval ? (
        waits(approval)
      ) : (
        <span className={cn("shrink-0 text-meta font-medium", OUTCOME_CLASS[r.outcome])}>
          {outcomeWords(r.outcome)}
        </span>
      ),
    )
  }
  const turnRow = (a: BotActivityItem) => {
    const who = whoOf(dir, a.personId)
    const name = a.personName || who.name
    const state = activityState(a.state)
    const minutes = activityMinutes(a)
    const theirs = a.ranOn === "asker"
    const approval = asks(a)
    return row(
      a.turnId,
      <PersonAvatar
        person={{ id: a.personId, displayName: name, avatarColor: who.color, photoUpdatedAt: who.photoUpdatedAt }}
        size={34}
      />,
      t("bs.askedBy", { name: iso(name) }),
      <>
        {[
          t("bs.turnIn", { when: taskMoment(a.startedAt), where: iso(a.where) }),
          minutes !== null ? t("activity.minutes", { count: minutes }) : null,
          theirs ? t("activity.summaryOnly") : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </>,
      approval ? (
        waits(approval)
      ) : (
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn("text-meta font-medium", STATE_CLASS[state])}>
            {state === "running" ? t("activity.running") : t(`activity.state.${state}`)}
          </span>
          {a.t3ThreadId ? (
            <SmallButton onClick={() => a.t3ThreadId && void openUrl(t3ThreadUrl(a.t3ThreadId))}>
              <Icon name="link" size={13} />
              {t("activity.openT3")}
            </SmallButton>
          ) : null}
        </span>
      ),
    )
  }
  const going = (a: BotActivityItem) => activityState(a.state) === "running" || activityState(a.state) === "waiting"
  // A run that ended by asking whether to post still waits.
  const [held, ended] = [(area?.recent ?? []).filter(asks), (area?.recent ?? []).filter((r) => !asks(r))]
  // My own turn that waits: it is in neither list, also while its computer is away.
  const others = otherApprovals(
    store,
    bot.id,
    [...(area?.running ?? []), ...held, ...people.filter(going)].map((x) => x.turnId),
  ).map((a) =>
    row(
      a.id,
      <Icon name="hand" size={22} className="text-ink-2" />,
      approvalWords(a),
      taskMoment(a.createdAt),
      waits(a),
    ),
  )
  const now = [...others, ...[...(area?.running ?? []), ...held].map(runRow), ...people.filter(going).map(turnRow)]
  const past = [
    ...ended.map((r) => ({ at: r.startedAt, show: () => runRow(r) })),
    ...people.filter((a) => !going(a)).map((a) => ({ at: a.startedAt, show: () => turnRow(a) })),
  ].sort((a, b) => b.at - a.at)

  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.activity")} lead={t("bs.activityLead")} />
      {!known ? (
        <NoRows load={load} empty="" />
      ) : (
        <>
          <h4 className="mb-2 text-sub font-semibold">{t("bs.now")}</h4>
          {now.length > 0 ? (
            <List label={t("bs.now")}>{now}</List>
          ) : (
            <NoRows load={null} empty={t("ag.nothingRunning")} />
          )}
          <Heading>{t("ag.upcoming")}</Heading>
          {area.upcoming.length > 0 ? (
            <List label={t("ag.upcoming")}>
              {area.upcoming
                .slice(0, 5)
                .map((u) => row(u.automationId, icon(u.automationId), u.name, taskMoment(u.at), null))}
            </List>
          ) : (
            <NoRows load={null} empty={t("ag.nothingUpcoming")} />
          )}
          {area.teamRuns.length > 0 ? (
            <>
              <Heading>{t("bs.withBots")}</Heading>
              <List label={t("bs.withBots")}>
                {area.teamRuns.map((r) =>
                  row(
                    r.id,
                    <Icon name="bot" size={22} className="text-ink-2" />,
                    teamRunBots(r)
                      .map((id) => botById(store, id)?.displayName ?? "?")
                      .join(" → "),
                    t("ag.stepOf", { n: r.steps.length, max: r.maxSteps }),
                    <span className="shrink-0 text-meta text-ink-2">{t(`ag.run.${r.state}`)}</span>,
                  ),
                )}
              </List>
            </>
          ) : null}
          <Heading>{t("bs.past")}</Heading>
          {past.length > 0 ? (
            <List label={t("bs.past")}>{past.map((x) => x.show())}</List>
          ) : (
            <NoRows load={null} empty={t("bs.pastEmpty")} />
          )}
          {people.length > 0 && !end ? (
            <Button
              className="mt-3 self-center"
              onClick={() => {
                const last = people.at(-1)
                if (last) turns(last.startedAt).catch((e: Error) => toast(e.message))
              }}
            >
              {t("activity.more")}
            </Button>
          ) : null}
        </>
      )}
    </Page>
  )
}
