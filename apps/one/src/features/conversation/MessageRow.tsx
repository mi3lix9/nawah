// One message: its bubble with everything in it, who wrote it, and the ways to answer it. In a chat, a Room and a Thread.
import { ConsentNotice, isConsentNotice } from "../consent/Notices.tsx"
import {
  bigStickerOf,
  bodyWords,
  botDot,
  canIn,
  channelOfConversation,
  directory,
  growingMarkdown,
  groupMentionHandles,
  groupMentionNames,
  covered,
  isCovered,
  isFromBlocked,
  shownReactions,
  isInternal,
  isMessagePinned,
  messageReceipt,
  messageText,
  packLinkIn,
  QUICK_REACTIONS,
  reactedWith,
  rolesOf,
  sameDay,
  sameId,
  selectable,
  type Store,
  templateLinkIn,
  timeLabel,
  whoOf,
} from "@nawah/client"
import { GROUP_EVENT_REF, type Message } from "@nawah/contracts"
import { memo, type ReactNode, use, useCallback, useEffect, useRef, useState } from "react"
import { roomHref } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useLiveMessage, useSessionState } from "../../session/provider.tsx"
import { readFaces } from "../../session/rowParts.ts"
import { cn, Icon, type IconName, press } from "../../ui/index.ts"
import { OWN_VIEW } from "../../ui/outOfReach.ts"
import { Tick } from "../../ui/Check.tsx"
import { AutomationPill, isAutomationPill } from "../agents/AutomationPill.tsx"
import { hasTags, internalStyle, MessageTags } from "../agents/MessageTags.tsx"
import { RequestNotice } from "../bot/access.tsx"
import { PageCard } from "../bot/message/PageCard.tsx"
import { HeldCard } from "../bot/turn/Held.tsx"
import { TurnEnd, TurnStatus, TurnText } from "../bot/turn/Turn.tsx"
import { waitedRow } from "../bot/turn/Waiting.tsx"
import { appOrigin } from "../group/origin"
import { TemplateCard } from "../new/TemplateCard.tsx"
import { WhoAvatar } from "../shell/avatars.tsx"
import { openFindIn } from "../shell/findState.ts"
import { PackCard } from "../stickers/PackSheet.tsx"
import { BigSticker } from "../stickers/Sticker.tsx"
import { StoryQuote } from "../stories/StoryQuote.tsx"
import { type MessageActions, openPack, type Pane, useMessageActions } from "./message/actions.ts"
import { bubbleClass } from "./message/bubble.ts"
import { BubbleWords, isLong } from "./message/BubbleWords.tsx"
import { MessageContent } from "./message/Content.tsx"
import { GroupNotice, groupEventOf } from "./message/GroupNotice.tsx"
import { CoveredMedia } from "./message/Covered.tsx"
import { BlockedLine, NewConversationLine } from "./message/lines.tsx"
import { LinkCard } from "./message/LinkCard.tsx"
import { Markdown, type Mentioned, mentionedHandles } from "./message/Markdown.tsx"
import { MessageMenu } from "./message/MessageMenu.tsx"
import { Meta } from "./message/Meta.tsx"
import { cardOf } from "../bot/turn/steps.ts"
import { Glance } from "./message/glance.ts"
import { Quote, Replies, ThreadQuote } from "./message/Quote.tsx"
import { reach, reachName } from "./message/reach.ts"
import { Reactions } from "./message/Reactions.tsx"
import { SenderButton, SenderLine } from "./message/Sender.tsx"
import { setTabStop, useTabStop } from "./message/tabStop.ts"
import { useArrival } from "./message/useArrival.ts"
import { useSwipe } from "./message/useSwipe.tsx"
import { sentAs } from "./composer/send.ts"
import { useFlashed } from "./reveal.ts"

export interface MessageRowProps {
  readonly message: Message
  readonly conversationId: string
  /** "main": the conversation's flow; "thread": inside a Thread; "root": a Thread's first message. */
  readonly context: "main" | "thread" | "root"
  /** The message right above and right below with nothing between them, for a run's corners, name and photo. */
  readonly previous: Message | null
  readonly next?: Message | null
  /** The last message here: its buttons always show. */
  readonly newest?: boolean
  /** An automation's line, when this is what it posted, shown in the chat itself: the way to its Thread. */
  readonly run?: Message
}

