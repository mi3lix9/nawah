// A Bot's messages that only I see, in the conversation they are about: Topics at the unread line, and follow-ups with
// their answers. They aren't messages: no menu, reply, reaction, forward, pin or link, and nobody else knows of them.
// Every word a Bot wrote is shown as plain text: it comes from other people's messages, so never links or images.
import {
  askedBot,
  type AskedBot,
  askProblem,
  type AskProblem,
  directory,
  openAskBox,
  type PendingAsk,
  pendingAsksIn,
  placePrivate,
  privateMessagesOf,
  rowTime,
  seenByOwner,
  type Source,
  type Store,
  whoOf,
} from "@nawah/client"
import type { Message, PrivateMessage, ReadingItem } from "@nawah/contracts"
import type { ReactNode } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, useToast } from "../../ui/index.ts"
import { UnreadLine } from "../conversation/message/lines.tsx"
import type { Row } from "../conversation/MessageList.tsx"
import { WhoAvatar } from "../shell/avatars.tsx"
import { jumpToSource } from "./data.ts"

const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"

/** The dashed card: whose it is, "Only you see this", ✕. */
const PrivateCard = ({
  id,
  bot,
  label,
  onClose,
  children,
}: {
  id: string
  bot: AskedBot
  label: string
  onClose: () => void
  children: ReactNode
}) => {
  const { store } = useSessionState()
  const who = whoOf(directory(store), bot.botId)
  return (
    <section id={id} data-private="" aria-label={label} className="mx-auto w-full max-w-column px-3 py-2">
      <div className="w-full max-w-[42rem] rounded-2xl border-[1.5px] border-dashed border-[color-mix(in_srgb,var(--bot)_50%,var(--bg))] bg-[var(--bg)] ps-3 pe-1.5 pt-1.5 pb-3 text-[var(--ink)]">
        <div className="flex items-center gap-2">
          <WhoAvatar who={{ ...who, name: bot.botName, bot: true }} size={28} />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 leading-tight">
            <span dir="auto" className="min-w-0 truncate text-sm font-semibold text-[var(--bot)]">
              {bot.botName}
            </span>
            <span className="flex items-center gap-1 text-xs text-[var(--muted)]">
              <Icon name="lock" size={11} />
              {t("sum.onlyYou")}
            </span>
          </span>
          <IconButton
            icon="close"
            size={16}
            label={t("sum.close", { bot: iso(bot.botName) })}
            className="h-9 w-9 shrink-0 rounded-full max-md:h-11 max-md:w-11"
            onClick={onClose}
          />
        </div>
        <div className="pe-1.5">{children}</div>
      </div>
    </section>
  )
}

const tone = {
  need: "bg-[var(--warn-soft)] text-[var(--warn)]",
  decided: "bg-[var(--accent-soft)] text-[var(--accent)]",
  coming: "bg-[var(--bot-soft)] text-[var(--bot)]",
  done: "bg-[color-mix(in_srgb,var(--ok)_14%,var(--bg))] text-[color-mix(in_srgb,var(--ok)_65%,var(--ink))]",
  plain: "bg-[var(--surface-2)] text-[var(--ink-2)]",
} as const

const chipOf = (i: ReadingItem, now: number): readonly [string, keyof typeof tone] => {
  if (i.mine) return [t("sum.needsYou"), "need"]
  switch (i.kind) {
    case "needs":
      return [t("sum.kind.needs"), "need"]
    case "decided":
      return [t("sum.kind.decided"), "decided"]
    case "done":
      return [t("sum.kind.done"), "done"]
    case "coming":
      return [i.due === null ? t("sum.kind.coming") : rowTime(i.due, now), "coming"]
    case "promise":
      return [t("sum.kind.promise"), "coming"]
    case "fyi":
      return [t("sum.kind.fyi"), "plain"]
  }
}

