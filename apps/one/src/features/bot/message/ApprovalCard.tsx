// The approval card, while it is open: what the Bot wants to run and on which computer, why it asks (with a way to that
// setting), and the answers that hold. Its owner decides; everyone else sees only that it waits.
import {
  actionAsks,
  type AnswerDraft,
  answersOf,
  approvalChoices,
  approvalDecider,
  approvalSetting,
  approvalWords,
  botHome,
  botOwnerId,
  directory,
  groupOfConversation,
  type GroupView,
  modesHere,
  pickAnswer,
  placesOf,
  QUESTION_BODY,
  sameId,
  type Store,
  timeLabel,
  typeAnswer,
  whoOf,
} from "@nawah/client"
import type { Approval, ApprovalDecision, Message, Question } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Button, cn, Icon } from "../../../ui/index.ts"
import type { MessageActions } from "../../conversation/message/actions.ts"
import { loadBotPlaces } from "../settings/Groups.tsx"
import { ActionDetails } from "./ActionDetails.tsx"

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

/** Why the Bot asks, in one line; null for an approval from before the server kept it. */
const whyWords = (store: Store, a: Approval, bot: string, view: GroupView | undefined): string | null => {
  const own = store.bots.find((b) => b.bot.id === a.botId)?.bot
  const place = view && placesOf(store, a.botId)?.find((p) => p.groupId === view.group.id)
  const group = iso(view?.group.name ?? "")
  // What the setting says now; it may have changed since it asked.
  const now = (asks: "mine" | "others") => {
    const mode = own && modesHere(store, own, place ?? null)[asks]
    return mode && mode !== "full-access" ? t(`bs.mode.${mode}`) : null
  }
  switch (a.reason) {
    case null:
      return null
    case "mode": {
      const mode = now("mine")
      return mode ? t("approval.why.mode", { mode }) : t("approval.why.modeAny")
    }
    case "member-mode": {
      const mode = now("others")
      return mode && view ? t("approval.why.member", { group, mode }) : t("approval.why.memberAny")
    }
    case "group-limit":
      return view ? t("approval.why.group", { group }) : t("approval.why.groupAny")
    case "server-limit":
      return t("approval.why.server")
    case "outside":
      return t("approval.why.outside")
    case "gate":
      return t("approval.why.gate")
    case "question":
      return t("approval.why.question")
    case "provider":
      return t("approval.why.provider", { bot })
  }
}

const ANSWERS: Record<
  ApprovalDecision,
  { variant: "primary" | "secondary" | "ghost"; words: (a: Approval) => string }
> = {
  "allow-once": { variant: "primary", words: () => t("approval.allowOnce") },
  "always-allow": {
    variant: "secondary",
    words: (a) => t(a.action === null ? "approval.alwaysThis" : "approval.alwaysAction"),
  },
  "always-allow-similar": {
    variant: "secondary",
    words: (a) => t("approval.alwaysSimilar", { command: `\u2066${a.similar ?? ""}\u2069` }),
  },
  deny: { variant: "ghost", words: () => t("approval.deny") },
}

/** A long command scrolls in its box on the web. The apps show all of it: One doesn't draw what a text scrolls to there,
 *  and nobody should approve what they can't see. */
const SCROLLS = process.env.ONE_PLATFORM === "web" && "max-h-40 overflow-auto"

/** What the card needs of its message: the Inbox shows an Approval whose message isn't loaded. */
type CardMessage = Pick<Message, "id" | "ref" | "authorId" | "conversationId" | "createdAt" | "body" | "deciderId">

