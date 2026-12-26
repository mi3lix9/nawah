// The pieces of one message row, ported from apps/web/src/features/conversation/view.ts.
import {
  bigStickerOf,
  directory,
  type latestReadFaces,
  isPromptTitle,
  messageText,
  newMessagesLabel,
  overLimit,
  type ReceiptState,
  sameId,
  type Store,
  tooLongWords,
  type Who,
  whoOf,
  canIn,
  reactionKey,
  resolveStickers,
  splitStickers,
  type StickerPicks,
  stickerLibrary,
} from "@nawah/client"
import type { Message, MessageSticker, ReplyTo } from "@nawah/contracts"
import type { ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Icon } from "../../../ui/index.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { hoverSender, leaveSender } from "../MembersPanel.tsx"
import type { MessageActions } from "./actions.ts"
import { BIG_SIZE, INLINE_SIZE, StickerPicture } from "../../stickers/Sticker.tsx"
import { nameColor, nameInk } from "@nawah/ui/theme"
import type { Picked } from "../attach/picked.ts"

/** Anyone in the member directory, as an avatar: their photo, or initials while there is none. */
export { WhoAvatar }

/** A loaded message by id, in a conversation's main flow or an open thread. */
export const findMessage = (store: Store, messageId: string): Message | undefined => {
  for (const list of [...Object.values(store.messages), ...Object.values(store.threads)]) {
    const m = list.find((x) => x.id === messageId)
    if (m) return m
  }
  return undefined
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

/** Receipt glyphs: one check (sent), two (delivered, read), a clock (not sent yet). */
const GLYPHS = {
  sent: ["M5 12.5l4 4L19 6.5"],
  delivered: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  read: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  pending: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
} as const
const RECEIPT_WORDS = {
  sent: "receipt.sent",
  delivered: "receipt.delivered",
  read: "receipt.read",
  pending: "receipt.sending",
} as const

export const Glyph = ({ state, size = 16 }: { state: keyof typeof GLYPHS; size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {GLYPHS[state].map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
)

/**
 * The time and checks in my bubble's bottom-right corner. Every box has a fixed size (in a room, the faces box too,
 * on every message), so a receipt arriving never moves anything.
 */
export const Meta = (o: {
  store: Store
  time: string | null
  state: ReceiptState | "pending" | null
  room: boolean
  faces?: ReturnType<typeof latestReadFaces>
  edited?: boolean
  /** The message is pinned in its flow: a pin mark before the time. */
  pinned?: boolean
  /** Others' bubbles: time only, no checks box. */
  receipt?: boolean
  className?: string
}) => {
  const dir = directory(o.store)
  const faces = o.faces
  const names = faces?.memberIds.map((id) => whoOf(dir, id).name) ?? []
  return (
    <span
      data-meta=""
      className={cn(
        "-mb-0.5 flex h-4 shrink-0 items-center justify-end gap-1 self-end text-[11px] leading-4 tabular-nums max-md:text-[12px]",
        o.className,
      )}
    >
      {o.room ? (
        <span
          data-faces=""
          aria-label={
            faces
              ? faces.more
                ? t("receipt.readByNamesMore", { names: names.join(", "), more: faces.more })
                : t("receipt.readByNames", { names: names.join(", ") })
              : undefined
          }
          className="flex h-4 w-12 items-center justify-end"
        >
          {faces
            ? [
                ...faces.memberIds.map((id) => (
                  <span key={id} className="-ms-1.5 rounded-full ring-1 ring-[var(--bubble-me)] first:ms-0">
                    <WhoAvatar who={whoOf(dir, id)} size={14} />
                  </span>
                )),
                faces.more > 0 ? (
                  <span key="more" className="ms-0.5 text-[10px] opacity-80">
                    +{faces.more}
                  </span>
                ) : null,
              ]
            : null}
        </span>
      ) : null}
      {o.pinned ? (
        <span data-pinned="" role="img" aria-label={t("pins.pinned")} className="inline-flex opacity-75">
          <Icon name="pin" size={11} />
        </span>
      ) : null}
      {o.edited ? <span className="opacity-70">{t("message.edited")}</span> : null}
      {o.time ? <time className="opacity-75">{o.time}</time> : null}
      {o.receipt === false ? null : (
        <span
          data-receipt={o.state ?? "none"}
          role={o.state ? "img" : undefined}
          aria-label={o.state ? t(RECEIPT_WORDS[o.state]) : undefined}
          className={cn(
            "inline-flex h-4 w-4 items-center justify-center",
            o.state === "read" ? "text-[var(--bubble-me-read)]" : "opacity-60",
          )}
        >
          {o.state ? <Glyph state={o.state} /> : null}
        </span>
      )}
    </span>
  )
}

/**
 * Inside the bubble, Telegram's: round pills with no outline, tinted with one colour that follows the theme (below).
 * Mine take a stronger tint, others a faint one; the count is the bubble's ink. The tint is its own layer with
 * an opacity, not a color-mix, so Android draws it the same.
 */
export const Reactions = ({
  m,
  store,
  act,
  inMine = false,
}: {
  m: Message
  store: Store
  act: MessageActions
  inMine?: boolean
}) =>
  m.reactions.length === 0 ? null : (
    <div className="flex flex-wrap gap-1.5 py-0.5">
      {m.reactions.map((r) => {
        const picked = r.memberIds.some((id) => sameId(id, store.me?.person.id))
        // Light: coloured, as Telegram's light theme (a grey tint of black ink reads muddy on a pale bubble).
        // Dark: the bubble's ink.
        const ink = inMine
          ? "light-dark(var(--bubble-me-read), var(--bubble-me-ink))"
          : "light-dark(var(--accent), var(--ink))"
        return (
          <button
            key={reactionKey(r)}
            type="button"
            aria-pressed={picked}
            aria-label={`${r.sticker ? `:${r.sticker.name}:` : r.emoji} ${r.memberIds.length}`}
            className="relative inline-flex h-8 items-center gap-1.5 overflow-hidden rounded-2xl border-0 ps-2.5 pe-3 text-[15px] font-semibold max-md:h-[34px] max-md:rounded-[17px]"
            style={{ color: ink }}
            // Without React a pill only shows who reacted.
            disabled={!canIn(store, m.conversationId, "React")}
            onClick={() => (r.sticker ? act.reactSticker(m.id, r.sticker, !picked) : act.react(m.id, r.emoji, !picked))}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 transition-opacity"
              style={{ backgroundColor: ink, opacity: picked ? 0.2 : 0.08 }}
            />
            {r.sticker ? (
              <span className="relative flex">
                <StickerPicture sticker={r.sticker} size={23} />
              </span>
            ) : (
              <span className="relative text-[19px] leading-none max-md:text-[21px]">{r.emoji}</span>
            )}
            <span className="relative tabular-nums">{String(r.memberIds.length)}</span>
          </button>
        )
      })}
    </div>
  )

/** The bubble's footer under a divider: "8 replies · title ›" opens the thread. */
export const Replies = ({ m, mine, act }: { m: Message; mine: boolean; act: MessageActions }) => {
  // A Bot in there waits for an OK, or for an answer.
  const waits = useSessionState().store.botThreads[m.id] === "needs-you"
  return (
    <button
      type="button"
      className="-mx-3 -mb-1.5 mt-0.5 flex min-w-48 items-center gap-2 rounded-b-xl border-t border-[color-mix(in_srgb,currentColor_15%,transparent)] px-3 py-2 text-sm font-medium hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)]"
      onClick={() => act.openThread(m.id)}
    >
      {/* The words in the bubble's ink (readable in dark on any theme), the accent on the icon only. */}
      <span className={cn("flex", !mine && "text-[var(--accent)]")}>
        <Icon name="thread" size={16} />
      </span>
      {waits ? (
        <span className="flex items-center gap-1.5 text-warn">
          <Icon name="shield" size={16} />
          {t("chat.waiting", { count: 1 })}
        </span>
      ) : (
        t("replies.count", { count: m.replyCount })
      )}
      {m.threadTitle && !isPromptTitle(m) ? (
        <span
          dir="auto"
          className={cn("max-w-64 min-w-0 truncate font-normal opacity-75", !mine && "text-[var(--ink-2)]")}
        >
          · {m.threadTitle}
        </span>
      ) : null}
      <span className="ms-auto flex rtl:-scale-x-100">
        <Icon name="chevronRight" size={16} />
      </span>
    </button>
  )
}

/** A page's title even if the server's excerpt is its HTML; "🐱 Sticker" for a big one. */
const quoteText = (store: Store, q: ReplyTo) => {
  const m = findMessage(store, q.id)
  return m && (m.kind === "bot-html" || bigStickerOf(m)) ? messageText(m) : q.excerpt
}

/**
 * A quote inside a bubble (a reply, a story reply), Telegram's: a card tinted with the quoted author's colour, a bar
 * of that colour at its start, the name in it over one line of text. Full bubble width. Drawn with real elements, not
 * `::before`, so Android draws the bar too.
 */
export const QuoteFrame = ({
  color,
  label,
  disabled,
  onClick,
  lead,
  name,
  text,
  className,
  data,
  mine = false,
}: {
  /** The author's colour (a person's hex); the bar, the tint and the name take it. */
  color: string
  /** In my own bubble: in dark mode the author's colour fades into it, so the bubble's ink takes over (Telegram). */
  mine?: boolean
  label: string
  disabled?: boolean
  onClick: () => void
  lead?: ReactNode
  name: ReactNode
  text: ReactNode
  className?: string
  data?: string
}) => {
  const light = nameInk(color, "light")
  const ink = mine ? (light ? `light-dark(${light}, currentColor)` : "currentColor") : nameColor(color)
  const tone = ink === "inherit" ? "currentColor" : ink
  return (
    // The card is a div so it stretches to the bubble's width (Android sizes a <button> to its content); a clear
    // button over it takes the tap.
    <div
      className={cn(
        "relative flex min-w-0 items-stretch self-stretch overflow-hidden rounded-lg text-start text-[13px] leading-[18px] max-md:text-[14.5px] max-md:leading-5",
        className,
      )}
      // Stretch, not a 100% width: Android resolves a percentage of a bubble that sizes to its content as "auto".
      style={{ alignSelf: "stretch" }}
      {...(data ? { [data]: "" } : {})}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ backgroundColor: tone, opacity: 0.13 }}
      />
      <span aria-hidden="true" className="relative w-[3px] shrink-0" style={{ backgroundColor: tone }} />
      <div className="relative flex min-w-0 flex-1 items-center gap-2 py-1.5 ps-2 pe-3">
        {lead}
        <div className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" className="truncate font-semibold" style={{ color: tone }}>
            {name}
          </span>
          {text}
        </div>
      </div>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        className="absolute inset-0 border-0 bg-transparent"
        onClick={onClick}
      />
    </div>
  )
}

/** The quoted message above a reply's body; it shows the original in `pane` when clicked. */
export const Quote = ({
  q,
  store,
  pane,
  act,
  mine,
}: {
  mine?: boolean
  q: ReplyTo
  store: Store
  pane: "main" | "thread"
  act: MessageActions
}) => {
  const who = whoOf(directory(store), q.authorId)
  return (
    <QuoteFrame
      mine={mine ?? false}
      color={who.color}
      label={t("showMessageFrom", { name: who.name })}
      onClick={() => act.showMessage(q.id, pane)}
      name={who.name}
      text={
        q.deleted ? (
          <span className="italic opacity-75">{t("message.deleted")}</span>
        ) : (
          <span dir="auto" className="truncate opacity-85">
            {oneLine(quoteText(store, q))}
          </span>
        )
      }
    />
  )
}

/** On a thread reply also sent to the room: its thread's root, stacked like a deck; it opens the thread. */
export const ThreadQuote = ({ rootId, store, act }: { rootId: string; store: Store; act: MessageActions }) => {
  const root = findMessage(store, rootId)
  const who = root ? whoOf(directory(store), root.authorId).name : null
  return (
    <button
      type="button"
      data-thread-quote=""
      className={cn(
        "relative mb-2 flex w-full min-w-0 flex-col rounded-md border-s-[3px] border-[var(--bot)] bg-[color-mix(in_srgb,var(--bot)_16%,transparent)] px-2 py-1 text-start text-[13px] leading-snug hover:bg-[color-mix(in_srgb,var(--bot)_24%,transparent)]",
        // Two edges under the card: a thread is many messages, a plain reply quote is one.
        "after:absolute after:inset-x-1.5 after:-bottom-1 after:h-1 after:rounded-b-md after:bg-[color-mix(in_srgb,var(--bot)_12%,transparent)]",
      )}
      onClick={() => act.openThread(rootId)}
    >
      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
        <Icon name="thread" size={14} />
        <span dir="auto" className="truncate">
          {who ? `${t("message.thread")} · ${who}` : t("message.thread")}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1 text-xs font-medium opacity-80">
          {root && root.replyCount > 0 ? t("replies.count", { count: root.replyCount }) : null}
          <span className="flex rtl:-scale-x-100">
            <Icon name="chevronRight" size={14} />
          </span>
        </span>
      </span>
      {root ? (
        root.deletedAt !== null ? (
          <span className="italic opacity-75">{t("message.deleted")}</span>
        ) : (
          <span dir="auto" className="truncate opacity-80">
            {(isPromptTitle(root) ? null : root.threadTitle) ?? oneLine(messageText(root))}
          </span>
        )
      ) : null}
    </button>
  )
}

/** A sender's photo or name in a Room: resting the mouse on it shows their card, a click opens their profile. */
export const SenderButton = ({
  who,
  act,
  className,
  children,
  dir,
}: {
  who: Who
  act: MessageActions
  className?: string
  children: ReactNode
  dir?: "auto"
}) => (
  <button
    type="button"
    dir={dir}
    aria-label={t("members.profileOf", { name: who.name })}
    data-sender-open={who.id}
    className={className}
    onClick={() => act.profile(who.id)}
    // Resting the mouse on a sender shows their card (web; touch opens the profile).
    {...(process.env.ONE_PLATFORM === "web"
      ? {
          onPointerEnter: (e: { clientX: number; clientY: number; pointerType: string }) =>
            e.pointerType === "mouse" && hoverSender(who.id, e.clientX, e.clientY),
          onPointerLeave: (e: { pointerType: string }) => e.pointerType === "mouse" && leaveSender(),
        }
      : {})}
  >
    {children}
  </button>
)

/** "Forwarded from Name" at the top of a forwarded copy; the name opens their profile. */
export const ForwardedFrom = ({ who, act }: { who: Who; act: MessageActions }) => (
  <div data-forwarded="" dir="auto" className="-mb-1 flex min-w-0 items-center gap-1 text-[13px] leading-5 opacity-80">
    <span className="shrink-0">{t("select.forwardedFrom")}</span>
    <SenderButton who={who} act={act} className="truncate font-semibold hover:underline">
      {who.name}
    </SenderButton>
  </div>
)

/** Mine at the end (right in LTR) in the accent color, others at the start; the last of a run gets a tail corner. */
export const bubbleClass = (mine: boolean, tail: boolean) =>
  cn(
    // Phone: 16.5px text, as Telegram and WhatsApp read on Android.
    "flex max-w-full min-w-0 flex-col items-stretch gap-1.5 rounded-xl px-3 py-1.5 text-[15px] leading-relaxed break-words max-md:rounded-2xl max-md:px-3.5 max-md:py-2 max-md:text-[16.5px] max-md:leading-[23px]",
    mine ? "bubble-me" : "bg-[var(--surface-2)] text-[var(--ink)]",
    // Physical corners: the bubble's own dir="auto" follows its text, the tail follows the page (the avatar's side).
    tail &&
      (mine
        ? "rounded-br-[5px] rtl:rounded-br-xl rtl:rounded-bl-[5px]"
        : "rounded-bl-[5px] rtl:rounded-bl-xl rtl:rounded-br-[5px]"),
  )

/** Says how far over the limit `text` is, or nothing. */
export const TooLong = ({ text }: { text: string }) =>
  overLimit(text) ? (
    <p role="alert" className="px-1 text-sm text-[var(--danger)]">
      {tooLongWords(text)}
    </p>
  ) : null

/** My message, edited in place: Enter saves, Shift+Enter is a new line. Its stickers are `:name:` while it is edited. */
export const EditForm = ({
  body,
  picks,
  store,
  act,
}: {
  body: string
  picks: StickerPicks
  store: Store
  act: MessageActions
}) => {
  const sent = resolveStickers(body, picks, stickerLibrary(store))
  return (
    <form
      className="mt-1 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        act.saveEdit()
      }}
    >
      <textarea
        aria-label={t("composer.edit")}
        rows={2}
        dir="auto"
        autoFocus
        // Web: the caret goes to the end (not the start) and the message scrolls into view, as after ↑ in the composer.
        onFocus={(e) => {
          if (process.env.ONE_PLATFORM !== "web") return
          const el = e.currentTarget
          el.setSelectionRange(el.value.length, el.value.length)
          el.scrollIntoView({ block: "nearest" })
        }}
        className="w-full min-w-72 resize-none rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] p-2 text-[15px] text-[var(--ink)] outline-none focus:border-[var(--accent)]"
        value={body}
        onChange={(e) => act.changeEdit(e.currentTarget.value)}
        onKeyDown={(k) => {
          if (k.key === "Enter" && !k.shiftKey && !k.nativeEvent.isComposing) {
            k.preventDefault()
            act.saveEdit()
          } else if (k.key === "Escape") act.cancelEdit()
        }}
      />
      {sent.stickers.length > 0 ? (
        <p
          dir="auto"
          data-edit-preview=""
          className="bubble-me max-w-md self-start rounded-xl px-3 py-1.5 text-[15px] leading-relaxed whitespace-pre-wrap"
        >
          <StickerText body={sent.body} stickers={sent.stickers} />
        </p>
      ) : null}
      <TooLong text={sent.body} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" className="h-8" disabled={overLimit(sent.body)}>
          {t("common.save")}
        </Button>
        <Button variant="ghost" className="h-8" onClick={act.cancelEdit}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  )
}

