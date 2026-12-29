// An Approval in the chat: what the Bot wants to do and on which computer, word for word, why it asks, and the answers
// that hold. "Always allow" first says what it covers. Its owner decides; everyone else sees whom it waits for. Once
// answered it stays as one line, so the chat keeps what was allowed.
import {
  answersOf,
  type AnswerDraft,
  approvalChoices,
  approvalDecider,
  approvalSetting,
  approvalWords,
  botOwnerId,
  directory,
  groupOfConversation,
  type GroupView,
  modesHere,
  placesOf,
  QUESTION_BODY,
  sameId,
  type Store,
  timeLabel,
  whoOf,
} from "@nawah/client"
import type { Approval, ApprovalDecision, Message } from "@nawah/contracts"
import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { haptic } from "../../../motion/index.ts"
import { useSession } from "../../../session/provider.tsx"
import { apart, Button, Choice, cn, Icon, type IconName, press, Sheet } from "../../../ui/index.ts"
import { ShapeCtx } from "../../conversation/glide.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import { loadBotPlaces } from "../settings/Groups.tsx"
import { ActionDetails } from "./ActionDetails.tsx"
import { Code } from "./Code.tsx"
import { Questions } from "./Questions.tsx"
import { ownerOf, waitingBeside } from "./steps.ts"

const card = "flex w-full max-w-120 flex-col rounded-bubble bg-bubble text-bubble-ink"

/** Why the Bot asks, in one line; null for an Approval from before the server kept it. */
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

/** What it asks, as the Bot would say it. */
const askWords = (a: Approval, computer: string): string =>
  a.action
    ? t("apv.action")
    : // Its own request (to post, to spend, …) isn't a step on the computer.
      a.reason === "gate"
      ? t("apv.gate")
      : /command|bash|shell/i.test(a.tool)
        ? t("apv.runOn", { computer })
        : /file|edit|write/i.test(a.tool)
          ? t("apv.filesOn", { computer })
          : t("apv.doOn", { computer })

const Kicker = ({ icon, words, end }: { icon: IconName; words: string; end?: string | null }) => (
  <p className="m-0 flex items-center gap-2 text-meta font-semibold text-warn">
    <Icon name={icon} size={18} />
    <span className="flex-1">{words}</span>
    {end ? <span className="tabular-nums">{end}</span> : null}
  </p>
)

