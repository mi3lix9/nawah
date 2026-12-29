// Lines under a Thread's header (specs/bot-platform §4, §6): who handles it (a Bot or a person) with Take over, and
// the team run capsule ("step 5 of 12 · Stop all") that opens the run's side sheet with its step tree.
import {
  applyLive,
  directory,
  liveTeamRun,
  sameId,
  type Store,
  teamRunBots,
  timeLabel,
  upsertTeamRun,
  whoOf,
} from "@nawah/client"
import type { Message, TeamRun } from "@nawah/contracts"
import { setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, SkeletonRows, useToast, KeepLive } from "../../ui/index.ts"
import { botById } from "../bot/access.tsx"
import { pressRow, ringInside } from "../../ui/press.ts"
import { Live } from "../bot/turn/Turn.tsx"
import { BotAvatar, WhoAvatar } from "../shell/avatars.tsx"
import { loadTeamRun } from "./data.ts"
import { useEffect } from "react"

const useTeamRun = (root: Message) => {
  const session = useSession()
  useEffect(() => {
    void loadTeamRun(session, root.conversationId, root.id)
  }, [session, root.conversationId, root.id])
}

const Faces = ({ store, run }: { store: Store; run: TeamRun }) => (
  <span className="flex shrink-0 -space-x-2 rtl:space-x-reverse">
    {teamRunBots(run)
      .slice(0, 4)
      .map((id) => {
        const bot = botById(store, id)
        return bot ? (
          <span key={id} className="rounded-pill ring-2 ring-bubble">
            <BotAvatar bot={bot} size={22} />
          </span>
        ) : null
      })}
  </span>
)

const stop = (session: ReturnType<typeof useSession>, run: TeamRun, toast: (s: string) => void) =>
  session.call("teamRuns.stop", { runId: run.id }).then(
    (next) => session.update((s) => upsertTeamRun(s, next)),
    (e: Error) => toast(e.message),
  )

/** The capsule: faces, "Team run · step n of m", Stop all (or Continue at a limit). Tapping opens the side sheet. */
export const TeamRunCapsule = ({ root }: { root: Message }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useTeamRun(root)
  const run = liveTeamRun(store, root.id)
  if (!run) return null
  const limit = run.state === "limit"
  const bots = teamRunBots(run).length
  return (
    <div data-team-run="" className="glass mx-2 flex items-center gap-1 rounded-card px-1 text-ink">
      <button
        type="button"
        className={cn(
          "flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-control px-2 text-start text-sub",
          pressRow,
          ringInside,
        )}
        onClick={() => setUi({ teamRunPanel: root.id })}
      >
        <Faces store={store} run={run} />
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="leading-tight font-semibold">{t(limit ? "team.paused" : "team.working", { count: bots })}</b>
          <span className="truncate text-meta text-muted">
            {limit ? t("team.pausedSub", { count: run.maxSteps }) : t("team.soFar", { count: run.steps.length })}
          </span>
        </span>
        <Icon name="chevronRight" size={18} className="text-muted rtl:-scale-x-100" />
      </button>
      {limit ? (
        <Button
          variant="main"
          className="shrink-0 px-4"
          onClick={() =>
            session.call("teamRuns.continue", { runId: run.id }).then(
              (next) => session.update((s) => upsertTeamRun(s, next)),
              (e: Error) => toast(e.message),
            )
          }
        >
          {t("team.goOn")}
        </Button>
      ) : null}
      <Button
        className="shrink-0 gap-1.5 bg-transparent px-3 text-danger"
        onClick={() => void stop(session, run, toast)}
      >
        <Icon name="stop" size={18} />
        {t("ag.stopAll")}
      </Button>
    </div>
  )
}

const stepState = (state: string) => (state === "running" ? "running" : state === "stopped" ? "stopped" : "done")