/** Text with its stickers in place, without Markdown: a message on its way, or being edited. */
const StickerText = ({ body, stickers }: { body: string; stickers: ReadonlyArray<MessageSticker> }) => (
  <>
    {splitStickers({ body, stickers }).map((x, i) =>
      typeof x === "string" ? (
        x
      ) : (
        <span key={i} className="inline-block align-[-6px]">
          <StickerPicture sticker={x} size={INLINE_SIZE} />
        </span>
      ),
    )}
  </>
)

/** The chip on a rule, and the day floating over a list while it scrolls. Opaque: readable on any wallpaper or photo. */
export const DayChip = ({ label }: { label: string }) => (
  <span className="shrink-0 rounded-md whitespace-nowrap border border-[var(--rule)] bg-[var(--bg)] px-3 py-0.5 text-xs font-medium text-[var(--muted)]">
    {label}
  </span>
)

/** A labelled rule across the list: "2 replies" under a thread's root. */
export const DayDivider = ({ label }: { label: string }) => (
  <li role="separator" className="flex items-center gap-3 px-4 py-3">
    <span className="h-px flex-1 bg-[var(--rule)]" />
    <DayChip label={label} />
    <span className="h-px flex-1 bg-[var(--rule)]" />
  </li>
)

/** "N new messages" above the first unread message. */
export const UnreadDivider = ({ count }: { count: number }) => (
  <li id="unread-divider" role="separator" className="flex scroll-mt-2 items-center gap-3 px-4 py-2">
    <span className="h-px flex-1 bg-[var(--accent)] opacity-40" />
    <span className="shrink-0 rounded-md whitespace-nowrap bg-[var(--accent-soft)] px-3 py-0.5 text-xs font-semibold text-[var(--accent)]">
      {newMessagesLabel(count)}
    </span>
    <span className="h-px flex-1 bg-[var(--accent)] opacity-40" />
  </li>
)