const web = process.env.ONE_PLATFORM === "web"
const android = process.env.ONE_PLATFORM === "android"

/** `b` continues `a`'s run: the same person, the same day, within 5 minutes, plain messages. */
export const runs = (a: Message, b: Pick<Message, "authorId" | "createdAt" | "kind">) =>
  a.authorId === b.authorId &&
  sameDay(a.createdAt, b.createdAt) &&
  b.createdAt - a.createdAt < 5 * 60_000 &&
  a.kind === "text" &&
  b.kind === "text"

const groupRooms = (store: Store, groupId: string) => store.groups[groupId]?.rooms.map((r) => r.room) ?? []

/** The Group's names a message in a Room may mention, for `parseMarkdown`, then its Rooms' names. */
const bodyNames = (store: Store, m: Message): ReadonlyArray<string> => {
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

/** A `#tag` searches this chat for it. */
const searchTag = (conversationId: string) => (tag: string) => openFindIn(conversationId, `#${tag}`)

// ---- the text ------------------------------------------------------------------------------------------------------

const unfolded = new Set<string>()
/** What the words of a message are drawn with. */
const drawing = (m: Message, store: Store, act: MessageActions) => ({
  stickers: m.stickers,
  onSticker: act.openSticker,
  mentioned: bodyMentions(store, m),
  onHashtag: searchTag(m.conversationId),
})

/** The words; a long message starts folded. */
const Text = ({ m, store, meta }: { m: Message; store: Store; meta: ReactNode }) => {
  const [folded, setFolded] = useState(() => m.kind === "text" && isLong(m.body) && !unfolded.has(m.id))
  // The words of a Bot come a few at a time: what stands already is neither read nor drawn again.
  const [parse] = useState(growingMarkdown)
  const { conversationId } = m
  const onHashtag = useCallback((tag: string) => searchTag(conversationId)(tag), [conversationId])
  return (
    <BubbleWords
      body={m.body}
      blocks={parse(bodyWords(m), bodyNames(store, m), m.stickers)}
      meta={meta}
      folded={folded}
      writing={m.streaming}
      stickers={m.stickers}
      onSticker={openPack}
      mentioned={bodyMentions(store, m)}
      onHashtag={onHashtag}
      onUnfold={() => {
        unfolded.add(m.id)
        setFolded(false)
      }}
    />
  )
}

/** A Bot's turn: its words as they come, how it ended, and the small print under them. */
const TurnWords = ({ m, store, act, meta }: { m: Message; store: Store; act: MessageActions; meta: ReactNode }) => (
  <>
    <div className="flex min-w-0 flex-col gap-1.5 [@media(pointer:fine)]:select-text">
      <TurnText
        m={m}
        waits={cardOf(store, m) !== undefined}
        names={bodyNames(store, m)}
        draw={(blocks) => <Markdown blocks={blocks} {...drawing(m, store, act)} />}
      />
      <TurnEnd m={m} store={store} />
    </div>
    <span className="-mt-0.5 flex justify-end">{meta}</span>
  </>
)

// ---- the visible buttons -------------------------------------------------------------------------------------------

const PILL = "talk-pill inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-pill text-ink-2"

const Beside = ({ icon, label, onClick }: { icon: IconName; label: string; onClick: (from: unknown) => void }) => {
  const drawn = <Icon name={icon} size={19} />
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      {...(web ? { title: label } : {})}
      // 44 to press in the place of 36 and its margins: the web lays `reach` over what is around it, Android the box itself.
      className={cn(
        web
          ? cn(PILL, "relative mx-1", reach)
          : "relative inline-flex h-hit w-hit shrink-0 items-center justify-center",
        press,
      )}
      onClick={(e) => onClick(e.currentTarget)}
    >
      {web ? drawn : <span className={PILL}>{drawn}</span>}
    </button>
  )
}

// ---- the row -------------------------------------------------------------------------------------------------------

/** What stands in the list in a message's place, for the kinds that aren't somebody talking; undefined: it is a message. */
const lineOf = (p: MessageRowProps): ReactNode | undefined => {
  const m = p.message
  if (m.kind === "system" && m.ref === "new-conversation") return <NewConversationLine />
  if (isConsentNotice(m)) return <ConsentNotice message={m} />
  if (m.kind === "bot-request") return <RequestNotice message={m} />
  if (isAutomationPill(m))
    return (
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
    )
  if (m.kind === "system" && m.ref === GROUP_EVENT_REF) {
    // Nothing for a kind this app doesn't know yet.
    const event = groupEventOf(m)
    return event ? <GroupNotice message={m} event={event} /> : null
  }
  return undefined
}

