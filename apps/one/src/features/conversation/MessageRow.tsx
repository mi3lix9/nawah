// Port of the message parts of apps/web/src/features/conversation/view.ts, markdown.ts and features/bot/{view,page}.ts.
// Contract: one message (bubble, body, reactions, receipts, Bot steps/todos/approval, menus). Used by the conversation
// and thread screens.
import { RequestNotice } from "../bot/access.tsx"
import {
  canIn,
  isFromBlocked,
  isInternal,
  isMessagePinned,
  groupMentionHandles,
  rolesOf,
  bodyWords,
  bigStickerOf,
  packLinkIn,
  templateLinkIn,
  botDot,
  channelOfConversation,
  deletedGone,
  directory,
  latestReadFaces,
  messageReceipt,
  parseMarkdown,
  QUICK_REACTIONS,
  reactedWith,
  sameDay,
  sameId,
  selectable,
  type Store,
  timeLabel,
  type Who,
  whoOf,
  groupMentionNames,
} from "@nawah/client"
import { GROUP_EVENT_REF, type Message } from "@nawah/contracts"
import { nameColor } from "@nawah/ui/theme"
import { roomHref } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useSessionState } from "../../session/provider.tsx"
import { appOrigin } from "../group/origin"
import { useRef } from "react"
import { BotBadge, cn, frosted, Icon } from "../../ui/index.ts"
import { hasTags, internalStyle, MessageTags } from "../agents/MessageTags.tsx"
import { AutomationPill, isAutomationPill } from "../agents/AutomationPill.tsx"
import { ApprovalCard } from "../bot/turn/Approval.tsx"
import { PageCard } from "../bot/message/PageCard.tsx"
import { TurnEnd, TurnStatus, TurnText } from "../bot/turn/Turn.tsx"
import { type MessageActions, useMessageActions } from "./message/actions.ts"
import { Markdown, type Mentioned, mentionedHandles } from "./message/Markdown.tsx"
import { MessageContent } from "./message/Content.tsx"
import { GroupNotice, groupEventOf } from "./message/GroupNotice.tsx"
import { MessageMenu } from "./message/MessageMenu.tsx"
import { CheckCircle } from "./select.tsx"
import {
  bubbleClass,
  EditForm,
  ForwardedFrom,
  Meta,
  NewConversationDivider,
  Quote,
  Reactions,
  Replies,
  SenderButton,
  ThreadQuote,
  UnreadDivider,
  WhoAvatar,
} from "./message/parts.tsx"
import { StoryQuote } from "../stories/StoryQuote.tsx"
import { TemplateCard } from "../new/TemplateCard.tsx"
import { PackCard } from "../stickers/PackSheet.tsx"
import { BigSticker } from "../stickers/Sticker.tsx"
import { useSwipeReply } from "./SwipeReply"
import { LinkCard } from "./message/LinkCard.tsx"

export interface MessageRowProps {
  readonly message: Message
  readonly conversationId: string
  /** "main": the conversation's flow (shows the replies row); "thread": inside a thread; "root": a thread's root. */
  readonly context: "main" | "thread" | "root"
  /** The previous message in the list, for grouping (same sender within a few minutes, same day). */
  readonly previous: Message | null
  /** The next message in the list: the last of a run gets the avatar and the bubble's tail. Omitted: every row is last. */
  readonly next?: Message | null
  /** An automation run's line, when this is what it posted, shown in the chat itself: the way to its Thread. */
  readonly run?: Message
  /** "N new messages" above this row (after its day divider); it also starts a new run. */
  readonly unread?: number | null
}

/** `b` continues `a`'s run: same author, same day, within 5 minutes, plain messages. */
const runs = (a: Message, b: Message) =>
  a.authorId === b.authorId &&
  sameDay(a.createdAt, b.createdAt) &&
  b.createdAt - a.createdAt < 5 * 60_000 &&
  a.kind === "text" &&
  b.kind === "text"

/** The Rooms of a Group I can see, as `@name` links. */
const groupRooms = (store: Store, groupId: string) => store.groups[groupId]?.rooms.map((r) => r.room) ?? []

/** The Group names a room's message may mention (none in a Chat), for `parseMarkdown`: then its Rooms' names. */
const bodyNames = (store: Store, m: { readonly conversationId: string }): ReadonlyArray<string> => {
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  return groupId
    ? [...groupMentionNames(rolesOf(store, groupId)), ...groupRooms(store, groupId).map((r) => r.name)]
    : []
}