/** A "single" Bot chat started over here. */
export const NewConversationDivider = () => (
  <li
    role="separator"
    data-divider="new-conversation"
    className="flex items-center gap-3 px-4 py-4 text-xs font-medium text-[var(--muted)]"
  >
    <span className="h-px flex-1 bg-[var(--rule-strong)]" />
    <span className="flex items-center gap-1.5">
      <Icon name="edit" size={13} />
      {t("botChat.newConversation")}
    </span>
    <span className="h-px flex-1 bg-[var(--rule-strong)]" />
  </li>
)

/**
 * Who is writing, as the last row of the messages: their photos beside a bubble of three bouncing dots.
 * `where`: the conversationId for its main flow, or a thread root id for that thread.
 */
export const TypingRow = ({ store, where }: { store: Store; where: string }) => {
  const dir = directory(store)
  const ids = Object.keys(store.typing[where] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (ids.length === 0) return null
  const label = t("typing.words", {
    names: ids.map((id) => whoOf(dir, id).name.split(" ")[0]).join(", "),
    count: ids.length,
  })
  return (
    <li data-typing="" aria-label={label} className="flex items-end gap-2 px-4 pt-2.5 pb-0.5">
      <div className="flex shrink-0 -space-x-3 rtl:space-x-reverse">
        {ids.slice(0, 3).map((id) => (
          <WhoAvatar key={id} who={whoOf(dir, id)} size={32} />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="typing-dots flex h-9 items-center gap-1 rounded-xl rounded-bl-[5px] bg-[var(--surface-2)] px-3.5 rtl:rounded-bl-xl rtl:rounded-br-[5px]"
      >
        <span />
        <span />
        <span />
      </div>
    </li>
  )
}

/** My message on its way: dimmed with a clock, or "Not sent · Retry". */
/** The picked files as small tiles (photos) or names, and a bar for the upload. */
const PendingFiles = ({
  files,
  progress,
  failed,
}: {
  files: ReadonlyArray<Picked>
  progress: number
  failed: boolean
}) => (
  <div className="flex flex-col gap-1.5">
    <div className="flex max-w-[260px] flex-wrap gap-1">
      {files.map((f) =>
        f.kind === "image" ? (
          <img key={f.key} src={f.uri} alt="" className="h-16 w-16 rounded-md object-cover" />
        ) : (
          <span key={f.key} className="flex max-w-full items-center gap-1.5 text-sm">
            <Icon
              name={f.kind === "video" ? "play" : f.kind === "voice" ? "mic" : f.kind === "audio" ? "music" : "file"}
              size={16}
            />
            <span dir="auto" className="truncate">
              {f.kind === "voice" ? t("voice.label") : f.name}
            </span>
          </span>
        ),
      )}
    </div>
    {failed ? null : (
      <div
        role="progressbar"
        aria-label={t("media.uploading", { percent: Math.round(progress * 100) })}
        aria-valuenow={Math.round(progress * 100)}
        className="relative h-1 w-full overflow-hidden rounded-full"
      >
        <div className="absolute inset-0 bg-current opacity-20" />
        <div
          className="relative h-full bg-current transition-[width]"
          style={{ width: `${Math.max(4, progress * 100)}%` }}
        />
      </div>
    )}
  </div>
)

export const PendingRow = ({
  store,
  body,
  replyToId,
  inThread,
  failed,
  onRetry,
  act,
  files,
  progress,
  summary,
  stickers = [],
}: {
  store: Store
  body: string
  replyToId: string | null
  inThread: boolean
  failed: boolean
  onRetry: () => void
  act: MessageActions
  /** Files on their way up, with the share sent so far. */
  files?: ReadonlyArray<Picked> | undefined
  progress?: number | undefined
  /** A poll, list, location or contact being sent, in one line. */
  summary?: string | null | undefined
  stickers?: ReadonlyArray<MessageSticker> | undefined
}) => {
  const big = files?.length || summary ? null : bigStickerOf({ body, stickers, content: null, story: null })
  const q = replyToId ? findMessage(store, replyToId) : undefined
  return (
    <li data-side="me" className="flex flex-col items-end gap-0.5 px-4 py-0.5 opacity-70">
      <div
        dir="auto"
        data-bubble=""
        className={
          big ? "flex max-w-[85%] flex-col items-end gap-1" : cn(bubbleClass(true, false), "max-w-[min(85%,42rem)]")
        }
      >
        {q ? (
          <Quote
            q={{
              id: q.id,
              authorId: q.authorId,
              excerpt: q.deletedAt === null ? messageText(q) : "",
              deleted: q.deletedAt !== null,
            }}
            store={store}
            pane={inThread ? "thread" : "main"}
            act={act}
          />
        ) : null}
        {files && files.length > 0 ? <PendingFiles files={files} progress={progress ?? 0} failed={failed} /> : null}
        {summary ? <span className="font-medium">{summary}</span> : null}
        {big ? (
          <StickerPicture sticker={big} size={BIG_SIZE} loop />
        ) : body ? (
          <span className="whitespace-pre-wrap">
            <StickerText body={body} stickers={stickers} />
          </span>
        ) : null}
        {failed ? null : <Meta store={store} time={null} state="pending" room={false} />}
      </div>
      {failed ? (
        <p className="text-xs text-[var(--danger)]">
          {t("message.notSent")}
          <button type="button" className="font-semibold underline" onClick={onRetry}>
            {t("message.retry")}
          </button>
        </p>
      ) : null}
    </li>
  )
}