/** The run's side sheet: who started it and at whose level, then each step as a tree of who asked whom. */
export const TeamRunSheet = ({ rootId }: { rootId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const run = store.teamRuns[rootId]
  const close = () => setUi({ teamRunPanel: null })
  const dir = directory(store)
  const starter = run ? whoOf(dir, run.starterId).name : ""
  return (
    <section aria-label={t("team.title")} className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-bar shrink-0 items-center gap-1 px-2 pt-1">
        <IconButton label={t("common.back")} icon="back" onClick={close} />
        <h2 className="m-0 min-w-0 flex-1 truncate text-heading font-bold">{t("team.title")}</h2>
      </header>
      {!run ? (
        <SkeletonRows rows={3} />
      ) : (
        <div
          // A stopped run has no button in here to scroll it by.
          tabIndex={0}
          className={cn("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 pt-1", ringInside)}
        >
          <KeepLive />
          <p className="m-0 text-sub text-muted">
            {`${t("ag.startedBy", { name: iso(starter), time: timeLabel(run.startedAt) })} ${t("team.stops", { count: run.maxSteps })} ${t("ag.runsAt", { name: iso(starter) })}`}
          </p>
          {run.state === "limit" ? (
            <p className="m-0 text-sub font-semibold text-warn">{t("team.pausedSub", { count: run.maxSteps })}</p>
          ) : null}
          <ol aria-label={t("ag.steps")} className="m-0 flex list-none flex-col gap-1 p-0">
            {run.steps.map((step, i) => {
              const bot = botById(store, step.botId)
              const asker = step.askedBy ? (botById(store, step.askedBy)?.displayName ?? "?") : starter
              const message = step.messageId
                ? (store.threads[rootId] ?? []).find((m) => m.id === step.messageId)
                : undefined
              const state = stepState(step.state)
              const said = message?.body.split("\n")[0]!.replace(/[`*_]/g, "")
              return (
                <li key={step.turnId} className={cn("flex min-h-12 items-center gap-3 py-1.5", DEEP[Math.min(i, 3)])}>
                  {bot ? <BotAvatar bot={bot} size={32} /> : null}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sub wrap-anywhere">
                      {t("team.asked", { asker: iso(asker), bot: iso(bot?.displayName ?? "?") })}
                    </span>
                    {said ? (
                      <span dir="auto" className="block truncate text-meta text-muted">
                        {said}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 text-meta",
                      state === "stopped" ? "text-danger" : "text-muted",
                    )}
                  >
                    {state === "running" ? <Live /> : null}
                    {t(`ag.step.${state}`)}
                  </span>
                </li>
              )
            })}
          </ol>
          <p className="m-0 text-meta text-muted">{t("ag.waitingHint", { name: iso(starter) })}</p>
          {run.state === "running" || run.state === "limit" ? (
            <Button wide className="text-danger" onClick={() => void stop(session, run, toast)}>
              <Icon name="stop" size={18} />
              {t("ag.stopAll")}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  )
}

/** Each step a little further in: who asked whom. */
const DEEP = ["", "ps-6", "ps-12", "ps-16"]

/** Who handles a Thread: "Handled by Atlas" with Take over, or "You handle it" with Hand back. */
export const OwnerBar = ({ root }: { root: Message }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const me = store.me?.person.id
  if (root.threadOwner === null && root.via === null) return null
  const owner = root.threadOwner ? whoOf(directory(store), root.threadOwner) : null
  const mine = sameId(root.threadOwner, me)
  const set = (owner: string | null) =>
    session
      .call("threads.setOwner", { conversationId: root.conversationId, rootMessageId: root.id, owner: owner as never })
      .then(
        (m) =>
          session.update((s) => applyLive(s, { _tag: "MessageUpserted", message: m }, { openConversationId: null })),
        (e: Error) => toast(e.message),
      )
  const words = !owner
    ? t("team.nobody")
    : mine
      ? t("team.youAnswer")
      : t("team.answers", { name: iso(owner.name.split(" ")[0]!) })
  return (
    <div data-owner="" className="glass mx-2 flex min-h-12 items-center gap-2 rounded-card ps-4 pe-1 text-sub">
      {owner ? <WhoAvatar who={owner} size={24} /> : <Icon name="user" size={20} className="text-muted" />}
      <span className="min-w-0 flex-1 truncate">{words}</span>
      <Button
        className="shrink-0 bg-transparent px-3 text-accent-text"
        onClick={() => void set(mine ? null : (me ?? null))}
      >
        {t(mine ? "ag.handBack" : "ag.takeOver")}
      </Button>
    </div>
  )
}

/** True while this Thread's run side sheet is open. */
export const useTeamRunOpen = (rootId: string) => useUi((u) => u.teamRunPanel === rootId)
