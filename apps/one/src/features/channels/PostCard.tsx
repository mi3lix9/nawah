// Channel posts as full-width cards over the wallpaper (not bubbles): the body and media (the chat's own rendering),
// the topic chip, reactions, 👁 views, the signature, and its comments (threads on the post). `PostCard` is one post, in
// a channel and a Group; `FeedCard` is a run of one channel's posts in the Feed.
import {
  amChannelAdmin,
  bigStickerOf,
  channelRowById,
  directory,
  isChannelAuthored,
  isSaved,
  parseMarkdown,
  postTopic,
  postUnread,
  rowTime,
  sameId,
  type Store,
  threadIsUnread,
  timeLabel,
  topicLabel,
  whoOf,
} from "@nawah/client"
import { type Channel, FEED_POSTS_PER_CHANNEL, type Message } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { nameColor } from "@nawah/ui/theme"
import { channelHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, Menu } from "../../ui/index.ts"
import { type MessageActions, useMessageActions } from "../conversation/message/actions.ts"
import { MessageContent } from "../conversation/message/Content.tsx"
import { Markdown, mentionedHandles } from "../conversation/message/Markdown.tsx"
import { LinkCard } from "../conversation/message/LinkCard.tsx"
import { BigSticker } from "../stickers/Sticker.tsx"
import { MessageMenu } from "../conversation/message/MessageMenu.tsx"
import { Reactions } from "../conversation/message/Reactions.tsx"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { compact, useChannelActions } from "./data.ts"

/** A topic on a post or in a tab row: emoji and name in a soft pill. */
export const TopicChip = ({ label, faded }: { label: string; faded?: boolean }) => (
  <span
    dir="auto"
    data-topic-chip=""
    className={cn(
      "inline-flex h-5 shrink-0 items-center rounded-full bg-[var(--accent-soft)] px-2 text-[11px] font-semibold text-[var(--accent)]",
      faded && "opacity-50",
    )}
  >
    {label}
  </span>
)

/** The comments bar: "46 comments · new ›", or "Leave a comment" while there are none. */
const CommentsBar = ({ m, channel, open }: { m: Message; channel: Channel; open: () => void }) => {
  const { store } = useSessionState()
  if (!channel.comments && m.replyCount === 0) return null
  const fresh = threadIsUnread(store, m.id)
  return (
    <button
      type="button"
      data-comments=""
      className="-mx-4 -mb-3 mt-1 flex items-center gap-2 rounded-b-2xl border-t border-[var(--rule)] px-4 py-2.5 text-sm font-medium text-[var(--accent)] transition hover:bg-[var(--hover)]"
      onClick={open}
    >
      <Icon name="chat" size={16} />
      {m.replyCount > 0 ? t("channel.comments", { count: m.replyCount }) : t("channel.leaveComment")}
      {fresh ? (
        <span className="rounded-full bg-[var(--accent)] px-1.5 text-[10px] leading-4 font-semibold text-[var(--accent-ink)]">
          {t("forum.new")}
        </span>
      ) : null}
      <span className="ms-auto flex rtl:-scale-x-100">
        <Icon name="chevronRight" size={16} />
      </span>
    </button>
  )
}

/** The post's text, media and link card, drawn as in a chat. */
const PostBody = ({ m, act }: { m: Message; act: MessageActions }) => {
  const big = bigStickerOf(m)
  return m.deletedAt !== null ? (
    <p className="text-sm text-[var(--muted)] italic">{t("message.deleted")}</p>
  ) : big ? (
    <span className="flex">
      <BigSticker sticker={big} onOpen={() => act.openSticker(big)} />
    </span>
  ) : (
    <>
      {m.content ? <MessageContent m={m} content={m.content} act={act} mine={false} /> : null}
      {m.body !== "" ? (
        <div dir="auto" className="flex min-w-0 flex-col gap-1.5 text-[15px] leading-6 max-md:text-[16.5px]">
          <Markdown
            blocks={parseMarkdown(m.body, [], m.stickers)}
            mentioned={mentionedHandles(m.body, m.mentions)}
            stickers={m.stickers}
            onSticker={act.openSticker}
          />
        </div>
      ) : null}
      {m.linkPreview && !m.content ? <LinkCard preview={m.linkPreview} mine={false} /> : null}
    </>
  )
}

