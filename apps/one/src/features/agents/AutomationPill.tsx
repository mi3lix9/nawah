// The system line an automation run leaves (specs/bot-platform §3): "⏰ Morning briefing · 9:00" where its reply
// threads under, and a faint "✓ Checked 11:00 · nothing new" for a quiet run. In a chat's main flow what the run posted
// is read right under its line, with its Thread; while it waits for its owner, that is said there too.
import {
  approvalDecider,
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
import { openThread } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { cn, Icon } from "../../ui/index.ts"
import { loadThread } from "../thread/actions.ts"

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
  const pill = cn(
    "glass inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs",
    quiet ? "text-[var(--muted)] opacity-80" : "font-medium text-[var(--ink-2)]",
  )
  const inside = (
    <>
      <span aria-hidden="true">{quiet ? "✓" : "⏰"}</span>
      {/* Our own line, so the page's direction, not the name's. */}
      <span className="truncate">{words}</span>
    </>
  )
  const reply = opens ? runPost(store, m) : null
  const card = opens ? runWaits(store, m) : null
  return (
    <>
      <li
        data-message-id={m.id}
        data-automation-pill={quiet ? "quiet" : "run"}
        className="flex justify-center px-4 py-1.5"
      >
        {opens ? (
          <button
            type="button"
            aria-label={t("ag.openRun", { name: words })}
            // A finger's height by its own box: One draws an `::after` with an inset over the messages around it.
            className="group inline-flex max-w-full rounded-full outline-none max-md:-my-2.5 max-md:py-2.5"
            onClick={() => openThread(m.id)}
          >
            <span
              className={cn(
                pill,
                "transition group-hover:brightness-95 group-focus-visible:outline-2 group-focus-visible:outline-[var(--accent)]",
              )}
            >
              {inside}
            </span>
          </button>
        ) : (
          // In a box of its own as the button's is: alone, Android measures it too narrow and cuts its last word.
          <span className="inline-flex max-w-full">
            <span className={pill}>{inside}</span>
          </span>
        )}
      </li>
      {reply && post ? post(reply) : null}
      {card ? <Waits root={m} card={card} /> : null}
    </>
  )
}

/** "Nettra waits for your OK", to its card; for everyone else, whom it waits for and nothing more. */
const Waits = ({ root, card }: { root: Message; card: Message }) => {
  const { store } = useSessionState()
  const dir = directory(store)
  const decider = approvalDecider(store, card, botOwnerId(store, card.authorId))
  const mine = decider !== null && sameId(decider, store.me?.person.id)
  const name = iso(whoOf(dir, card.authorId).name)
  const question = card.body === QUESTION_BODY
  return (
    <li className="flex justify-center px-4 py-1.5" data-run-waits="">
      <button
        type="button"
        className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--warn-soft)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] shadow-xs focus-visible:outline-2 focus-visible:outline-[var(--accent)] max-md:min-h-11 max-md:px-4 max-md:text-[13px]"
        onClick={() => openThread(root.id)}
      >
        <span className="flex text-[var(--warn)]">
          <Icon name="hand" size={14} />
        </span>
        <span className="min-w-0 truncate">
          {mine
            ? t(question ? "ag.waitsAnswer" : "ag.waitsYou", { name })
            : t(question ? "question.waits" : "approval.waits", {
                bot: name,
                owner: iso(decider ? whoOf(dir, decider).name.split(" ")[0]! : t("approval.theOwner")),
              })}
        </span>
        <span className="flex rtl:-scale-x-100">
          <Icon name="chevronRight" size={13} />
        </span>
      </button>
    </li>
  )
}
