// A channel post as a full-width card over the wallpaper (not a bubble): the channel (in the Feed) or its name, the
// topic chip, the body and media (the chat's own rendering), reactions, 👁 views, the signature, and the comments bar
// that opens the post's thread (comments are threads on the post). The same card in a channel, the Feed and a Group.
import {
  amChannelAdmin,
  channelRowById,
  directory,
  isChannelAuthored,
  parseMarkdown,
  postTopic,
  rowTime,
  sameId,
  threadIsUnread,
  timeLabel,
  topicLabel,
  whoOf,
} from "@nawah/client"
import type { Channel, Message } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { nameColor } from "@nawah/ui/theme"
import { channelHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, Menu } from "../../ui/index.ts"
import { useMessageActions } from "../conversation/message/actions.ts"
import { MessageContent } from "../conversation/message/Content.tsx"
import { Markdown, mentionedHandles } from "../conversation/message/Markdown.tsx"
import { LinkCard } from "../conversation/message/LinkCard.tsx"
import { MessageMenu } from "../conversation/message/MessageMenu.tsx"
import { Reactions } from "../conversation/message/parts.tsx"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { compact } from "./data.ts"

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

export const PostCard = ({
  m,
  channel,
  showChannel,
  unread,
}: {
  m: Message
  channel: Channel
  /** In the Feed: the channel's photo and name head the card, and open it. */
  showChannel: boolean
  /** Past my read mark: a dot by the time. */
  unread?: boolean
}) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const admin = amChannelAdmin(channelRowById(store, channel.id))
  const topic = postTopic(channel, m)
  const mine = sameId(m.authorId, store.me?.person.id)
  // Signed posts name their admin; admins also see who wrote an unsigned one.
  const author = isChannelAuthored(m) ? null : whoOf(directory(store), m.authorId)
  const signature = m.signature ?? (admin && author && !mine ? author.name : null)
  const items = [
    { value: "comments", label: t("channel.openComments"), icon: "chat" as const },
    ...(admin && channel.topics.length > 0
      ? [{ value: "topic", label: t("channel.moveTopic"), icon: "tag" as const }]
      : []),
  ]
  return (
    <MessageMenu m={m} store={store} pane="main" mine={mine} act={act}>
      <article
        data-post={m.id}
        aria-label={`${channel.name}, ${timeLabel(m.createdAt)}`}
        className="post-card flex flex-col gap-2 rounded-2xl px-4 pt-3 pb-3 text-[var(--ink)] [@media(pointer:fine)]:select-text"
      >
        <header className="flex min-w-0 items-center gap-2">
          {showChannel ? (
            <button
              type="button"
              className="flex min-w-0 items-center gap-2 text-start"
              onClick={() => void navigate(channelHref(channel.id, "feed"))}
            >
              <ChannelAvatar channel={channel} size={28} />
              <span dir="auto" className="truncate text-sm font-semibold">
                {channel.name}
              </span>
            </button>
          ) : (
            <span
              dir="auto"
              className="truncate text-[13px] font-semibold"
              style={{ color: nameColor(colorFor(channel.name)) }}
            >
              {channel.name}
            </span>
          )}
          {topic ? <TopicChip label={topicLabel(topic)} /> : null}
          <span className="ms-auto flex shrink-0 items-center gap-1.5 text-xs text-[var(--muted)]">
            {unread ? (
              <span aria-label={t("common.unread")} className="h-2 w-2 rounded-full bg-[var(--accent)]" />
            ) : null}
            {rowTime(m.createdAt, Date.now())}
          </span>
          {items.length > 1 ? (
            <Menu
              label={t("channel.postMenu")}
              items={items}
              onPick={(v) =>
                v === "topic"
                  ? openSheet({ _tag: "MovePost", messageId: m.id, channelId: channel.id })
                  : act.openThread(m.id)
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
          ) : null}
        </header>
        {m.deletedAt !== null ? (
          <p className="text-sm text-[var(--muted)] italic">{t("message.deleted")}</p>
        ) : (
          <>
            {m.content ? <MessageContent m={m} content={m.content} act={act} mine={false} /> : null}
            {m.body !== "" ? (
              <div dir="auto" className="flex min-w-0 flex-col gap-1.5 text-[15px] leading-6">
                <Markdown blocks={parseMarkdown(m.body, [])} mentioned={mentionedHandles(m.body, m.mentions)} />
              </div>
            ) : null}
            {m.linkPreview && !m.content ? <LinkCard preview={m.linkPreview} mine={false} /> : null}
          </>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Reactions m={m} store={store} act={act} />
          <span className="ms-auto flex items-center gap-1.5 text-xs text-[var(--muted)]">
            {m.views !== null ? (
              <span
                className="inline-flex items-center gap-1 tabular-nums"
                aria-label={t("channel.views", { count: m.views })}
              >
                <Icon name="eye" size={13} />
                {compact(m.views)}
              </span>
            ) : null}
            {signature ? (
              <span dir="auto" data-signature="" className="max-w-40 truncate">
                · {signature}
              </span>
            ) : null}
            <span>· {timeLabel(m.createdAt)}</span>
            {m.editedAt !== null ? <span>{t("message.edited")}</span> : null}
          </span>
        </div>
        <CommentsBar m={m} channel={channel} open={() => act.openThread(m.id)} />
      </article>
    </MessageMenu>
  )
}
