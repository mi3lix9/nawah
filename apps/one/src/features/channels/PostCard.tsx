// One post of a Channel: its Topic, its words and pictures, who and when, the reactions, and what can be done with it. The
// same in the Feed, in its Channel, over its comments.
import {
  amChannelAdmin,
  bigStickerOf,
  canIn,
  channelRowById,
  directory,
  isChannelAuthored,
  isSaved,
  parseMarkdown,
  postTopic,
  reactionKey,
  rowTime,
  sameId,
  shownReactions,
  type Store,
  threadIsUnread,
  topicLabel,
  whoOf,
} from "@nawah/client"
import type { Channel, Message } from "@nawah/contracts"
import { memo } from "react"
import { t } from "../../i18n.ts"
import { cn, Icon, IconButton, press } from "../../ui/index.ts"
import { useMessageActions } from "../conversation/message/actions.ts"
import { MessageContent } from "../conversation/message/Content.tsx"
import { LinkCard } from "../conversation/message/LinkCard.tsx"
import { Markdown, mentionedHandles } from "../conversation/message/Markdown.tsx"
import { BigSticker, StickerPicture } from "../stickers/Sticker.tsx"
import { openSheet } from "../../app/ui.ts"
import { compact, useChannelActions } from "./data.ts"
import { PostMenuButton, PostPress } from "./PostMenu.tsx"
import { useSlice } from "./slice.ts"
import { Unread } from "./Unread.tsx"

type Act = ReturnType<typeof useMessageActions>

/** The words are parsed once for each version of the post. */
const PostBody = memo(({ m }: { m: Message }) => {
  const act = useMessageActions()
  const big = bigStickerOf(m)
  if (big)
    return (
      <span className="flex">
        <BigSticker sticker={big} onOpen={() => act.openSticker(big)} />
      </span>
    )
  return (
    <>
      {m.body !== "" ? (
        <div dir="auto" className="flex min-w-0 flex-col gap-1.5 text-body leading-normal wrap-anywhere">
          <Markdown
            blocks={parseMarkdown(m.body, [], m.stickers)}
            mentioned={mentionedHandles(m.body, m.mentions)}
            stickers={m.stickers}
            onSticker={act.openSticker}
          />
        </div>
      ) : null}
      {m.content ? <MessageContent m={m} content={m.content} act={act} mine={false} /> : null}
      {m.linkPreview && !m.content ? <LinkCard preview={m.linkPreview} mine={false} /> : null}
    </>
  )
})

/** A signed post names its admin; admins also see who wrote an unsigned one. */
const writerOf = (store: Store, channel: Channel, m: Message) => {
  if (m.signature) return m.signature
  if (isChannelAuthored(m) || sameId(m.authorId, store.me?.person.id)) return null
  return amChannelAdmin(channelRowById(store, channel.id)) ? whoOf(directory(store), m.authorId).name : null
}

const Dot = () => <span aria-hidden="true">·</span>

const Meta = ({ m, channel }: { m: Message; channel: Channel }) => {
  const writer = useSlice((s) => writerOf(s, channel, m))
  return (
    <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 text-meta text-muted">
      {writer ? (
        <>
          <span dir="auto" className="max-w-50 truncate">
            {writer}
          </span>
          <Dot />
        </>
      ) : null}
      <time>{rowTime(m.createdAt, Date.now())}</time>
      {m.editedAt !== null ? (
        <>
          <Dot />
          <span>{t("message.edited")}</span>
        </>
      ) : null}
      {m.views !== null && m.views > 0 ? (
        <>
          <Dot />
          <span
            role="img"
            aria-label={t("channel.views", { count: m.views })}
            className="inline-flex items-center gap-1"
          >
            <Icon name="eye" size={16} />
            {compact(m.views)}
          </span>
        </>
      ) : null}
    </p>
  )
}

/** 44 to press, 32 to look at: the pill is drawn inside the button. */
const reaction = "flex h-hit min-w-hit items-center"
const pill =
  "flex h-8 min-w-hit items-center justify-center gap-1.5 rounded-pill px-2.5 text-sub font-semibold whitespace-nowrap"