const TopicRow = ({ item, onClick }: { item: ReadingItem; onClick: () => void }) => {
  const now = Date.now()
  const [chip, color] = chipOf(item, now)
  // "Needs you" takes the chip, so its time joins the line under the title.
  const due = item.mine && item.due !== null ? rowTime(item.due, now) : null
  return (
    <li className="border-t border-[var(--rule)]">
      <button
        type="button"
        data-topic={item.id}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 rounded-md py-2 text-start transition-colors hover:bg-[var(--hover)]",
          focusRing,
        )}
        onClick={onClick}
      >
        {/* As wide as their words, at the page's start: Android puts Latin words at the far end of a full-width line. */}
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span dir="auto" className="max-w-full text-sm leading-snug font-medium break-words">
            {item.title}
          </span>
          {item.text || due ? (
            <span dir="auto" className="max-w-full text-[13px] leading-snug break-words text-[var(--muted)]">
              {[item.text, due].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </span>
        <span
          className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", tone[color])}
        >
          {chip}
        </span>
      </button>
    </li>
  )
}

const Pill = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    className={cn(
      "inline-flex min-h-9 max-w-full items-center rounded-full bg-[var(--surface-2)] px-3.5 text-[13px] font-semibold transition-colors hover:bg-[var(--selected)] max-md:min-h-11",
      focusRing,
    )}
    onClick={onClick}
  >
    {children}
  </button>
)