/**
 * Handles to highlight: people and Bots the server resolved, then @everyone, @room and the Group's roles, then its
 * Rooms (a name that is also a role or a mentioned handle stays that).
 */
const bodyMentions = (store: Store, m: Message): Mentioned => {
  const people = mentionedHandles(m.body, m.mentions)
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  if (!groupId || !m.body.includes("@")) return people
  for (const h of groupMentionHandles(m.body, rolesOf(store, groupId))) if (!people.has(h)) people.set(h, null)
  for (const r of groupRooms(store, groupId)) {
    const h = r.name.toLowerCase()
    if (!people.has(h)) people.set(h, { room: r.name, href: roomHref(groupId, r.id) })
  }
  return people
}

/** A `#tag` searches this chat for it, as Telegram does. */
const searchTag = (conversationId: string) => (tag: string) =>
  setUi({ search: { conversationId, query: `#${tag}`, results: null, open: true } })

/** Steps show folded inside their reply, gone deletions not at all. */
export const shownInList = (m: Message) => m.kind !== "bot-step" && !deletedGone(m)

/** Whether Body draws a text bubble, which then holds the reactions and the replies footer. */
const inBubble = (m: Message, editing: boolean) =>
  m.deletedAt === null && !editing && !(m.kind === "approval" && m.ref) && m.kind !== "bot-html"

/** The first line inside the first bubble of a run in a Room: the sender in their own color, and a role tag. */
const SenderLine = ({ m, who, store, act }: { m: Message; who: Who; store: Store; act: MessageActions }) => {
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  const role = groupId ? store.groups[groupId]?.members.find((r) => sameId(r.memberId, m.authorId))?.role : undefined
  return (
    <div
      data-sender=""
      dir="auto"
      className="-mb-1 flex min-w-0 items-center gap-2 text-[13px] leading-5 font-semibold max-md:text-[14.5px] max-md:leading-6"
    >
      <span className="truncate" style={who.bot ? undefined : { color: nameColor(who.color) }}>
        <SenderButton who={who} act={act} className={cn("truncate hover:underline", who.bot && "text-[var(--bot)]")}>
          {who.name}
        </SenderButton>
      </span>
      {who.bot ? (
        <span className="ms-auto flex">
          <BotBadge />
        </span>
      ) : role && role !== "member" ? (
        <span className="ms-auto ps-2 text-xs font-normal text-[var(--muted)]">{t(`role.${role}`)}</span>
      ) : null}
    </div>
  )
}

/** A message from someone I blocked, folded (Telegram): one quiet line and Show. */
const BlockedRow = ({ id }: { id: string }) => (
  <li data-message-id={id} data-blocked="" className="flex justify-center px-4 py-1">
    <span className="inline-flex items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--bg)_85%,transparent)] px-3 py-1 text-xs text-[var(--muted)] shadow-xs backdrop-blur-sm">
      <Icon name="ban" size={13} />
      {t("blocked.message")}
      <button
        type="button"
        className="font-medium text-[var(--accent)] hover:underline"
        onClick={() => setUi((u) => ({ shownBlocked: [...u.shownBlocked, id] }))}
      >
        {t("blocked.show")}
      </button>
    </span>
  </li>
)

/** The web: a mouse and a browser. Native has the long press; double click and hover don't exist there. */
const web = process.env.ONE_PLATFORM === "web"

/**
 * Telegram desktop: resting the mouse on a message shows a small reaction button beside it; resting on that opens the
 * quick reactions over it. One click reacts, or takes my reaction back. Mouse only: touch has the long press, and the
 * menu (right click, Shift+F10) has the same reactions for the keyboard and screen readers.
 * The bar sits over the button and grows toward the bubble, but never past the column's start, so it stays on screen.
 */