export const ApprovalCard = ({ m, store, act }: { m: CardMessage; store: Store; act: MessageActions }) => {
  const session = useSession()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Drafts>({})
  const approval: Approval | undefined = m.ref ? store.approvals[m.ref] : undefined
  const dir = directory(store)
  const bot = whoOf(dir, m.authorId)
  const ownerId = botOwnerId(store, m.authorId)
  const mine = ownerId !== null && sameId(ownerId, store.me?.person.id)
  const decider = approvalDecider(store, m, ownerId)
  const owner = decider ? whoOf(dir, decider).name.split(" ")[0]! : t("approval.theOwner")
  const view = groupOfConversation(store, m.conversationId)?.view
  const groupId = view?.group.id ?? null
  // Its settings in this Group, to say which one made it ask.
  const wantsPlaces =
    mine &&
    groupId !== null &&
    (approval?.reason === "mode" || approval?.reason === "member-mode") &&
    placesOf(store, approval.botId) === undefined
  const botId = m.authorId
  useEffect(() => {
    if (wantsPlaces) void loadBotPlaces(session, botId).catch(() => {})
  }, [session, wantsPlaces, botId])

  // Only the owner can read an approval. Everyone else reads the card message, which the server rewrites from
  // "Needs approval" to "Allowed" / "Denied" / "Expired" once it closes, and learns only that the Bot waits.
  const questions = approval?.questions ?? null
  const asks = questions !== null || (approval === undefined && m.body === QUESTION_BODY)
  const pending = approval ? approval.state === "pending" : m.body === "Needs approval" || m.body === QUESTION_BODY
  const run = (p: Promise<unknown>) => {
    setBusy(true)
    void p.finally(() => setBusy(false))
  }
  const own = store.bots.find((b) => sameId(b.bot.id, m.authorId))?.bot
  const computer = own ? botHome(store, own).computer : null
  const name = iso(bot.name)
  const title = !approval
    ? mine
      ? t(asks ? "question.asks" : "approval.asks", { bot: name })
      : t(asks ? "question.waits" : "approval.waits", { bot: name, owner: iso(owner) })
    : asks
      ? t("question.asks", { bot: name })
      : approval.action !== null
        ? actionAsks(name)
        : // Its own request (to post, to spend, …) isn't a command on the computer.
          approval.reason === "gate"
          ? t("approval.asks", { bot: name })
          : computer === null
            ? t("approval.runsHere", { bot: name })
            : t("approval.runsOn", { bot: name, computer: iso(computer) })
  const why = approval && mine ? whyWords(store, approval, name, view) : null
  const setting = approval && mine ? approvalSetting(approval.reason, groupId) : null
  return (
    <div
      id={`approval-${m.ref ?? m.id}`}
      role="group"
      aria-label={t("approvalLabel", {
        what: approval ? approvalWords(approval) : t("fromBot", { name: bot.name }),
        time: timeLabel(m.createdAt),
      })}
      className={cn(
        "mt-1 flex max-w-[440px] flex-col gap-2.5 rounded-xl border bg-[var(--surface)] p-3.5 text-sm shadow-sm",
        pending ? "border-[var(--warn)]" : "border-[var(--rule)]",
      )}
    >
      <p role={approval ? undefined : "status"} className="font-semibold">
        {title}
      </p>
      {approval && questions ? (
        <QuestionForm questions={questions} mine={mine} busy={busy} draft={draft} setDraft={setDraft} />
      ) : null}
      {approval?.action ? <ActionDetails action={approval.action} /> : null}
      {approval && !questions && !approval.action ? (
        <pre
          dir={approval.reason === "gate" ? "auto" : "ltr"}
          className={cn(
            "rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--ink)] [overflow-wrap:anywhere]",
            SCROLLS,
            approval.reason === "gate" ? "font-sans" : "text-left font-mono",
          )}
        >
          {approvalWords(approval)}
        </pre>
      ) : null}
      {approval?.detail && !approval.action ? (
        <p
          dir={approval.reason === "gate" ? "auto" : "ltr"}
          className={cn(
            "text-xs whitespace-pre-wrap text-[var(--muted)] [overflow-wrap:anywhere]",
            SCROLLS,
            approval.reason !== "gate" && "text-left! font-mono",
          )}
        >
          {approval.detail}
        </p>
      ) : null}
      {why ? (
        <p className="text-[12.5px] text-[var(--muted)]">
          {why}{" "}
          {setting ? (
            <button
              type="button"
              // A finger's size on a phone by its own box: One draws an `::after` with an inset over the whole card.
              className="rounded-sm text-[var(--accent)] underline decoration-dashed underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:-mx-2 max-md:-my-3 max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:px-2"
              onClick={() => openSheet({ _tag: "BotSettings", botId: m.authorId, ...setting })}
            >
              {t("bs.change")}
            </button>
          ) : null}
        </p>
      ) : null}
      {pending && mine && approval ? (
        <div className="flex flex-wrap gap-2">
          {questions ? (
            <Button
              variant="primary"
              className="max-md:h-11"
              disabled={busy || answersOf(questions, draft) === null}
              onClick={() => {
                const answers = answersOf(questions, draft)
                if (answers) run(act.answer(approval.id, answers))
              }}
            >
              <Icon name="send" size={16} />
              {t("question.submit")}
            </Button>
          ) : (
            approvalChoices(approval).map((decision) => (
              <Button
                key={decision}
                variant={ANSWERS[decision].variant}
                disabled={busy}
                className={cn(
                  "h-auto min-h-9 py-1.5 whitespace-normal max-md:min-h-11",
                  decision === "deny" && "text-[var(--danger)] hover:bg-[var(--danger-soft)]",
                )}
                onClick={() => run(act.decide(approval.id, decision))}
              >
                {ANSWERS[decision].words(approval)}
              </Button>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