/** ⋯ on a post: only admins of a channel with topics have more than the comments there. */
const PostMenu = ({ m, channel, act }: { m: Message; channel: Channel; act: MessageActions }) => {
  const { store } = useSessionState()
  if (channel.topics.length === 0 || !amChannelAdmin(channelRowById(store, channel.id))) return null
  return (
    <Menu
      label={t("channel.postMenu")}
      items={[
        { value: "comments", label: t("channel.openComments"), icon: "chat" },
        { value: "topic", label: t("channel.moveTopic"), icon: "tag" },
      ]}
      onPick={(v) =>
        v === "topic" ? openSheet({ _tag: "MovePost", messageId: m.id, channelId: channel.id }) : act.openThread(m.id)
      }
      trigger={
        <button
          type="button"
          aria-label={t("channel.postMenu")}
          className="-me-2 flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--hover)]"
        >
          <Icon name="more" size={16} />
        </button>
      }
    />
  )
}

/** Signed posts name their admin; admins also see who wrote an unsigned one. */
const signatureOf = (store: Store, channel: Channel, m: Message) => {
  if (m.signature) return m.signature
  if (isChannelAuthored(m) || sameId(m.authorId, store.me?.person.id)) return null
  return amChannelAdmin(channelRowById(store, channel.id)) ? whoOf(directory(store), m.authorId).name : null
}

const Views = ({ n }: { n: number }) => (
  <span className="inline-flex items-center gap-1 tabular-nums" aria-label={t("channel.views", { count: n })}>
    <Icon name="eye" size={13} />
    {compact(n)}
  </span>
)

const Signature = ({ name }: { name: string }) => (
  <span dir="auto" data-signature="" className="max-w-40 truncate">
    · {name}
  </span>
)

/** A post on its own card, under its channel's name (the channel's page). */
export const PostCard = ({
  m,
  channel,
  unread,
}: {
  m: Message
  channel: Channel
  /** Past my read mark: a dot by the time. */
  unread: boolean
}) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const topic = postTopic(channel, m)
  const signature = signatureOf(store, channel, m)
  return (
    <MessageMenu m={m} store={store} pane="main" mine={sameId(m.authorId, store.me?.person.id)} act={act}>
      <article
        data-post={m.id}
        aria-label={`${channel.name}, ${timeLabel(m.createdAt)}`}
        className="post-card flex flex-col gap-2 rounded-2xl px-4 pt-3 pb-3 text-[var(--ink)] [@media(pointer:fine)]:select-text"
      >
        <header className="flex min-w-0 items-center gap-2">
          <span
            dir="auto"
            className="truncate text-[13px] font-semibold"
            style={{ color: nameColor(colorFor(channel.name)) }}
          >
            {channel.name}
          </span>
          {topic ? <TopicChip label={topicLabel(topic)} /> : null}
          <span className="ms-auto flex shrink-0 items-center gap-1.5 text-xs text-[var(--muted)]">
            {unread ? (
              <span aria-label={t("common.unread")} className="h-2 w-2 rounded-full bg-[var(--accent)]" />
            ) : null}
            {rowTime(m.createdAt, Date.now())}
          </span>
          <PostMenu m={m} channel={channel} act={act} />
        </header>
        <PostBody m={m} act={act} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Reactions m={m} store={store} act={act} />
          <span className="ms-auto flex items-center gap-1.5 text-xs text-[var(--muted)]">
            {m.views !== null ? <Views n={m.views} /> : null}
            {signature ? <Signature name={signature} /> : null}
            <span>· {timeLabel(m.createdAt)}</span>
            {m.editedAt !== null ? <span>{t("message.edited")}</span> : null}
          </span>
        </div>
        <CommentsBar m={m} channel={channel} open={() => act.openThread(m.id)} />
      </article>
    </MessageMenu>
  )
}

/** Fewer views than this say nothing in the Feed. */
const VIEWS_FROM = 100