const PostReactions = ({ m, act, may }: { m: Message; act: Act; may: boolean }) => {
  const me = useSlice((s) => s.me?.person.id)
  const reactions = shownReactions({ blocked: useSlice((s) => s.blocked) }, m)
  if (reactions.length === 0 && !may) return null
  return (
    <div className="flex flex-wrap gap-x-1.5">
      {reactions.map((r) => {
        const mine = r.memberIds.some((x) => sameId(x, me))
        return (
          <button
            key={reactionKey(r)}
            type="button"
            aria-pressed={mine}
            aria-label={`${r.sticker ? `:${r.sticker.name}:` : r.emoji} ${r.memberIds.length}`}
            disabled={!may}
            className={cn(reaction, press)}
            onClick={() => (r.sticker ? act.reactSticker(m.id, r.sticker, !mine) : act.react(m.id, r.emoji, !mine))}
          >
            <span
              className={cn(
                pill,
                mine ? "bg-accent-soft text-accent-text ring-1 ring-accent ring-inset" : "bg-field text-ink",
              )}
            >
              {r.sticker ? (
                <StickerPicture sticker={r.sticker} size={22} />
              ) : (
                <span className="color-emoji text-name">{r.emoji}</span>
              )}
              <span className="tabular-nums">{r.memberIds.length}</span>
            </span>
          </button>
        )
      })}
      {may ? (
        <button
          type="button"
          aria-label={t("post.react")}
          className={cn(reaction, press)}
          onClick={() => openSheet({ _tag: "PostEmoji", messageId: m.id })}
        >
          <span className={cn(pill, "bg-field text-ink-2")}>
            <Icon name="smile" size={20} />
          </span>
        </button>
      ) : null}
    </div>
  )
}

/** A post without its card: the Feed puts several on one. `quote`: over its comments, only what it says. */
export const Post = memo(({ m, channel, quote = false }: { m: Message; channel: Channel; quote?: boolean }) => {
  const act = useMessageActions()
  const { setSaved } = useChannelActions()
  const topic = postTopic(channel, m)
  const saved = useSlice((s) => (s.savedPosts === null ? null : isSaved(s, m.id)))
  const fresh = useSlice((s) => threadIsUnread(s, m.id))
  const comments = m.replyCount > 0
  const may = useSlice((s) => canIn(s, m.conversationId, "React"))
  const body = (
    <article
      data-post={m.id}
      aria-label={`${channel.name}, ${rowTime(m.createdAt, Date.now())}`}
      className={cn("flex flex-col gap-2 px-4 pt-3 [@media(pointer:fine)]:select-text", quote ? "pb-3" : "pb-1")}
    >
      {topic ? (
        <span className="inline-flex items-center gap-1.5 text-meta font-semibold text-ink-2">
          {topic.emoji ? null : <Icon name="tag" size={16} />}
          <bdi>{topicLabel(topic)}</bdi>
        </span>
      ) : null}
      <PostBody m={m} />
      <Meta m={m} channel={channel} />
      {quote ? null : (
        <>
          <PostReactions m={m} act={act} may={may} />
          <div className="-mx-2.5 flex items-center">
            {channel.comments || comments ? (
              <button
                type="button"
                data-comments=""
                className={cn(
                  "flex min-h-hit min-w-0 flex-1 items-center gap-2 rounded-pill px-2.5 text-start text-sub font-semibold text-accent-text",
                  press,
                )}
                onClick={() => act.openThread(m.id)}
              >
                <Icon name="chat" size={20} />
                <span className="min-w-0 flex-1">
                  {comments ? t("channel.comments", { count: m.replyCount }) : t("feed.comment")}
                </span>
                {fresh ? <Unread /> : null}
              </button>
            ) : (
              <span className="flex-1" />
            )}
            {saved === null ? null : (
              <IconButton
                label={t(saved ? "post.unsave" : "post.save")}
                icon={saved ? "bookmarkOn" : "bookmark"}
                changes
                aria-pressed={saved}
                className={saved ? "text-accent-text" : "text-ink"}
                onClick={() => void setSaved(m.id, !saved)}
              />
            )}
            <PostMenuButton m={m} channel={channel} />
          </div>
        </>
      )}
    </article>
  )
  return quote ? (
    body
  ) : (
    <PostPress m={m} channel={channel}>
      {body}
    </PostPress>
  )
})

/** A post on a card of its own: on its Channel's page. */
export const PostCard = ({ m, channel, quote }: { m: Message; channel: Channel; quote?: boolean }) => (
  <div className="overflow-hidden rounded-card bg-bubble text-bubble-ink">
    <Post m={m} channel={channel} {...(quote ? { quote } : {})} />
  </div>
)