/** What "Always allow" covers, before it is allowed. */
const Always = ({
  a,
  bot,
  anchor,
  onClose,
  onAllow,
}: {
  a: Approval
  bot: string
  anchor: unknown
  onClose: () => void
  onAllow: ((how: ApprovalDecision) => void) | null
}) => {
  const [how, setHow] = useState<ApprovalDecision>("always-allow")
  const similar = approvalChoices(a).includes("always-allow-similar")
  const command = `\u2066${a.similar ?? ""}\u2069`
  const what = approvalWords(a)
  return (
    <Sheet
      open={onAllow !== null}
      onCancel={onClose}
      label={t("apv.alwaysTitle")}
      title={t("apv.alwaysTitle")}
      anchor={anchor}
      className="md:w-100"
      foot={
        <>
          <Button variant="main" wide onClick={() => onAllow?.(how)}>
            {t("apv.alwaysDo")}
          </Button>
          <Button variant="ghost" wide onClick={onClose}>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-3 pb-1">
        <Choice
          label={t("apv.alwaysTitle")}
          value={how}
          onPick={setHow}
          options={[
            {
              value: "always-allow" as ApprovalDecision,
              label: t(a.action || a.similar === null ? "apv.onlyThis" : "apv.onlyCommand"),
              sub: `${what.length > 120 ? `${what.slice(0, 120)}…` : what} · ${t("apv.onlySub")}`,
            },
            ...(similar
              ? [
                  {
                    value: "always-allow-similar" as ApprovalDecision,
                    label: t("apv.every", { command }),
                    sub: t("apv.everySub"),
                  },
                ]
              : []),
          ]}
        />
        <p className="m-0 px-1 text-meta text-muted">{t("apv.takeBack", { bot })}</p>
      </div>
    </Sheet>
  )
}

/** An answered (or late) Approval: one line that stays in the chat. */
const Answered = ({
  m,
  a,
  mine,
  bot,
  focus,
}: {
  m: Message
  a?: Approval
  mine: boolean
  bot: string
  focus: boolean
}) => {
  const ref = useRef<HTMLDivElement>(null)
  // The card I answered from the keyboard is gone: what it became takes the focus.
  useEffect(() => {
    if (focus) ref.current?.focus?.({ preventScroll: true })
  }, [focus])
  const asked = a?.questions ?? null
  const denied = a ? a.state === "denied" : m.body === "Denied"
  const late = a ? a.state === "expired" : m.body === "Expired"
  const words = late
    ? t("apv.expired")
    : denied
      ? t("apv.denied")
      : m.body === "Always allowed"
        ? t("apv.alwaysAllowed")
        : asked || m.body === "Answered"
          ? t(mine ? "apv.answered" : "apv.answeredTheirs")
          : t("apv.allowed")
  const about = late
    ? t("apv.expiredSub", { bot })
    : asked && a?.answers
      ? Object.entries(a.answers)
          .flatMap(([id, given]) => {
            const options = asked.find((q) => q.id === id)?.options ?? []
            return (typeof given === "string" ? [given] : given).map(
              (v) => options.find((o) => (o.value ?? o.label) === v)?.label ?? v,
            )
          })
          .join(", ")
      : a
        ? approvalWords(a)
        : null
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      id={`approval-${m.ref ?? m.id}`}
      data-answered=""
      className="flex min-h-hit max-w-full items-center gap-2 rounded-card bg-bubble py-1 ps-4 pe-1.5 text-sub text-bubble-ink"
    >
      <Icon
        name={late ? "clock" : denied ? "ban" : "check"}
        size={18}
        className={late || denied ? "text-muted" : "text-ok"}
      />
      <span className="line-clamp-2 min-w-0 flex-1 py-1 pe-2 wrap-anywhere">
        <b className="font-semibold">{words}</b>
        {about ? (
          <>
            {" · "}
            <bdi>{apart(about)}</bdi>
          </>
        ) : null}
        {a?.decidedAt ? ` · ${timeLabel(a.decidedAt)}` : null}
      </span>
      {mine && m.body === "Always allowed" ? (
        <Link
          words={t("bs.change")}
          onClick={() => openSheet({ _tag: "BotSettings", botId: m.authorId, tab: "permissions" })}
        />
      ) : null}
    </div>
  )
}

const Link = ({ words, onClick }: { words: string; onClick: () => void }) => (
  <button
    type="button"
    className={cn(
      "inline-flex min-h-hit min-w-hit items-center justify-center rounded-control px-2 text-sub font-semibold text-accent-text",
      press,
    )}
    onClick={onClick}
  >
    {words}
  </button>
)