/** One post inside a Feed card: its topic, body, then reactions, comments, views, time and Save on one line. */
const FeedPost = ({ m, channel }: { m: Message; channel: Channel }) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const { setSaved } = useChannelActions()
  const topic = postTopic(channel, m)
  const signature = signatureOf(store, channel, m)
  const saved = isSaved(store, m.id)
  const freshComments = threadIsUnread(store, m.id)
  return (
    <MessageMenu m={m} store={store} pane="main" mine={sameId(m.authorId, store.me?.person.id)} act={act}>
      <div
        data-post={m.id}
        data-feed-post={m.id}
        data-seen={m.id}
        className={cn(
          "relative flex flex-col gap-2 px-4 py-2.5 [@media(pointer:fine)]:select-text",
          // A long press lifts the post alone over the blur, so it brings the card's fill.
          process.env.ONE_PLATFORM === "android" && "rounded-2xl bg-[var(--bg)]",
        )}
      >
        {/* Unread: a bar on the start edge that fades once I've read it. */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-3 start-0 w-[3px] rounded-e-full bg-[var(--accent)] transition-opacity duration-500",
            postUnread(store, m) ? "opacity-100" : "opacity-0",
          )}
        />
        {topic ? (
          <span className="flex">
            <TopicChip label={topicLabel(topic)} />
          </span>
        ) : null}
        <PostBody m={m} act={act} />
        <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
          <Reactions m={m} store={store} act={act} />
          {channel.comments || m.replyCount > 0 ? (
            <button
              type="button"
              data-comments=""
              aria-label={m.replyCount > 0 ? t("channel.comments", { count: m.replyCount }) : t("channel.leaveComment")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3 text-[13px] font-medium transition-colors hover:text-[var(--accent)]",
                m.replyCount > 0 ? "text-[var(--ink-2)]" : "text-[var(--muted)]",
              )}
              onClick={() => act.openThread(m.id)}
            >
              <Icon name="chat" size={14} />
              {m.replyCount > 0 ? compact(m.replyCount) : t("feed.comment")}
              {freshComments ? <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /> : null}
            </button>
          ) : null}
          <span className="ms-auto flex items-center gap-1.5 text-xs text-[var(--muted)]">
            {m.views !== null && m.views >= VIEWS_FROM ? <Views n={m.views} /> : null}
            {signature ? <Signature name={signature} /> : null}
            <span>{rowTime(m.createdAt, Date.now())}</span>
            {m.editedAt !== null ? <span>{t("message.edited")}</span> : null}
            {store.savedPosts !== null ? (
              <button
                type="button"
                aria-pressed={saved}
                aria-label={t(saved ? "post.unsave" : "post.save")}
                className={cn(
                  "-me-2 flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--hover)] max-md:h-10 max-md:w-10",
                  saved ? "text-[var(--accent)]" : "text-[var(--muted)]",
                )}
                onClick={() => void setSaved(m.id, !saved)}
              >
                <Icon name={saved ? "bookmarkOn" : "bookmark"} size={17} />
              </button>
            ) : null}
            <PostMenu m={m} channel={channel} act={act} />
          </span>
        </div>
      </div>
    </MessageMenu>
  )
}

/**
 * A run of one channel's posts in the Feed: the channel once at the top (it opens the channel), its newest posts, and
 * "+ N more" that unfolds the rest in place.
 */
export const FeedCard = ({
  channel,
  posts,
  open,
  onOpen,
}: {
  channel: Channel
  posts: ReadonlyArray<Message>
  open: boolean
  onOpen: () => void
}) => {
  const shown = open ? posts : posts.slice(0, FEED_POSTS_PER_CHANNEL)
  const rest = posts.slice(shown.length)
  return (
    <article
      aria-label={channel.name}
      className="post-card flex flex-col overflow-hidden rounded-2xl text-[var(--ink)]"
    >
      <button
        type="button"
        className="flex min-w-0 items-center gap-2.5 self-start px-4 pt-3 pb-0.5 text-start"
        onClick={() => void navigate(channelHref(channel.id, "feed"))}
      >
        <ChannelAvatar channel={channel} size={32} />
        <span dir="auto" className="truncate text-[15px] font-semibold hover:underline">
          {channel.name}
        </span>
      </button>
      {shown.map((m, i) => (
        <div key={m.id} className={i > 0 ? "border-t border-[var(--rule)]" : undefined}>
          <FeedPost m={m} channel={channel} />
        </div>
      ))}
      {rest.length > 0 ? (
        <button
          type="button"
          data-more=""
          // Folded posts I passed count as seen with the rest of the card.
          data-seen={rest.map((m) => m.id).join(" ")}
          className="flex h-10 w-full items-center justify-center gap-1.5 border-t border-[var(--rule)] text-[13px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--hover)] max-md:h-12"
          onClick={onOpen}
        >
          <Icon name="chevronDown" size={15} />
          {t("feed.more", { count: rest.length, name: channel.name })}
        </button>
      ) : null}
    </article>
  )
}
