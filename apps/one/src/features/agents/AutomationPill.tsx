// The system line an automation run leaves (specs/bot-platform §3): "⏰ Morning briefing · 9:00" where its reply
// threads under, and a faint "✓ Checked 11:00 · nothing new" for a quiet run. In a chat's main flow what the run posted
// is read right under its line, with its Thread; while it waits for its owner, that is said there too.
import {
  approvalDecider,
  approvalWords,
  AUTOMATION_QUIET_REF,
  AUTOMATION_RUN_REF,
  automationRunWords,
  botOwnerId,
  directory,
  QUESTION_BODY,
  runPost,
  runUnloaded,
  runWaits,
  sameId,
  timeLabel,
  whoOf,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { type ReactNode, useEffect } from "react"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { cn, Icon } from "../../ui/index.ts"
import { press } from "../../ui/press.ts"
import { useOpenThread } from "../conversation/message/glance.ts"
import { loadThread } from "../thread/load.ts"

export const isAutomationPill = (m: Message) =>
  m.kind === "system" && (m.ref === AUTOMATION_RUN_REF || m.ref === AUTOMATION_QUIET_REF)

/** One run's Thread at a time: a chat may hold many, and they are only read ahead. */
let loading: Promise<unknown> = Promise.resolve()
const loadRun = (session: Session, root: Message) => {
  loading = loading.then(() =>
    runUnloaded(session.getState().store, root) ? loadThread(session, root.id).catch(() => {}) : undefined,
  )
}

export const AutomationPill = ({
  m,
  post,
}: {
  m: Message
  /** Draws what the run posted as a message; null where the Thread itself shows it. */
  post: ((reply: Message) => ReactNode) | null
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const quiet = m.ref === AUTOMATION_QUIET_REF
  const opens = post !== null && !quiet && m.replyCount > 0
  const { id, lastReplyAt } = m
  useEffect(() => {
    if (opens) loadRun(session, m)
    // The Thread again when it has something newer, not for every change to its line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, opens, id, lastReplyAt])
  const words = quiet
    ? t("ag.quietRun", { time: timeLabel(m.createdAt) })
    : `${automationRunWords(m.body)} · ${timeLabel(m.createdAt)}`
  // Our own line, so the page's direction, not the name's.
  const inside = (
    <>
      <Icon name={quiet ? "eye" : "clock"} size={16} />
      <span className="min-w-0 text-center wrap-anywhere">{words}</span>
    </>
  )
  const look = cn(
    "glass inline-flex max-w-full items-center gap-2 rounded-pill px-4 py-1.5 text-meta",
    quiet ? "text-muted" : "font-medium text-ink-2",
  )
  const openThread = useOpenThread()
  const reply = opens ? runPost(store, m) : null
  const card = opens ? runWaits(store, m) : null
  return (
    <>
      <div
        data-message-id={m.id}
        data-automation-pill={quiet ? "quiet" : "run"}
        className="flex justify-center px-4 py-1.5"
      >
        {opens ? (
          <button
            type="button"
            aria-label={t("ag.openRun", { name: words })}
            className={cn(look, "min-h-hit", press)}
            onClick={() => openThread(m.id)}
          >
            {inside}
          </button>
        ) : (
          <span className={look}>{inside}</span>
        )}
      </div>
      {reply && post ? post(reply) : null}
      {card ? <Waits root={m} card={card} /> : null}
    </>
  )
}

/** "Atlas waits for your OK", to its card; for everyone else, whom it waits for and nothing more. */
const Waits = ({ root, card }: { root: Message; card: Message }) => {
  const openThread = useOpenThread()
  const { store } = useSessionState()
  const dir = directory(store)
  const decider = approvalDecider(store, card, botOwnerId(store, card.authorId))
  const mine = decider !== null && sameId(decider, store.me?.person.id)
  const bot = iso(whoOf(dir, card.authorId).name)
  const question = card.body === QUESTION_BODY
  const asked = card.ref ? store.approvals[card.ref] : undefined
  return (
    <div className="mx-auto flex w-full max-w-column px-3 py-1.5" data-run-waits="">
      <button
        type="button"
        className={cn(
          "flex min-h-14 w-full max-w-120 items-center gap-3 rounded-bubble bg-bubble px-4 py-2.5 text-start text-bubble-ink",
          press,
        )}
        onClick={() => openThread(root.id)}
      >
        <Icon name={question ? "info" : "shield"} size={22} className="text-warn" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-name font-semibold">
            {mine
              ? t(question ? "ag.waitsAnswer" : "ag.waitsYou", { name: bot })
              : t(question ? "apv.waitsAnswer" : "apv.waitsFor", {
                  bot,
                  owner: decider ? iso(whoOf(dir, decider).name.split(" ")[0]!) : t("approval.theOwner"),
                })}
          </span>
          <bdi className="truncate text-sub text-muted">{asked ? approvalWords(asked) : t("run.waitsSub")}</bdi>
        </span>
        <Icon name="chevronRight" size={18} className="text-muted rtl:-scale-x-100" />
      </button>
    </div>
  )
}
