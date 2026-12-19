// The approval card: apps/web/src/features/bot/view.ts ApprovalCard + QuestionForm. Shown only while open; the Bot
// owner decides, everyone else sees who they wait for.
import { myRunnerOf } from "@nawah/client"
import {
  type AnswerDraft,
  answersOf,
  botOwnerId,
  directory,
  pickAnswer,
  QUESTION_BODY,
  sameId,
  type Store,
  timeLabel,
  typeAnswer,
  whoOf,
} from "@nawah/client"
import type { Approval, Message, Question } from "@nawah/contracts"
import { useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { Button, cn, Icon } from "../../../ui/index.ts"
import type { MessageActions } from "../../conversation/message/actions.ts"

type Drafts = AnswerDraft

/** The owner's answer form: each question's options as radios (or checkboxes), and free text when allowed. */
const QuestionForm = ({
  questions,
  mine,
  busy,
  draft,
  setDraft,
}: {
  questions: ReadonlyArray<Question>
  mine: boolean
  busy: boolean
  draft: Drafts
  setDraft: (d: Drafts) => void
}) =>
  questions.map((q) => {
    const d = draft[q.id]
    return (
      <div key={q.id} role="group" aria-label={q.question} className="mt-3 first:mt-2">
        <p dir="auto" className="text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase">
          {q.header}
        </p>
        <p dir="auto" className="mt-0.5 text-sm font-medium text-[var(--ink)]">
          {q.question}
        </p>
        {mine ? (
          <div
            role={q.multiSelect ? "group" : "radiogroup"}
            aria-label={q.header}
            className="mt-2 flex flex-col gap-1.5"
          >
            {q.options.map((o) => {
              const value = o.value ?? o.label
              const on = d?.picked.includes(value) ?? false
              return (
                <button
                  key={value}
                  type="button"
                  role={q.multiSelect ? "checkbox" : "radio"}
                  aria-checked={on}
                  disabled={busy}
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-start text-sm",
                    on
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-[var(--rule)] hover:bg-[var(--hover)]",
                  )}
                  onClick={() => setDraft({ ...draft, [q.id]: pickAnswer(q, d, value) })}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border",
                      q.multiSelect ? "rounded" : "rounded-full",
                      on ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--bg)]" : "border-[var(--rule-strong)]",
                    )}
                  >
                    {on ? (
                      q.multiSelect ? (
                        <Icon name="check" size={11} />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--bg)]" />
                      )
                    ) : null}
                  </span>
                  <span dir="auto" className="min-w-0">
                    <span className="block font-medium">{o.label}</span>
                    {o.description ? <span className="block text-xs text-[var(--muted)]">{o.description}</span> : null}
                  </span>
                </button>
              )
            })}
            {q.allowCustomAnswer ? (
              <input
                aria-label={t("question.custom")}
                placeholder={t("question.custom")}
                dir="auto"
                disabled={busy}
                className="h-9 rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                value={d?.custom ?? ""}
                onChange={(e) => setDraft({ ...draft, [q.id]: typeAnswer(q, d, e.currentTarget.value) })}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    )
  })

/**
 * Who decides a card when its Bot runs on people's computers: the thread's starter, when that's someone other than the
 * owner (their turn ran on their computer). Null when the owner decides.
 */
const askerOf = (store: Store, m: Message, ownerId: string | null): string | null => {
  const bot = Object.values(store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => sameId(b.bot.id, m.authorId))?.bot
  if (!bot || bot.runsOn === "owner" || m.threadRootId === null) return null
  const root =
    store.messages[m.conversationId]?.find((x) => x.id === m.threadRootId) ??
    store.threads[m.threadRootId]?.find((x) => x.id === m.threadRootId)
  return root && !root.authorId.startsWith("b_") && !sameId(root.authorId, ownerId) ? root.authorId : null
}