const Topics = ({ m, items }: { m: PrivateMessage; items: ReadonlyArray<ReadingItem> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = store.conversations[m.conversationId]?.conversation.groupId ?? null
  return (
    <PrivateCard
      id={`private-${m.id}`}
      bot={askedBot(m)}
      label={t("sum.topicsLabel", { bot: iso(m.botName) })}
      onClose={() => session.followUps.close(m, toast)}
    >
      <ul aria-label={t("sum.topics")} className="mt-1 flex flex-col">
        {items.map((i) => (
          <TopicRow key={i.id} item={i} onClick={() => void jumpToSource(session, m.conversationId, i, toast)} />
        ))}
      </ul>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {/* Only while the Bot that wrote this is the one that would answer. */}
        {askProblem(store, askedBot(m)) === null ? (
          <Pill onClick={() => session.update((s) => openAskBox(s, askedBot(m)))}>{t("sum.ask")}</Pill>
        ) : null}
        {/* In a Chat it is my own Bot, whose settings are its own. */}
        {groupId !== null ? (
          <Pill onClick={() => openSheet({ _tag: "MySummaries", groupId })}>{t("tabs.settings")}</Pill>
        ) : null}
      </div>
    </PrivateCard>
  )
}

/** "<Owner> runs this Bot and can see what you ask it." */
export const OwnerNote = ({ name }: { name: string }) => (
  <p role="note" className="rounded-xl bg-[var(--surface-2)] px-3 py-2 text-[13px] leading-snug text-[var(--ink-2)]">
    {t("sum.ownerSees", { owner: iso(name) })}
  </p>
)

export const askProblemWords = (why: AskProblem, bot: string) => t(`sum.cant.${why}`, { bot: iso(bot) })

const FollowUp = ({
  id,
  bot,
  question,
  answer,
  problem,
  sources = [],
  first,
  onRetry,
  onClose,
}: {
  id: string
  bot: AskedBot
  question: string
  answer: string | null
  /** Why there is no answer; null while the Bot is at it. */
  problem: string | null
  sources?: ReadonlyArray<Source & { readonly label: string }>
  /** My first one to this Bot: who else can see it. */
  first: boolean
  onRetry: () => void
  onClose: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const cant = askProblem(store, bot)
  return (
    <PrivateCard id={id} bot={bot} label={t("sum.askLabel", { bot: iso(bot.botName) })} onClose={onClose}>
      <div className="mt-1.5 flex flex-col gap-2">
        {first && seenByOwner(store, bot) ? <OwnerNote name={bot.ownerName} /> : null}
        <div className="flex justify-end ps-8">
          <p
            dir="auto"
            className="max-w-full rounded-2xl bg-[var(--bubble-me)] px-3 py-1.5 text-[15px] leading-snug break-words whitespace-pre-wrap text-[var(--bubble-me-ink)]"
          >
            {question}
          </p>
        </div>
        <div role="status" className="flex flex-col gap-2">
          {answer !== null ? (
            <p dir="auto" className="text-[15px] leading-normal break-words whitespace-pre-wrap">
              {answer}
            </p>
          ) : problem !== null ? (
            <p className="text-sm text-[var(--danger)]">
              {problem}
              {/* Try again would ask another Bot, or nobody. */}
              {cant ? ` ${askProblemWords(cant, bot.botName)}` : null}
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm text-[var(--muted)]">
              <span aria-hidden="true" className="typing-dots flex items-center gap-1">
                <span />
                <span />
                <span />
              </span>
              {t("sum.waiting", { bot: iso(bot.botName) })}
            </p>
          )}
        </div>
        {answer === null && problem !== null && !cant ? (
          <div className="flex">
            <Pill onClick={onRetry}>{t("bs.retry")}</Pill>
          </div>
        ) : null}
        {answer !== null && sources.length > 0 ? (
          <ul aria-label={t("sum.sources")} className="flex flex-wrap gap-2">
            {sources.map((s) => (
              <li key={s.messageId} className="max-w-full">
                <Pill onClick={() => void jumpToSource(session, bot.conversationId, s, toast)}>
                  <span dir="auto" className="truncate">
                    {s.label}
                  </span>
                </Pill>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </PrivateCard>
  )
}

const PrivateRow = ({ m }: { m: PrivateMessage }) => {
  const session = useSession()
  const toast = useToast()
  const c = m.content
  switch (c._tag) {
    case "topics":
      return <Topics m={m} items={c.items} />
    case "answer":
      return (
        <FollowUp
          id={`private-${m.id}`}
          bot={askedBot(m)}
          question={c.question}
          answer={c.answer}
          problem={c.failed ? t("sum.failed", { bot: iso(m.botName) }) : null}
          sources={c.sources}
          first={session.followUps.first(m.botId) === m.id}
          onRetry={() => session.followUps.again(m, toast)}
          onClose={() => session.followUps.close(m, toast)}
        />
      )
    // Above the message box, not in the timeline (a later part).
    case "loose-end":
      return null
  }
}

/** A question on its way to the server, or one that didn't get there. */
const PendingAskRow = ({ a }: { a: PendingAsk }) => {
  const session = useSession()
  const first = session.followUps.first(a.bot.botId)
  return (
    <FollowUp
      id={a.key}
      bot={a.bot}
      question={a.text}
      answer={null}
      problem={a.error}
      first={first === null || first === a.replaces}
      onRetry={() => session.followUps.retry(a.key)}
      onClose={() => session.followUps.cancel(a.key)}
    />
  )
}

const rowOf = (m: PrivateMessage): Row => ({ key: `private-${m.id}`, node: <PrivateRow m={m} /> })

export interface PrivateRows {
  /** messageId → rows that go right above that message, its unread divider included. */
  readonly above: ReadonlyMap<string, ReadonlyArray<Row>>
  /** Under the last message. */
  readonly end: ReadonlyArray<Row>
}

/** The conversation's private rows. Topics sit under the "N new messages" divider, anything older above it. */
export const privateRows = (
  store: Store,
  conversationId: string,
  shown: ReadonlyArray<Message>,
  divider: { readonly messageId: string; readonly count: number; readonly readSeq: number } | null,
  /** There may be older messages than `shown`. */
  older: boolean,
): PrivateRows => {
  const placed = placePrivate(shown, privateMessagesOf(store, conversationId), divider, older)
  const isTopics = (m: PrivateMessage) => m.content._tag === "topics"
  return {
    above: new Map(
      [...placed.above].map(([id, list]) => [
        id,
        divider?.messageId === id
          ? [
              ...list.filter((m) => !isTopics(m)).map(rowOf),
              { key: "unread", unread: true, node: <UnreadLine count={divider.count} /> },
              ...list.filter(isTopics).map(rowOf),
            ]
          : list.map(rowOf),
      ]),
    ),
    end: [
      ...placed.end.map(rowOf),
      ...pendingAsksIn(store, conversationId).map((a) => ({ key: a.key, node: <PendingAskRow a={a} /> })),
    ],
  }
}