/** Someone else's Bot waits: whom for, and that the chat goes on. */
const Theirs = ({ m, store, asks }: { m: Message; store: Store; asks: boolean }) => {
  const dir = directory(store)
  const decider = approvalDecider(store, m, botOwnerId(store, m.authorId))
  const owner = decider ? iso(whoOf(dir, decider).name.split(" ")[0]!) : t("approval.theOwner")
  const who = whoOf(dir, m.authorId)
  const bot = store.conversations[m.conversationId]?.members.bots.find((b) => sameId(b.bot.id, m.authorId))?.bot
  return (
    // Said as it comes (../../announce).
    <div className={cn(card, "flex-row items-center gap-3 p-4")}>
      {bot ? <BotAvatar bot={bot} size={40} /> : <Icon name="shield" size={22} className="text-warn" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="m-0 text-name font-semibold">
          {t(asks ? "apv.waitsAnswer" : "apv.waitsFor", { bot: iso(who.name), owner })}
        </p>
        <p className="m-0 text-sub text-muted">{t("apv.waitsSub", { owner })}</p>
      </div>
    </div>
  )
}

/** What a card is now. As it becomes another, what is over it in the list takes the way on the spring. */
const Shape = ({ is, children }: { is: "card" | "line" | "answered" | "theirs"; children: ReactNode }) => {
  const told = useContext(ShapeCtx)
  const el = useRef<HTMLDivElement>(null)
  const was = useRef(is)
  useLayoutEffect(() => {
    if (was.current === is) return
    was.current = is
    if (el.current) told(el.current)
  }, [is])
  return (
    <div ref={el} className="contents">
      {children}
    </div>
  )
}

export const ApprovalCard = ({ m, store }: { m: Message; store: Store }) => {
  const session = useSession()
  const [busy, setBusy] = useState<ApprovalDecision | "answer" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [answered, setAnswered] = useState(false)
  const [draft, setDraft] = useState<AnswerDraft>({})
  const [covers, setCovers] = useState(false)
  const [shown, setShown] = useState(false)
  const always = useRef<HTMLButtonElement>(null)
  const a: Approval | undefined = m.ref ? store.approvals[m.ref] : undefined
  const { mine, computer } = ownerOf(store, m.authorId)
  const bot = iso(whoOf(directory(store), m.authorId).name)
  const view = groupOfConversation(store, m.conversationId)?.view
  const groupId = view?.group.id ?? null
  // Its settings in this Group, to say which one made it ask.
  const wantsPlaces =
    mine &&
    groupId !== null &&
    (a?.reason === "mode" || a?.reason === "member-mode") &&
    placesOf(store, a.botId) === undefined
  const botId = m.authorId
  useEffect(() => {
    if (wantsPlaces) void loadBotPlaces(session, botId).catch(() => {})
  }, [session, wantsPlaces, botId])

  // Only the owner can read an Approval. Everyone else has the card's message, which the server rewrites once it closes.
  const asks = a ? a.questions !== null : m.body === QUESTION_BODY
  const pending = a ? a.state === "pending" : m.body === "Needs approval" || m.body === QUESTION_BODY
  if (!pending)
    return (
      <Shape is="answered">
        <Answered m={m} {...(a ? { a } : {})} mine={mine} bot={bot} focus={answered} />
      </Shape>
    )
  if (!mine || !a)
    return (
      <Shape is="theirs">
        <Theirs m={m} store={store} asks={asks} />
      </Shape>
    )

  const run = (what: ApprovalDecision | "answer", call: Promise<Approval>) => {
    setBusy(what)
    setError(null)
    call
      .then(
        (next) => {
          haptic("success")
          setAnswered(true)
          session.update((s) => ({ ...s, approvals: { ...s.approvals, [next.id]: next } }))
        },
        (e: Error) => setError(t("apv.notSent", { why: e.message })),
      )
      .finally(() => setBusy(null))
  }
  const decide = (decision: ApprovalDecision) => {
    setCovers(false)
    run(decision, session.call("approvals.decide", { approvalId: a.id, decision }))
  }
  const beside = waitingBeside(store, m)
  const at = beside.findIndex((x) => x.id === m.id)
  // One at a time: those behind the first are a line each, and open when asked to.
  if (at > 0 && !shown)
    return (
      <Shape is="line">
        <button
          type="button"
          id={`approval-${m.ref ?? m.id}`}
          aria-expanded={false}
          className={cn(card, "flex-row items-center gap-3 px-4 py-2 text-start", press)}
          onClick={() => setShown(true)}
        >
          <Icon name="shield" size={20} className="text-warn" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-meta text-muted">{t("apv.after")}</span>
            <bdi className="truncate text-sub">{approvalWords(a)}</bdi>
          </span>
          <span className="text-sub font-semibold text-accent-text">{t("apv.show")}</span>
        </button>
      </Shape>
    )

  const why = whyWords(store, a, bot, view)
  const setting = approvalSetting(a.reason, groupId)
  const choices = approvalChoices(a)
  const gate = a.reason === "gate"
  const what = approvalWords(a)
  // The connector's `detail` is the whole request when its one line had to be cut, else the reason it gave.
  const cut = what.replace(/(…|\.\.\.)$/, "")
  const whole = a.detail?.replace(/\s+/g, " ").startsWith(cut.replace(/\s+/g, " ")) ? a.detail : null
  const reason = whole === null ? a.detail : null
  const answers = a.questions ? answersOf(a.questions, draft) : null
  const labelled = (children: ReactNode) => (
    <Shape is="card">
      <div
        id={`approval-${m.ref ?? m.id}`}
        role="group"
        aria-label={t("approvalLabel", { what, time: timeLabel(m.createdAt) })}
        className={cn(card, "gap-3 p-4 outline-2 -outline-offset-2 outline-warn outline-solid")}
      >
        {children}
        {error ? (
          <p role="alert" className="m-0 text-sub text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Shape>
  )
  if (a.questions)
    return labelled(
      <>
        <Kicker icon="info" words={t("ask.count", { count: a.questions.length })} />
        <Questions questions={a.questions} busy={busy !== null} draft={draft} setDraft={setDraft} />
        {/* It says what is missing when pressed too early, so it is never a dead button. */}
        <Button
          variant="main"
          wide
          busy={busy === "answer"}
          onClick={() =>
            answers
              ? run("answer", session.call("approvals.answer", { approvalId: a.id, answers }))
              : setError(t("ask.missing"))
          }
        >
          {t("question.submit")}
        </Button>
      </>,
    )
  return labelled(
    <>
      <Kicker
        icon="shield"
        words={t("apv.title")}
        end={beside.length > 1 ? t("apv.of", { n: at + 1, total: beside.length }) : null}
      />
      <p className="m-0 text-name font-semibold">{askWords(a, computer)}</p>
      {a.action ? (
        <ActionDetails action={a.action} />
      ) : gate ? (
        <p dir="auto" className="m-0 text-sub wrap-anywhere">
          {what}
        </p>
      ) : (
        <>
          {/* In the Bot's words what it is for; the request itself is always there whole. */}
          {reason ? (
            <p dir="auto" className="m-0 text-sub wrap-anywhere text-muted">
              {reason}
            </p>
          ) : null}
          <Code text={whole ?? what} label={t("apv.exact")} />
        </>
      )}
      {gate && a.detail && a.detail !== what ? (
        <p dir="auto" className="m-0 text-sub wrap-anywhere text-muted">
          {a.detail}
        </p>
      ) : null}
      {why ? (
        <p className="m-0 -mb-3 pb-3 text-meta text-muted">
          {why}
          {setting ? (
            <button
              type="button"
              className={cn(
                "-my-3 inline-flex min-h-hit min-w-hit items-center justify-center rounded-control px-1 font-semibold text-accent-text",
                press,
              )}
              onClick={() => openSheet({ _tag: "BotSettings", botId: m.authorId, ...setting })}
            >
              {t("bs.change")}
            </button>
          ) : null}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Button
          variant="main"
          wide
          busy={busy === "allow-once"}
          disabled={busy !== null}
          onClick={() => decide("allow-once")}
        >
          {t("approval.allowOnce")}
        </Button>
        <div className="flex flex-wrap gap-2">
          {choices.includes("always-allow") ? (
            <Button
              ref={always}
              className="flex-auto"
              aria-haspopup="dialog"
              disabled={busy !== null}
              onClick={() => setCovers(true)}
            >
              {t("apv.always")}
            </Button>
          ) : null}
          <Button
            className="flex-auto border border-control bg-transparent text-danger"
            busy={busy === "deny"}
            disabled={busy !== null}
            onClick={() => decide("deny")}
          >
            {t("approval.deny")}
          </Button>
        </div>
      </div>
      <Always a={a} bot={bot} anchor={always} onClose={() => setCovers(false)} onAllow={covers ? decide : null} />
    </>,
  )
}