export const ApprovalCard = ({ m, store, act }: { m: Message; store: Store; act: MessageActions }) => {
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Drafts>({})
  const approval: Approval | undefined = m.ref ? store.approvals[m.ref] : undefined
  const dir = directory(store)
  const bot = whoOf(dir, m.authorId)
  const ownerId = botOwnerId(store, m.authorId)
  // A turn on the asker's own computer is theirs to decide (SPEC permissions §D).
  const mine =
    (ownerId !== null && sameId(ownerId, store.me?.person.id)) ||
    (approval !== undefined && myRunnerOf(store, m.authorId) !== null)
  const decider = askerOf(store, m, ownerId) ?? ownerId
  const owner = decider ? whoOf(dir, decider).name.split(" ")[0]! : t("approval.theOwner")
  // Only the owner can read an approval. Everyone else reads the card message, which the server rewrites from
  // "Needs approval" to "Allowed" / "Denied" / "Expired" once it closes.
  const questions = approval?.questions ?? null
  const asks = questions !== null || (approval === undefined && m.body === QUESTION_BODY)
  const openForOthers = approval === undefined && !mine && (m.body === "Needs approval" || m.body === QUESTION_BODY)
  const pending = approval ? approval.state === "pending" : openForOthers
  const run = (p: Promise<unknown>) => {
    setBusy(true)
    void p.finally(() => setBusy(false))
  }
  return (
    <div
      id={`approval-${m.ref ?? m.id}`}
      role="group"
      aria-label={t("approvalLabel", {
        what: approval?.summary ?? t("fromBot", { name: bot.name }),
        time: timeLabel(m.createdAt),
      })}
      className={cn(
        "mt-1 max-w-xl overflow-hidden rounded-xl border bg-[var(--surface)] shadow-sm",
        pending ? "border-[color-mix(in_srgb,var(--warn)_45%,transparent)]" : "border-[var(--rule)]",
      )}
    >
      {/* Header: status on the start, the tool kind as a badge on the end. */}
      <div className="flex items-center gap-2 px-4 pt-3 text-xs font-medium">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5",
            pending ? "bg-[var(--warn-soft)] text-[var(--warn)]" : "text-[var(--muted)]",
          )}
        >
          <Icon name="shield" size={13} />
          {pending
            ? mine
              ? asks
                ? t("question.question")
                : t("inbox.approval")
              : asks
                ? t("question.ownersQuestion", { owner })
                : t("approval.needsOwnersOk", { owner })
            : mine
              ? t("approval.approval")
              : t("approval.ownersApproval", { owner })}
        </span>
        {approval && !asks ? (
          <span
            dir="ltr"
            className="ms-auto rounded-md border border-[var(--rule)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted)]"
          >
            {approval.tool}
          </span>
        ) : null}
      </div>
      {/* Body: who asks, then what, wrapped in a code block so long commands stay inside. */}
      <div className="px-4 pt-2 pb-3">
        <p className="text-sm font-medium text-[var(--ink-2)]">
          {asks
            ? approval || mine
              ? t("question.asks", { bot: iso(bot.name) })
              : t("question.asked", { bot: iso(bot.name), owner: iso(owner) })
            : approval
              ? t("approval.wantsTo", { bot: iso(bot.name) })
              : mine
                ? t("approval.askedYours", { bot: iso(bot.name) })
                : t("approval.askedOwners", { bot: iso(bot.name), owner: iso(owner) })}
        </p>
        {approval && questions ? (
          <QuestionForm questions={questions} mine={mine} busy={busy} draft={draft} setDraft={setDraft} />
        ) : null}
        {approval && !questions ? (
          <pre
            dir="ltr"
            className="mt-2 max-h-40 overflow-auto rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 py-2 font-mono text-[13px] leading-relaxed break-all whitespace-pre-wrap text-[var(--ink)]"
          >
            {approval.summary}
          </pre>
        ) : null}
        {approval?.detail ? (
          <p dir="ltr" className="mt-2 font-mono text-xs break-all text-[var(--muted)]">
            {approval.detail}
          </p>
        ) : null}
      </div>
      {/* Footer: the decision. Deny on the start, the safe default last on the end. */}
      {pending && (approval || !mine) ? (
        mine && approval ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] bg-[var(--surface-2)] px-4 py-2.5">
            {questions ? (
              <>
                <span className="flex-1" />
                <Button
                  variant="primary"
                  disabled={busy || answersOf(questions, draft) === null}
                  onClick={() => {
                    const answers = answersOf(questions, draft)
                    if (answers) run(act.answer(approval.id, answers))
                  }}
                >
                  <Icon name="send" size={16} />
                  {t("question.submit")}
                </Button>
              </>
            ) : (
              <>
                <Button variant="danger" disabled={busy} onClick={() => run(act.decide(approval.id, "deny"))}>
                  <Icon name="close" size={16} />
                  {t("approval.deny")}
                </Button>
                <span className="flex-1" />
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => run(act.decide(approval.id, "always-allow"))}
                >
                  {t("approval.alwaysAllow")}
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => run(act.decide(approval.id, "allow-once"))}>
                  <Icon name="check" size={16} />
                  {t("approval.allowOnce")}
                </Button>
              </>
            )}
          </div>
        ) : (
          <p
            role="status"
            className="border-t border-[var(--rule)] bg-[var(--surface-2)] px-4 py-2.5 text-sm text-[var(--ink-2)]"
          >
            {t("approval.waiting", { owner })}
          </p>
        )
      ) : null}
    </div>
  )
}
