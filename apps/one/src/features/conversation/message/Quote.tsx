// What a message answers, inside its bubble: a line at its start, who said it, and what.
import {
  bigStickerOf,
  blockedLine,
  directory,
  isBlockedByMe,
  isFromBlocked,
  isPromptTitle,
  messageText,
  shownText,
  type Store,
  whoOf,
} from "@nawah/client"
import type { Message, ReplyTo } from "@nawah/contracts"
import type { ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { cn, Icon, Parts, pressRow } from "../../../ui/index.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import type { MessageActions, Pane } from "./actions.ts"
import { findMessage } from "./find.ts"
import { ownerOf } from "../../bot/turn/steps.ts"

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

export const QuoteFrame = ({
  label,
  disabled,
  onClick,
  lead,
  name,
  text,
  mine = false,
  data,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  lead?: ReactNode
  name: ReactNode
  text: ReactNode
  /** In my own bubble everything takes its ink. */
  mine?: boolean
  data?: string
}) => (
  // The button lies over a plain box: Android sizes a <button> to its content, and the box takes the bubble's width.
  <div
    className="relative mt-0.75 mb-1.25 flex min-h-hit min-w-0 items-stretch overflow-hidden rounded-tight text-start text-sub leading-snug"
    style={{ alignSelf: "stretch" }}
    {...(data ? { [data]: "" } : {})}
  >
    <span aria-hidden="true" className={cn("absolute inset-0", mine ? "talk-tint-me" : "talk-tint")} />
    <span aria-hidden="true" className={cn("relative w-0.75 shrink-0", mine ? "bg-bubble-me-ink" : "bg-accent")} />
    <div className="relative flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1">
      {lead}
      <div className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className={cn("truncate font-semibold", !mine && "text-accent-text")}>
          {name}
        </span>
        {text}
      </div>
    </div>
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      className={cn("absolute inset-0 rounded-tight focus-visible:-outline-offset-2", pressRow)}
      onClick={onClick}
    />
  </div>
)

/** A page's title even if the server's excerpt is its HTML; "🐱 Sticker" for a big one. */
const quoteText = (store: Store, q: ReplyTo) => {
  if (isBlockedByMe(store, q.authorId)) return blockedLine()
  const m = findMessage(store, q.id)
  return m && (m.kind === "bot-html" || bigStickerOf(m)) ? messageText(m) : q.excerpt
}

/** The message this one answers; a press goes to it. */
export const Quote = ({
  q,
  conversationId,
  store,
  pane,
  act,
  mine,
}: {
  q: ReplyTo
  conversationId: string
  store: Store
  pane: Pane
  act: MessageActions
  mine: boolean
}) => {
  const who = whoOf(directory(store), q.authorId)
  const name = who.id === store.me?.person.id ? t("talk.you") : who.name
  return (
    <QuoteFrame
      mine={mine}
      label={t("showMessageFrom", { name: who.name })}
      disabled={q.deleted}
      onClick={() => act.showMessage(q.id, conversationId, pane)}
      name={name}
      text={
        <span dir="auto" className={cn("line-clamp-2 wrap-anywhere", q.deleted && "italic")}>
          {q.deleted ? t("message.deleted") : oneLine(quoteText(store, q))}
        </span>
      }
    />
  )
}

/** On a Thread's reply that was also sent to the chat: which Thread, and the way into it. */
export const ThreadQuote = ({
  rootId,
  store,
  act,
  mine,
}: {
  rootId: string
  store: Store
  act: MessageActions
  mine: boolean
}) => {
  const root = findMessage(store, rootId)
  const text = root
    ? root.deletedAt !== null
      ? t("message.deleted")
      : ((isPromptTitle(root) ? null : root.threadTitle) ?? oneLine(shownText(store, root)))
    : ""
  return (
    <QuoteFrame
      data="data-thread-quote"
      mine={mine}
      label={`${t("message.repliedInThread")}: ${text}`}
      onClick={() => act.openThread(rootId)}
      lead={<Icon name="thread" size={18} />}
      name={t("message.repliedInThread")}
      text={
        <span dir="auto" className="truncate">
          {text}
        </span>
      }
    />
  )
}

/** The server's words on a card that hasn't been answered. */
const ASKING = new Set(["Needs approval", "Asks a question"])

/** The bubble's last line: who answered in its Thread and how many times; a press opens it. */
export const Replies = ({ m, store, mine, act }: { m: Message; store: Store; mine: boolean; act: MessageActions }) => {
  const dir = directory(store)
  const loaded = store.threads[m.id] ?? []
  const people = [
    ...new Set(
      loaded.filter((r) => r.kind !== "bot-step" && !isFromBlocked(store, r)).map((r) => r.authorId as string),
    ),
  ].slice(0, 3)
  // An Approval in there waits (C15): for me, or for the Bot's owner, whose name is then said.
  // Its card's words say it still asks: only the Bot's owner can read the Approval behind them.
  const card = loaded.find((r) => r.kind === "approval" && ASKING.has(r.body))
  const waits = card !== undefined || store.botThreads[m.id] === "needs-you"
  const by = card ? ownerOf(store, card.authorId) : null
  const count = t("replies.count", { count: m.replyCount })
  const title = m.threadTitle && !isPromptTitle(m) ? m.threadTitle : null
  const asking = by && !by.mine ? t("turn.waitsOwner", { owner: by.owner }) : t("talk.waitsForOk")
  const words = waits ? asking : [count, title].filter(Boolean).join(" · ")
  return (
    <button
      type="button"
      data-replies=""
      className={cn(
        "relative -mx-3.25 mt-1.75 -mb-1.75 flex min-h-hit min-w-48 items-center gap-2 rounded-b-bubble px-3.25 text-start text-sub font-semibold focus-visible:-outline-offset-4",
        pressRow,
        waits ? "text-warn" : !mine && "text-accent-text",
      )}
      style={{ alignSelf: "stretch" }}
      onClick={() => act.openThread(m.id)}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-current opacity-15" />
      {waits ? (
        <Icon name="shield" size={18} />
      ) : people.length > 0 ? (
        <span aria-hidden="true" className="flex">
          {people.map((id, i) => (
            <span key={id} className={i > 0 ? "-ms-1.5" : undefined}>
              <WhoAvatar who={whoOf(dir, id)} size={24} />
            </span>
          ))}
        </span>
      ) : (
        <Icon name="thread" size={18} />
      )}
      <Parts text={words} dir="auto" className="min-w-0 flex-1" />
      {waits ? <span className="sr-only">, {count}</span> : null}
      <Icon name="chevronRight" size={18} className="rtl:-scale-x-100" />
    </button>
  )
}