const HoverReact = ({ m, store, mine, act }: { m: Message; store: Store; mine: boolean; act: MessageActions }) => (
  <>
    <button
      type="button"
      aria-hidden="true"
      tabIndex={-1}
      data-hover-react=""
      className={cn(
        // On the side facing the middle: after others' bubbles, before mine.
        mine ? "end-[calc(100%+6px)]" : "start-[calc(100%+6px)]",
        "peer/react pointer-events-none absolute bottom-0 z-10 flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-2)] opacity-0 transition-opacity duration-100 group-hover:pointer-events-auto group-hover:opacity-100 hover:text-[var(--ink)] [@media(pointer:coarse)]:hidden",
        frosted,
      )}
    >
      <Icon name="smile" size={16} />
    </button>
    <div
      role="group"
      aria-label={t("quickReactions")}
      aria-hidden="true"
      data-quick-reactions=""
      className="pointer-events-none absolute bottom-7 z-20 w-max translate-y-1 pb-1 opacity-0 transition-[opacity,translate] duration-150 peer-hover/react:pointer-events-auto peer-hover/react:translate-y-0 peer-hover/react:opacity-100 hover:pointer-events-auto hover:translate-y-0 hover:opacity-100 [@media(pointer:coarse)]:hidden"
      // 100% is the column; the bar is 7 × 36px + its padding and gaps (272px); 34px reaches the button's far edge.
      style={{ [mine ? "insetInlineEnd" : "insetInlineStart"]: "max(0px, calc(100% + 34px - 272px))" }}
    >
      <div className={cn("flex items-center gap-0.5 rounded-full p-1", frosted)}>
        {QUICK_REACTIONS.map((e) => {
          const on = reactedWith(store, m, e)
          return (
            <button
              key={e}
              type="button"
              tabIndex={-1}
              aria-label={t("body.react", { emoji: e })}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full text-xl outline-none transition-transform duration-100 hover:scale-115 hover:bg-[var(--hover)]",
                on && "bg-[var(--selected)]",
              )}
              onClick={() => act.react(m.id, e, !on)}
            >
              {e}
            </button>
          )
        })}
      </div>
    </div>
  </>
)