/** Whether it begins its writer's run, and whether it ends it: all that a row shows of the ones next to it. */
const beginsRun = (p: MessageRowProps) => p.previous === null || !runs(p.previous, p.message)
const endsRun = (p: MessageRowProps) => !p.next || !runs(p.message, p.next)

/** Drawn again only when something of its own changes: with every message the list hands all rows out anew. */
export const MessageRow = memo(
  function MessageRow(props: MessageRowProps) {
    const p = { ...props, message: useLiveMessage(props.message) }
    const { store } = useSessionState()
    const revealed = useUi((u) => u.shownBlocked.includes(p.message.id))
    if (isFromBlocked(store, p.message) && !revealed) return <BlockedLine id={p.message.id} />
    const line = lineOf(p)
    return line === undefined ? <Talking {...p} /> : line
  },
  (a, b) =>
    a.message === b.message &&
    a.conversationId === b.conversationId &&
    a.context === b.context &&
    a.newest === b.newest &&
    a.run === b.run &&
    beginsRun(a) === beginsRun(b) &&
    endsRun(a) === endsRun(b),
)

const Talking = (p: MessageRowProps) => {
  const { store } = useSessionState()
  const hidden = isCovered(store, p.message)
  const m = hidden ? covered(p.message) : p.message
  const act = useMessageActions()
  const { server } = useAuth()
  const { narrow } = useShell()
  const selecting = useUi((u) => u.selecting)
  const editing = useUi((u) => u.editing?.messageId === m.id)
  const threadOpen = useUi((u) => u.threadRootId === m.id)
  const flashed = useFlashed(m.id)
  // A Bot's reply goes on in the row that said it starts, which is there already.
  const goesOn = m.kind === "bot-reply" && p.previous !== null && waitedRow(p.previous.id) !== undefined
  const arrival = useArrival(sentAs(m.id) ?? m.id, goesOn ? 0 : m.createdAt)

  const inThread = p.context !== "main"
  const pane: Pane = inThread ? "thread" : "main"
  const stop = useTabStop(pane, m.id)
  const who = whoOf(directory(store), m.authorId)
  const mine = sameId(m.authorId, store.me?.person.id)
  const bot = store.bots.find((b) => sameId(b.bot.id, m.authorId))
  // A channel's Comments name their authors like a Room's messages do.
  const channel = channelOfConversation(store, m.conversationId) !== null
  const room = store.conversations[m.conversationId]?.conversation.kind === "room" || channel
  // Names and photos only where there are several others.
  const named = room && !mine
  // One of somebody I blocked, opened: the ones before it may still be folded, so it says whose it is.
  const first = beginsRun(p) || isFromBlocked(store, m)
  const last = endsRun(p)
  const deleted = m.deletedAt !== null
  const card = (m.kind === "approval" && m.ref !== null) || m.kind === "bot-html"
  /** A Bot's turn keeps one width from its first line to its last word. */
  const turn = m.kind === "bot-reply" && !deleted
  const wide = (card || turn) && "w-full max-w-160"
  const big = m.kind === "text" && !deleted ? bigStickerOf(m) : null
  const bubbled = !card && !deleted && big === null

  // Choosing messages here: the whole row is a checkbox.
  const choosing =
    selecting?.pane === pane && selecting.where === (inThread ? (m.threadRootId ?? m.id) : p.conversationId)
  const pickable = choosing && selectable(m)
  const picked = pickable && selecting.ids.includes(m.id)
  // Its menu, a swipe and a double tap are for the conversation itself.
  const alive = !deleted && m.kind !== "approval" && !choosing && use(Glance) === null

  /** What an automation posted is answered in its Thread, so that opens first. */
  const reply = () => {
    if (p.run) act.openThread(p.run.id)
    act.reply(m, inThread)
  }
  const heart = () => act.react(m.id, QUICK_REACTIONS[0], !reactedWith(store, m, QUICK_REACTIONS[0]))
  // Nobody answers a Chat request before it is accepted.
  const asked = store.conversations[m.conversationId]?.conversation.request != null
  const mayReact = canIn(store, m.conversationId, "React") && !asked
  const goneItems = useUi((u) => u.goneItems)
  const content =
    m.content?._tag === "media" && goneItems.length > 0
      ? { ...m.content, items: m.content.items.filter((i) => !goneItems.includes(i.id)) }
      : m.content
  const swipe = useSwipe(alive && !editing && !asked, [
    { icon: "reply", label: t("body.reply"), run: reply },
    ...(selectable(m)
      ? [{ icon: "forward" as const, label: t("select.forward"), run: () => act.forward([m.id]) }]
      : []),
    ...(m.body !== "" ? [{ icon: "copy" as const, label: t("talk.copy"), run: () => void act.copy(m.body) }] : []),
    ...(selectable(m) && !p.run
      ? [{ icon: "check" as const, label: t("select.select"), run: () => act.select(m, pane) }]
      : []),
  ])

  const bubble = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (flashed) bubble.current?.focus?.({ preventScroll: true })
  }, [flashed])

  const meta = (
    <Meta
      time={timeLabel(m.createdAt)}
      state={mine && !inThread ? messageReceipt(store, m.conversationId, m) : null}
      edited={m.editedAt !== null}
      pinned={isMessagePinned(store, m)}
    />
  )
  const above = (
    <>
      {named && first ? <SenderLine m={m} who={who} store={store} act={act} /> : null}
      <MessageTags m={m} store={store} />
      {m.forwardedFrom ? (
        <SenderButton
          who={whoOf(directory(store), m.forwardedFrom)}
          act={act}
          className={cn("relative flex min-w-0 items-center gap-1 text-start text-meta opacity-80", reachName)}
        >
          <Icon name="forward" size={14} />
          <span className="truncate">
            {t("talk.forwarded", { name: whoOf(directory(store), m.forwardedFrom).name })}
          </span>
        </SenderButton>
      ) : null}
      {m.alsoSentToRoom && m.threadRootId && !inThread ? (
        <ThreadQuote rootId={m.threadRootId} store={store} act={act} mine={mine} />
      ) : null}
      {m.story ? <StoryQuote quote={m.story} store={store} mine={mine} /> : null}
      {m.replyTo ? (
        <Quote q={m.replyTo} conversationId={m.conversationId} store={store} pane={pane} act={act} mine={mine} />
      ) : null}
    </>
  )
  const answers = p.run ?? (m.kind !== "bot-reply" && m.replyCount > 0 && p.context === "main" ? m : null)
  const replies = answers ? <Replies m={answers} store={store} mine={mine && bubbled} act={act} /> : null

  const body = (onAdd?: (from: unknown) => void) => {
    const reactions = <Reactions m={m} store={store} act={act} onAdd={onAdd} className="mt-1.5" />
    if (deleted)
      return (
        <p className="talk-pill m-0 rounded-bubble px-3.25 py-2 text-sub text-muted italic">{t("message.deleted")}</p>
      )
    if (card)
      return (
        <div className="flex w-full min-w-0 flex-col items-start gap-1">
          {named && first ? (
            <div className="talk-pill rounded-pill px-2.5">
              <SenderLine m={m} who={who} store={store} act={act} />
            </div>
          ) : null}
          {m.kind === "approval" ? <HeldCard m={m} store={store} /> : <PageCard m={m} act={act} />}
          {reactions}
          {replies ? <div className="rounded-bubble bg-bubble px-3.25 pb-1.75">{replies}</div> : null}
        </div>
      )
    if (big)
      return (
        <div
          data-sticker-message=""
          className={cn("flex max-w-full flex-col gap-1", mine ? "items-end" : "items-start")}
        >
          {(named && first) || hasTags(m) || m.forwardedFrom || m.replyTo || (m.alsoSentToRoom && !inThread) ? (
            <div className={cn(bubbleClass(mine, true, true), "max-w-72")}>{above}</div>
          ) : null}
          <BigSticker sticker={big} onOpen={() => act.openSticker(big)} />
          <span className="talk-pill flex rounded-pill px-2.5 py-0.5 text-ink-2">{meta}</span>
          {shownReactions(store, m).length > 0 ? <div className="talk-pill rounded-bubble p-1">{reactions}</div> : null}
          {replies ? <div className="rounded-bubble bg-bubble px-3.25 pb-1.75">{replies}</div> : null}
        </div>
      )
    // The link of a pack or a Bot template on this server shows that in place of a page's preview.
    const servers = server?.kind === "real" ? [server.url, appOrigin()] : null
    const pack = m.content ? null : packLinkIn(m.body, servers)
    const template = m.content || pack ? null : templateLinkIn(m.body, servers)
    const preview = m.linkPreview && !m.content ? <LinkCard preview={m.linkPreview} mine={mine} /> : null
    const linked = pack ? (
      <PackCard key={pack} packId={pack} otherwise={preview} />
    ) : template ? (
      <TemplateCard key={template} id={template} otherwise={preview} />
    ) : (
      preview
    )
    const internal = isInternal(m)
    return (
      <div
        data-bubble=""
        data-internal={internal ? "" : undefined}
        className={cn(bubbleClass(mine, first, last), flashed && "talk-flash", turn && "w-full")}
        style={internal ? internalStyle : undefined}
      >
        {above}
        {turn ? <TurnStatus m={m} store={store} /> : null}
        {content && hidden && content._tag === "media" ? <CoveredMedia items={content.items} /> : null}
        {content && !(hidden && content._tag === "media") ? (
          <MessageContent m={m} content={content} act={act} mine={mine} />
        ) : null}
        {turn ? (
          <TurnWords m={m} store={store} act={act} meta={meta} />
        ) : m.body === "" ? (
          <span className="flex justify-end">{meta}</span>
        ) : (
          <Text m={m} store={store} meta={meta} />
        )}
        {linked ? <div className="mt-1.5 flex min-w-0 flex-col">{linked}</div> : null}
        {reactions}
        {replies}
      </div>
    )
  }

  const receipts = !inThread && mine && room && !channel ? readFaces(store, m.conversationId) : null
  const readBy =
    receipts?.messageId === m.id && !choosing ? (
      <ReadByPill store={store} m={m} memberIds={receipts.memberIds} more={receipts.more} />
    ) : null
  const said = `${mine ? t("talk.you") : who.name}: ${messageText(m)}, ${[
    timeLabel(m.createdAt),
    m.editedAt !== null ? t("message.edited") : null,
  ]
    .filter(Boolean)
    .join(", ")}`

  if (choosing)
    return (
      <div className={cn("mx-auto w-full max-w-column px-3", first ? "pt-2" : "pt-0.75")}>
        <div
          {...(pickable
            ? {
                role: "checkbox" as const,
                "aria-checked": picked,
                "aria-label": said,
                tabIndex: 0,
                onClick: () => act.toggleSelected(m.id),
                onKeyDown: (e: { key: string; preventDefault: () => void }) => {
                  if (e.key !== " " && e.key !== "Enter") return
                  e.preventDefault()
                  act.toggleSelected(m.id)
                },
              }
            : {})}
          data-message-id={m.id}
          className={cn(
            "flex min-h-hit items-center gap-2 rounded-bubble px-1",
            pickable && "cursor-pointer select-none",
            picked && "talk-picked",
          )}
        >
          <span className="flex w-7 shrink-0">{pickable ? <Tick round on={picked} /> : null}</span>
          <div inert className={cn("flex max-w-[min(78%,520px)] min-w-0 flex-col", mine && "ms-auto")}>
            {body()}
          </div>
        </div>
      </div>
    )

  const stay = p.newest === true
  // Around one bubble the boxes stretch: Android gives one that shrinks to its text the height of the text on one line,
  // and what comes after it lies below the bubble.
  const hug = "items-stretch"
  return (
    <div
      data-side={mine ? "me" : "other"}
      // Its own row is in the Thread: a jump to the message goes there.
      data-message-id={p.run ? undefined : m.id}
      className={cn("mx-auto w-full max-w-column px-3", first ? "pt-2" : "pt-0.75")}
    >
      <div
        ref={swipe.ref}
        className={cn(
          "talk-row group relative flex min-w-0 items-end",
          mine && "flex-row-reverse",
          // Room for the photo's press, which Android takes only inside the row.
          !web && named && "-ms-1.5 ps-1.5",
          swipe.still,
        )}
        motion={swipe.motion}
      >
        {swipe.mark}
        {named ? (
          // The name says the same. On iOS a button that is hidden itself is still found: what it is in hides it.
          // On a phone it is 44 to press, up and into the gaps beside it.
          <div aria-hidden="true" className={cn("shrink-0", web ? "me-2 w-8" : "-ms-1.5 -mt-3 me-0.5 w-hit", OWN_VIEW)}>
            {last ? (
              <SenderButton
                who={who}
                act={act}
                tab={false}
                className={cn("relative block", web ? cn("rounded-pill", reach) : "px-1.5 pt-3")}
              >
                <WhoAvatar who={who} size={32} dot={bot ? botDot(store, bot) : null} />
              </SenderButton>
            ) : null}
          </div>
        ) : null}
        {alive ? (
          <MessageMenu
            m={m}
            store={store}
            pane={pane}
            mine={mine}
            act={act}
            className={cn(
              "flex max-w-[min(88%,600px)] min-w-0 flex-col [@media(pointer:coarse)]:select-none",
              hug,
              wide,
            )}
            onDouble={(touch) => (touch ? mayReact && heart() : asked || reply())}
            // Android never has a pointer to show them for (app.css), and would build them for every row that scrolls in.
            beside={(open) =>
              android && !stay ? null : (
                <span
                  data-beside=""
                  // Beside a wide one of mine they stand at the window's edge: clear of the strip that takes a swipe back.
                  className={cn(
                    "flex shrink-0 self-center",
                    !web && "-my-1",
                    mine && "flex-row-reverse ps-1.5",
                    !stay && "talk-beside",
                  )}
                >
                  {asked ? null : <Beside icon="smile" label={t("talk.react")} onClick={open} />}
                  {(narrow || inThread) && !asked ? null : (
                    <Beside icon="more" label={t("body.actions")} onClick={open} />
                  )}
                </span>
              )
            }
          >
            {(open) => (
              <div
                ref={bubble}
                role="article"
                aria-label={said}
                aria-current={threadOpen && !inThread ? "true" : undefined}
                data-stop=""
                tabIndex={stop ? 0 : -1}
                className={cn(
                  "flex max-w-full min-w-0 scroll-mt-32 scroll-mb-24 flex-col rounded-bubble",
                  hug,
                  wide && "w-full",
                  arrival.still,
                )}
                style={{ transformOrigin: mine ? "100% 100%" : "0% 100%" }}
                {...arrival.data}
                motion={arrival.motion}
                onFocus={() => setTabStop(pane, m.id)}
                onKeyDown={walk}
              >
                {body(open)}
              </div>
            )}
          </MessageMenu>
        ) : (
          <div className={cn("flex max-w-[min(88%,600px)] min-w-0 flex-col", hug, wide)}>{body()}</div>
        )}
      </div>
      {readBy}
    </div>
  )
}

