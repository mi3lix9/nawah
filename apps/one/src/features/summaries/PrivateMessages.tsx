// A Bot's messages that only I see, in the conversation they are about: Topics at the unread line, and follow-ups with
// their answers. They aren't messages: no menu, reply, reaction, forward, pin or link, and nobody else knows of them.
// Every word a Bot wrote is shown as plain text: it comes from other people's messages, so never links or images.
import { pressRow, ringInside } from "../../ui/press.ts"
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
import { Button, cn, Icon, IconButton, type IconName, useToast } from "../../ui/index.ts"
import { UnreadLine } from "../conversation/message/lines.tsx"
import type { Row } from "../conversation/MessageList.tsx"
import { Live } from "../bot/turn/Turn.tsx"
import { WhoAvatar } from "../shell/avatars.tsx"
import { jumpToSource } from "./data.ts"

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
      <div className="w-full max-w-160 rounded-bubble border-2 border-dashed border-[color-mix(in_srgb,var(--bot)_45%,transparent)] bg-bubble p-2 pb-3 text-bubble-ink">
        <div className="flex items-center gap-2 ps-2">
          <WhoAvatar who={{ ...who, name: bot.botName, bot: true }} size={32} />
          <span className="flex min-w-0 flex-1 flex-col">
            <b dir="auto" className="block truncate text-sub font-semibold">
              {bot.botName}
            </b>
            <span className="flex items-center gap-1 text-meta text-muted">
              <Icon name="lock" size={14} />
              {t("sum.onlyYou")}
            </span>
          </span>
          <IconButton icon="close" label={t("sum.close", { bot: iso(bot.botName) })} onClick={onClose} />
        </div>
        {children}
      </div>
    </section>
  )
}

/** What a topic is: its picture, and a word where the picture isn't enough. */
const aboutTopic = (i: ReadingItem, now: number): readonly [IconName, string | null] => {
  if (i.mine) return ["bell", t("sum.needsYou")]
  switch (i.kind) {
    case "needs":
      return ["bell", t("sum.kind.needs")]
    case "decided":
      return ["check", t("sum.kind.decided")]
    case "done":
      return ["checkCheck", t("sum.kind.done")]
    case "coming":
      return ["clock", i.due === null ? t("sum.kind.coming") : rowTime(i.due, now)]
    case "promise":
      return ["clock", t("sum.kind.promise")]
    case "fyi":
      return ["info", null]
  }
}

const TopicRow = ({ item, onClick }: { item: ReadingItem; onClick: () => void }) => {
  const now = Date.now()
  const [icon, word] = aboutTopic(item, now)
  const needs = item.mine || item.kind === "needs"
  // "Needs you" says the most, so its time joins the line under the title.
  const due = item.mine && item.due !== null ? rowTime(item.due, now) : null
  return (
    <li>
      <button
        type="button"
        data-topic={item.id}
        className={cn(
          "flex min-h-hit w-full items-start gap-3 rounded-control px-2 py-2.5 text-start",
          pressRow,
          ringInside,
        )}
        onClick={onClick}
      >
        <Icon name={icon} size={20} className={cn("mt-px", needs ? "text-warn" : "text-ink-2")} />
        {/* As wide as their words, at the page's start: Android puts Latin words at the far end of a full-width line. */}
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span className="flex max-w-full flex-wrap items-baseline gap-x-2">
            <b dir="auto" className="text-name font-semibold wrap-anywhere">
              {item.title}
            </b>
            {word ? (
              <span className={cn("text-meta", needs ? "font-semibold text-warn" : "text-muted")}>{word}</span>
            ) : null}
          </span>
          {item.text || due ? (
            <span dir="auto" className="max-w-full text-sub wrap-anywhere text-muted">
              {[item.text, due].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </span>
        <Icon name="chevronRight" size={18} className="mt-0.5 text-muted rtl:-scale-x-100" />
      </button>
    </li>
  )
}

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
      <ul aria-label={t("sum.topics")} className="m-0 mt-1 flex list-none flex-col p-0">
        {items.map((i) => (
          <TopicRow key={i.id} item={i} onClick={() => void jumpToSource(session, m.conversationId, i, toast)} />
        ))}
      </ul>
      <div className="mt-1.5 flex flex-wrap gap-2 px-2">
        {/* Only while the Bot that wrote this is the one that would answer. */}
        {askProblem(store, askedBot(m)) === null ? (
          <Button className="flex-auto" onClick={() => session.update((s) => openAskBox(s, askedBot(m)))}>
            {t("sum.askAbout")}
          </Button>
        ) : null}
        {/* In a Chat it is my own Bot, whose settings are its own. */}
        {groupId !== null ? (
          <Button className="flex-auto" onClick={() => openSheet({ _tag: "MySummaries", groupId })}>
            {t("sum.settings")}
          </Button>
        ) : null}
      </div>
    </PrivateCard>
  )
}

/** "<Owner> runs this Bot and can see what you ask it." */
export const OwnerNote = ({ name }: { name: string }) => (
  <p role="note" className="m-0 px-2 text-meta text-muted">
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
  refused = false,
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
  /** The server said no, and why: it isn't the Bot's computer. */
  refused?: boolean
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
      <div className="mt-2 flex flex-col gap-2 px-2">
        {first && seenByOwner(store, bot) ? <OwnerNote name={bot.ownerName} /> : null}
        <p
          dir="auto"
          className="m-0 rounded-control bg-[color-mix(in_srgb,var(--ink)_5%,transparent)] px-3.5 py-2.5 text-sub wrap-anywhere whitespace-pre-wrap"
        >
          {question}
        </p>
        {answer !== null ? (
          <p role="status" dir="auto" className="m-0 px-1 text-body wrap-anywhere whitespace-pre-wrap">
            {answer}
          </p>
        ) : problem !== null ? (
          <div role="alert" className="flex items-start gap-2 px-1">
            <Icon name="info" size={20} className="mt-px text-warn" />
            <p className="m-0 flex min-w-0 flex-1 flex-col">
              <b className="text-name font-semibold">{problem}</b>
              {/* Try again would ask another Bot, or nobody. */}
              <span className="text-sub text-muted">
                {cant ? askProblemWords(cant, bot.botName) : t(refused ? "sum.notSeen" : "sum.failedWhy")}
              </span>
            </p>
          </div>
        ) : (
          <p role="status" className="m-0 flex min-h-hit items-center gap-2 ps-1 text-sub text-muted">
            <Live />
            <span className="min-w-0 flex-1">{t("sum.waiting", { bot: iso(bot.botName) })}</span>
            <Button className="bg-transparent px-3 text-accent-text" onClick={onClose}>
              {t("common.cancel")}
            </Button>
          </p>
        )}
        {answer === null && problem !== null && !cant ? (
          <Button variant="main" wide onClick={onRetry}>
            {t("bs.retry")}
          </Button>
        ) : null}
        {answer !== null && sources.length > 0 ? (
          <>
            <p className="m-0 px-1 text-meta text-muted">{t("sum.from")}</p>
            <ul aria-label={t("sum.sources")} className="m-0 flex list-none flex-wrap gap-2 p-0">
              {sources.map((s) => (
                <li key={s.messageId} className="max-w-full">
                  <Button
                    className="max-w-full px-4"
                    onClick={() => void jumpToSource(session, bot.conversationId, s, toast)}
                  >
                    <span dir="auto" className="truncate">
                      {s.label}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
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
      refused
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