export const MessageRow = (p: MessageRowProps) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const { server } = useAuth()
  // Where this server's links point; the demo's samples link anywhere.
  const packServers = server?.kind === "real" ? [server.url, appOrigin()] : null
  const m = p.message
  const editingNow = useUi((u) => (u.editing?.messageId === m.id ? u.editing : null))
  const editingBody = editingNow?.body ?? null
  const threadRootId = useUi((u) => u.threadRootId)
  const selecting = useUi((u) => u.selecting)
  const revealed = useUi((u) => u.shownBlocked.includes(m.id))
  // The pointer that pressed last: a double click replies, a double tap reacts.
  const pointer = useRef("")
  /** A run's post is answered in its Thread, so that opens first. */
  const reply = () => {
    if (p.run) act.openThread(p.run.id)
    act.reply(m, p.context !== "main")
  }
  // Native: swipe toward the start to reply, further for more. Hooks first: rows below return early for notices.
  const swipe = useSwipeReply(
    m.deletedAt === null && selecting === null && editingBody === null && m.kind !== "approval",
    [
      { icon: "reply", label: t("body.reply"), run: () => reply() },
      ...(selectable(m) ? [{ icon: "send" as const, label: t("select.forward"), run: () => act.forward([m.id]) }] : []),
      ...(m.body !== "" ? [{ icon: "copy" as const, label: t("ctx.copyText"), run: () => void act.copy(m.body) }] : []),
      ...(selectable(m) && !p.run
        ? [
            {
              icon: "check" as const,
              label: t("select.select"),
              run: () => act.select(m, p.context !== "main" ? "thread" : "main"),
            },
          ]
        : []),
    ],
    // A double tap reacts with the first quick reaction (again: takes it back), as on the web's touch screens.
    canIn(store, m.conversationId, "React")
      ? () => act.react(m.id, QUICK_REACTIONS[0], !reactedWith(store, m, QUICK_REACTIONS[0]))
      : undefined,
  )
  if (!shownInList(m)) return null
  if (isFromBlocked(store, m) && !revealed) return <BlockedRow id={m.id} />
  const inThread = p.context !== "main"
  const pane = inThread ? "thread" : "main"
  const prev = p.previous
  const unread = p.unread ? <UnreadDivider count={p.unread} /> : null
  // A "single" Bot chat started over here.
  if (m.kind === "system" && m.ref === "new-conversation")
    return (
      <>
        {unread}
        <NewConversationDivider />
      </>
    )
  // Someone asked to use a Bot: a compact system row.
  if (m.kind === "bot-request")
    return (
      <>
        {unread}
        <RequestNotice message={m} />
      </>
    )
  // An automation ran here (its reply threads under it), or ran and stayed quiet.
  if (isAutomationPill(m))
    return (
      <>
        {unread}
        <AutomationPill
          m={m}
          post={
            p.context === "main"
              ? (reply) => (
                  <MessageRow
                    message={reply}
                    conversationId={p.conversationId}
                    context="thread"
                    previous={null}
                    run={m}
                  />
                )
              : null
          }
        />
      </>
    )
  // A Group notice: a pill, or nothing for a kind this app doesn't know yet.
  if (m.kind === "system" && m.ref === GROUP_EVENT_REF) {
    const event = groupEventOf(m)
    return event ? (
      <>
        {unread}
        <GroupNotice message={m} event={event} act={act} />
      </>
    ) : null
  }
  const grouped = prev !== null && !p.unread && runs(prev, m)
  const last = !p.next || !runs(m, p.next)

  const dir = directory(store)
  const who = whoOf(dir, m.authorId)
  const bot = store.bots.find((b) => sameId(b.bot.id, m.authorId))
  const mine = sameId(m.authorId, store.me?.person.id)
  // A channel's comments name their authors like a room's messages do.
  const channel = channelOfConversation(store, m.conversationId) !== null
  const room = store.conversations[m.conversationId]?.conversation.kind === "room" || channel
  const faces = inThread || !room || channel ? null : latestReadFaces(store, m.conversationId)
  const editing = editingBody !== null
  // Every bubble carries its own time and edited mark (mine, in the main flow, the checks too).
  const meta = (
    <Meta
      store={store}
      time={timeLabel(m.createdAt)}
      state={mine && !inThread ? messageReceipt(store, m.conversationId, m) : null}
      room={mine && room && !inThread}
      faces={mine && faces?.messageId === m.id ? faces : null}
      edited={m.editedAt !== null}
      pinned={isMessagePinned(store, m)}
      receipt={mine}
      className="ms-auto"
    />
  )
  // Names and avatars only where there are several others: a Room (and its threads), never a 1:1 or Bot chat.
  const named = room && !mine
  const bubbled = inBubble(m, editing)
  const big = m.kind === "text" ? bigStickerOf(m) : null
  // Selecting in this flow: no menu, and a click anywhere on the row picks it (Telegram).
  const selectingHere = selecting?.pane === pane ? selecting : null
  const pickable = selectingHere !== null && selectable(m)
  const picked = pickable && selectingHere.ids.includes(m.id)
  const current = !inThread && threadRootId === m.id

  /** A Bot's turn keeps one width from its first line to its last word. */
  const turn = m.kind === "bot-reply" && m.deletedAt === null && !big

  const wide = turn || (m.deletedAt === null && (m.kind === "approval" || m.kind === "bot-html"))

  const body = (() => {
    if (m.deletedAt !== null)
      return (
        <p className="rounded-xl border border-[var(--rule)] px-3 py-1.5 text-sm text-[var(--muted)] italic">
          {t("message.deleted")}
        </p>
      )
    if (editingNow) return <EditForm body={editingNow.body} picks={editingNow.picks} store={store} act={act} />
    if (m.kind === "approval" && m.ref) return <ApprovalCard m={m} store={store} />
    if (m.kind === "bot-html") return <PageCard m={m} act={act} />
    const reactions = <Reactions m={m} store={store} act={act} inMine={mine} />
    // One sticker alone: big, without a bubble; its time and reactions are chips under it.
    if (big) {
      const internal = isInternal(m)
      return (
        <div
          data-sticker-message=""
          className={cn("flex max-w-full flex-col gap-1", mine ? "items-end" : "items-start")}
        >
          {(named && !grouped) ||
          hasTags(m) ||
          m.forwardedFrom ||
          m.replyTo ||
          (m.alsoSentToRoom && m.threadRootId && !inThread) ? (
            <div
              dir="auto"
              data-internal={internal ? "" : undefined}
              className={cn(bubbleClass(mine, false), "max-w-72 gap-2")}
              style={internal ? internalStyle : undefined}
            >
              {named && !grouped ? <SenderLine m={m} who={who} store={store} act={act} /> : null}
              <MessageTags m={m} store={store} />
              {m.forwardedFrom ? <ForwardedFrom who={whoOf(dir, m.forwardedFrom)} act={act} /> : null}
              {m.alsoSentToRoom && m.threadRootId && !inThread ? (
                <ThreadQuote rootId={m.threadRootId} store={store} act={act} />
              ) : null}
              {m.replyTo ? <Quote q={m.replyTo} store={store} pane={pane} act={act} mine={mine} /> : null}
            </div>
          ) : null}
          <BigSticker sticker={big} onOpen={() => act.openSticker(big)} />
          <div
            data-meta-row=""
            className={cn(
              "flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-2xl px-2 py-0.5",
              mine ? "bubble-me" : "bg-[var(--surface-2)] text-[var(--ink)]",
            )}
            style={internal ? internalStyle : undefined}
          >
            {reactions}
            {meta}
          </div>
          {m.replyCount > 0 && p.context === "main" ? (
            <div className={cn("rounded-xl px-3 pb-1.5", mine ? "bubble-me" : "bg-[var(--surface-2)]")}>
              <Replies m={m} mine={mine} act={act} />
            </div>
          ) : null}
        </div>
      )
    }
    const drawBlocks = (blocks: ReturnType<typeof parseMarkdown>) => (
      <Markdown
        blocks={blocks}
        stickers={m.stickers}
        onSticker={act.openSticker}
        mentioned={bodyMentions(store, m)}
        onHashtag={searchTag(m.conversationId)}
      />
    )
    // Message text is the one thing in a chat you can select (with a mouse; touch long-presses for the menu).
    // A content message's body is its caption, under the content; it may be empty.
    const text =
      m.body === "" && (m.content || m.story) ? (
        <span className="flex-1" />
      ) : (
        <div
          className={cn(
            "flex max-w-full min-w-0 flex-col gap-1.5 [@media(pointer:fine)]:select-text",
            turn && "w-full",
          )}
        >
          {turn ? (
            <>
              <TurnText m={m} names={bodyNames(store, m)} draw={drawBlocks} />
              <TurnEnd m={m} store={store} />
            </>
          ) : (
            drawBlocks(parseMarkdown(bodyWords(m), bodyNames(store, m), m.stickers))
          )}
        </div>
      )
    // The link preview goes under the text, so the time drops to its own line below the card.
    // The link of a pack or a Bot template on this server shows that instead.
    const packId = m.content ? null : packLinkIn(m.body, packServers)
    const preview = m.linkPreview && !m.content ? <LinkCard preview={m.linkPreview} mine={mine} /> : null
    const templateId = m.content || packId ? null : templateLinkIn(m.body, packServers)
    const card = packId ? (
      <PackCard key={packId} packId={packId} otherwise={preview} />
    ) : templateId ? (
      <TemplateCard key={templateId} id={templateId} otherwise={preview} />
    ) : (
      preview
    )
    // The time sits on the text's last line when it fits, else under it (flex-wrap); with reactions, beside them.
    return (
      <div
        data-bubble=""
        data-internal={isInternal(m) ? "" : undefined}
        dir="auto"
        className={cn(bubbleClass(mine, last), turn && "w-full")}
        style={isInternal(m) ? internalStyle : undefined}
      >
        {named && !grouped ? <SenderLine m={m} who={who} store={store} act={act} /> : null}
        <MessageTags m={m} store={store} />
        {m.forwardedFrom ? <ForwardedFrom who={whoOf(dir, m.forwardedFrom)} act={act} /> : null}
        {m.alsoSentToRoom && m.threadRootId && !inThread ? (
          <ThreadQuote rootId={m.threadRootId} store={store} act={act} />
        ) : null}
        {m.story ? <StoryQuote quote={m.story} store={store} mine={mine} /> : null}
        {m.replyTo ? <Quote q={m.replyTo} store={store} pane={pane} act={act} mine={mine} /> : null}
        {turn ? <TurnStatus m={m} store={store} /> : null}
        {m.content ? <MessageContent m={m} content={m.content} act={act} mine={mine} /> : null}
        {m.reactions.length > 0 || card ? (
          <>
            {text}
            {card}
            <div data-meta-row="" className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
              {m.reactions.length > 0 ? reactions : null}
              {meta}
            </div>
          </>
        ) : (
          <div data-meta-row="" className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
            {text}
            {meta}
          </div>
        )}
        {p.run ? <Replies m={p.run} mine={mine} act={act} /> : null}
        {m.kind !== "bot-reply" && m.replyCount > 0 && p.context === "main" ? (
          <Replies m={m} mine={mine} act={act} />
        ) : null}
      </div>
    )
  })()

  const columnClass = cn(
    // A long press opens the menu (Copy text is in it), so a touch screen doesn't select the text too.
    "relative flex max-w-[min(85%,42rem)] min-w-0 flex-col rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-[var(--accent)] [@media(pointer:coarse)]:select-none",
    mine ? "items-end" : "items-start",
    wide && "w-full max-w-160",
  )
  const menu = m.deletedAt === null && m.kind !== "approval" && selectingHere === null && !editing
  const column = (
    <>
      {/* Only rows with no bubble (cards, deleted, editing) keep the name and time above. */}
      {grouped || bubbled || (mine && m.deletedAt === null) || (wide && !named) ? null : (
        <div className="flex items-baseline gap-2 px-1 pb-0.5">
          {named ? (
            <SenderButton
              who={who}
              act={act}
              dir="auto"
              className={cn("text-[13px] font-semibold hover:underline", who.bot && "text-[var(--bot)]")}
            >
              {who.name}
            </SenderButton>
          ) : null}
          {named && who.bot ? <BotBadge /> : null}
          <time className="text-xs text-[var(--muted)]">{timeLabel(m.createdAt)}</time>
        </div>
      )}
      {body}
      {bubbled ? null : <Reactions m={m} store={store} act={act} />}
      {m.kind !== "bot-reply" && m.replyCount > 0 && p.context === "main" && !bubbled ? (
        <div className="mt-1 rounded-xl bg-[var(--surface-2)] px-3 pb-1.5">
          <Replies m={m} mine={false} act={act} />
        </div>
      ) : null}
      {web && menu && canIn(store, m.conversationId, "React") ? (
        <HoverReact m={m} store={store} mine={mine} act={act} />
      ) : null}
    </>
  )

  return (
    <>
      {unread}
      <li
        aria-label={`${who.name}, ${timeLabel(m.createdAt)}`}
        aria-current={current ? "true" : undefined}
        aria-selected={pickable ? picked : undefined}
        data-side={mine ? "me" : "other"}
        // Its own row is in the Thread: a jump to the message goes there.
        data-message-id={p.run ? undefined : m.id}
        ref={swipe.ref}
        motion={swipe.motion}
        className={cn(
          "group relative flex gap-2 px-4",
          swipe.raised && "z-20",
          mine && "flex-row-reverse",
          grouped ? "py-0.5" : "pt-2.5 pb-0.5",
          current && "bg-[var(--selected)]",
          selectingHere && "ps-12 transition-[padding,background-color] duration-150",
          pickable && "cursor-pointer select-none [&>*:not([data-check])]:pointer-events-none",
          picked && "bg-[var(--selected)]",
        )}
        onClick={
          pickable
            ? (e) => {
                // A click inside a portal (the menu's Select) bubbles here through React too: only the row's own count.
                const row = e.currentTarget as unknown as { contains?: (n: unknown) => boolean }
                if (!row.contains || row.contains(e.target)) act.toggleSelected(m.id)
              }
            : undefined
        }
      >
        {swipe.arrow}
        {pickable ? <CheckCircle on={picked} /> : null}
        {/* Telegram: the avatar sits beside the run's last bubble, at its bottom. */}
        {named ? (
          <div data-avatar-slot="" className="w-8 shrink-0 self-end">
            {last ? (
              <SenderButton who={who} act={act} className="block rounded-full">
                <WhoAvatar who={who} size={32} dot={bot ? botDot(store, bot) : null} />
              </SenderButton>
            ) : null}
          </div>
        ) : null}
        {menu ? (
          // The menu's trigger box is the row's flex item, so it is the column (a wrapper around it would let the
          // column's % width limit resolve against its own text).
          <MessageMenu m={m} store={store} pane={pane} mine={mine} act={act} className={columnClass}>
            {web ? (
              <div
                className={cn("flex w-full min-w-0 flex-col", mine ? "items-end" : "items-start")}
                onPointerDown={(e) => {
                  pointer.current = e.pointerType
                }}
                // Telegram desktop: a double click replies; a double tap on a touch screen reacts with the first quick one.
                onDoubleClick={() => {
                  if (pointer.current === "touch") {
                    if (!canIn(store, m.conversationId, "React")) return
                    return act.react(m.id, QUICK_REACTIONS[0], !reactedWith(store, m, QUICK_REACTIONS[0]))
                  }
                  reply()
                }}
              >
                {column}
              </div>
            ) : (
              column
            )}
          </MessageMenu>
        ) : (
          <div className={columnClass}>{column}</div>
        )}
      </li>
    </>
  )
}