/** The arrow keys go from message to message. */
const walk = (e: { key: string; target: unknown; currentTarget: unknown; preventDefault: () => void }) => {
  if (e.target !== e.currentTarget || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return
  const here = e.currentTarget as HTMLElement
  const all = [...(here.closest("[role=log]")?.querySelectorAll("[data-stop]") ?? [])] as Array<HTMLElement>
  const to = all[all.indexOf(here) + (e.key === "ArrowUp" ? -1 : 1)]
  if (!to) return
  e.preventDefault()
  to.focus()
}

/** Under the last message of mine that somebody read: their photos and how many; a press says who and when. */
const ReadByPill = ({
  store,
  m,
  memberIds,
  more,
}: {
  store: Store
  m: Message
  memberIds: ReadonlyArray<string>
  more: number
}) => {
  const dir = directory(store)
  return (
    <div className="flex justify-end">
      <button
        type="button"
        data-read-by=""
        className={cn("flex min-h-hit items-center rounded-pill text-meta text-ink", press)}
        onClick={() => openSheet({ _tag: "ReadBy", messageId: m.id })}
      >
        <span className="talk-pill flex items-center gap-1.5 rounded-pill py-0.75 ps-1 pe-2.5">
          <span aria-hidden="true" className="flex">
            {memberIds.map((id, i) => (
              <span key={id} className={i > 0 ? "-ms-2" : undefined}>
                <WhoAvatar who={whoOf(dir, id)} size={22} />
              </span>
            ))}
          </span>
          {t("talk.readBy", { count: memberIds.length + more })}
        </span>
      </button>
    </div>
  )
}
