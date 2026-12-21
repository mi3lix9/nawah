// A channel as a row, the same shape as a chat row: photo (📢 on it among chats), name, time, the newest post, and its
// unread posts as a grey count (posts, not messages). Used in Chats, the Feed's sidebar and its Channels view.
import { channelActivity, channelMuted, messageText, postTopic, rowTime } from "@nawah/client"
import type { ChannelRow } from "@nawah/contracts"
import { Link } from "one"
import { channelHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { Badge, cn, Icon } from "../../ui/index.ts"
import { ChannelAvatar, useRowAvatar } from "../shell/avatars.tsx"

export const channelPreview = (row: ChannelRow): string => {
  const m = row.lastPost
  if (!m) return row.channel.about ?? t("channel.noPosts")
  const topic = postTopic(row.channel, m)
  // One plain line: bold, italics and code marks go.
  const text = m.deletedAt !== null ? t("message.deleted") : messageText(m).replace(/\*\*|__|`/g, "")
  return topic?.emoji ? `${topic.emoji} ${text}` : text
}

export const ChannelListRow = ({
  row,
  active,
  from,
  badge = false,
  href,
}: {
  row: ChannelRow
  active: boolean
  /** Which tab opens it. */
  from: "chats" | "feed"
  /** The 📢 on the photo (in Chats, among chats). */
  badge?: boolean
  href?: string
}) => {
  const rowAvatar = useRowAvatar()
  const to = href ?? channelHref(row.channel.id, from)
  const muted = channelMuted(row, Date.now())
  const unread = row.unreadPosts
  return (
    <li data-channel-row={row.channel.id}>
      <Link href={to as never} asChild>
        <a
          href={to}
          aria-label={[
            row.channel.name,
            t("channel.one"),
            unread > 0 ? t("channel.unreadPosts", { count: unread }) : null,
          ]
            .filter(Boolean)
            .join(", ")}
          aria-current={active ? "page" : undefined}
          data-unread={unread > 0 ? "" : undefined}
          className="side-row relative mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5"
        >
          <span aria-hidden="true" className="rail-pill" />
          <ChannelAvatar channel={row.channel} size={rowAvatar} badge={badge} />
          <div className="rail-fade min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                dir="auto"
                className={cn("row-title truncate text-sm", unread > 0 ? "font-semibold" : "font-medium")}
              >
                {row.channel.name}
              </span>
              {muted ? (
                <span aria-hidden="true" className="flex shrink-0 text-[var(--muted)]">
                  <Icon name="bellOff" size={13} />
                </span>
              ) : null}
              <span className="row-time ms-auto shrink-0 ps-2 text-xs text-[var(--muted)]">
                {rowTime(channelActivity(row), Date.now())}
              </span>
            </div>
            <div className="row-sub flex items-center gap-1.5 text-[13px] leading-5">
              <span dir="auto" className="truncate text-[var(--muted)]">
                {channelPreview(row)}
              </span>
              {unread > 0 ? (
                <span className="ms-auto flex shrink-0 ps-2">
                  <Badge count={unread} tone="muted" label={t("channel.unreadPosts", { count: unread })} />
                </span>
              ) : null}
            </div>
          </div>
        </a>
      </Link>
    </li>
  )
}
