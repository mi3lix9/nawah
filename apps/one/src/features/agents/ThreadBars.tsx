// Lines under a Thread's header (specs/bot-platform §4, §6): who handles it (a Bot or a person) with Take over, and
// the team run capsule ("step 5 of 12 · Stop all") that opens the run's side sheet with its step tree.
import { applyLive, directory, liveTeamRun, sameId, type Store, teamRunBots, upsertTeamRun, whoOf } from "@nawah/client"
import type { Message, TeamRun } from "@nawah/contracts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, useToast } from "../../ui/index.ts"
import { botById } from "../bot/access.tsx"
import { BotAvatar } from "../shell/avatars.tsx"
import { loadTeamRun } from "./data.ts"
import { useEffect } from "react"

const useTeamRun = (root: Message) => {
  const session = useSession()
  useEffect(() => {
    void loadTeamRun(session, root.conversationId, root.id)
  }, [session, root.conversationId, root.id])
}

const Faces = ({ store, run }: { store: Store; run: TeamRun }) => (
  <span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse">
    {teamRunBots(run)
      .slice(0, 4)
      .map((id) => {
        const bot = botById(store, id)
        return bot ? (
          <span key={id} className="rounded-full ring-2 ring-[var(--bg)]">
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
  return (
    <div data-team-run="" className="pin-capsule pin-capsule-line flex min-w-0 items-center gap-2 ps-3 pe-1.5">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch py-1.5 text-start"
        onClick={() => setUi({ teamRunPanel: root.id, pinsPanel: null })}
      >
        <Faces store={store} run={run} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] leading-4 font-semibold text-[var(--accent)]">
            {t("ag.teamRun")}
          </span>
          <span className="block truncate text-[13px] leading-5 text-[var(--ink-2)]">
            {limit ? t("ag.atLimit") : t("ag.stepOf", { n: run.steps.length, max: run.maxSteps })}
          </span>
        </span>
      </button>
      {limit ? (
        <Button
          variant="primary"
          className="h-7 shrink-0 px-2.5 text-xs"
          onClick={() =>
            session.call("teamRuns.continue", { runId: run.id }).then(
              (next) => session.update((s) => upsertTeamRun(s, next)),
              (e: Error) => toast(e.message),
            )
          }
        >
          {t("ag.continue")}
        </Button>
      ) : null}
      <Button
        variant="secondary"
        className="h-7 shrink-0 px-2.5 text-xs"
        onClick={() => void stop(session, run, toast)}
      >
        <span className="h-2 w-2 rounded-[2px] bg-[var(--danger)]" />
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
    <section aria-label={t("ag.teamRun")} className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b border-[var(--rule)] px-4 py-3">
        <IconButton label={t("common.back")} icon="back" className="rtl:-scale-x-100" onClick={close} />
        <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{t("ag.teamRun")}</h2>
      </header>
      {!run ? (
        <p className="p-5 text-sm text-[var(--muted)]">{t("common.loading")}</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="flex flex-col gap-1 text-sm">
            <p>
              {t("ag.startedBy", {
                name: starter,
                time: new Date(run.startedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
              })}
            </p>
            <p className="text-xs text-[var(--muted)]">{t("ag.runsAt", { name: starter })}</p>
            <p className="text-xs text-[var(--muted)]">
              {`${t("ag.stepOf", { n: run.steps.length, max: run.maxSteps })} · ${t("ag.botsN", { count: teamRunBots(run).length })} · ${t(`ag.run.${run.state}`)}`}
            </p>
          </div>
          <ol aria-label={t("ag.steps")} className="flex flex-col gap-1">
            <li className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm">
              <Icon name="user" size={16} />
              <span className="font-semibold">{starter}</span>
            </li>
            {run.steps.map((step, i) => {
              const bot = botById(store, step.botId)
              const asker = step.askedBy ? (botById(store, step.askedBy)?.displayName ?? "?") : starter
              const message = step.messageId
                ? (store.threads[rootId] ?? []).find((m) => m.id === step.messageId)
                : undefined
              const state = stepState(step.state)
              return (
                <li
                  key={step.turnId}
                  className="flex items-start gap-2 rounded-lg px-2 py-1.5"
                  style={{ paddingInlineStart: `${8 + Math.min(i + 1, 5) * 14}px` }}
                >
                  {bot ? <BotAvatar bot={bot} size={24} /> : null}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2 text-sm">
                      <span className="truncate font-semibold">{bot?.displayName ?? "?"}</span>
                      <span
                        className={cn(
                          "ms-auto shrink-0 text-[11px] font-medium",
                          state === "running"
                            ? "text-[var(--accent)]"
                            : state === "stopped"
                              ? "text-[var(--danger)]"
                              : "text-[var(--muted)]",
                        )}
                      >
                        {t(`ag.step.${state}`)}
                      </span>
                    </span>
                    <span className="truncate text-xs text-[var(--muted)]">
                      {t("ag.askedByShort", { name: asker })}
                      {message ? ` · ${message.body.split("\n")[0]!.replace(/[`*_]/g, "")}` : ""}
                    </span>
                  </span>
                </li>
              )
            })}
          </ol>
          <div className="rounded-xl border border-[var(--rule)] p-3 text-xs text-[var(--muted)]">
            <p className="mb-0.5 text-sm font-medium text-[var(--ink)]">{t("ag.waitingOnYou")}</p>
            {t("ag.waitingHint", { name: starter })}
          </div>
          {run.state === "running" || run.state === "limit" ? (
            <Button variant="danger" className="self-start" onClick={() => void stop(session, run, toast)}>
              {t("ag.stopAll")}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  )
}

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
  return (
    <div data-owner="" className="flex items-center gap-2 border-b border-[var(--rule)] px-4 py-1.5 text-[13px]">
      <span className="text-[var(--muted)]">{t("ag.owner")}</span>
      <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--surface-2)] px-2 py-0.5 font-medium">
        {owner?.bot ? <Icon name="bot" size={13} /> : <Icon name="user" size={13} />}
        <span className="truncate">{owner ? (mine ? t("ag.you") : owner.name) : t("ag.nobody")}</span>
      </span>
      <span className="flex-1" />
      {mine ? (
        <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => void set(null)}>
          {t("ag.handBack")}
        </Button>
      ) : (
        <Button variant="secondary" className="h-7 px-2.5 text-xs" onClick={() => me && void set(me)}>
          <Icon name="hand" size={13} />
          {t("ag.takeOver")}
        </Button>
      )}
    </div>
  )
}

/** True while this Thread's run side sheet is open. */
export const useTeamRunOpen = (rootId: string) => useUi((u) => u.teamRunPanel === rootId)
