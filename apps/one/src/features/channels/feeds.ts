// My feeds: All, each Folder that holds Channels, and Saved.
import { feedFolders, feedUnread, SAVED_FEED } from "@nawah/client"
import { feedHref, navigate, useAppRoute } from "../../app/nav.ts"
import { getUi, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import type { IconName } from "../../ui/index.ts"

export interface FeedItem {
  readonly id: string | null
  readonly name: string
  readonly icon: IconName
  readonly emoji: string | null
  readonly fresh: boolean
}

/** `open`: the one on screen. Saved only on a server that has it. */
export const useFeeds = () => {
  const { store } = useSessionState()
  const picked = useUi((u) => u.feedFolderId)
  const now = Date.now()
  const all: FeedItem = {
    id: null,
    name: t("feed.filter.all"),
    icon: "megaphone",
    emoji: null,
    fresh: feedUnread(store, null, now) > 0,
  }
  const feeds: ReadonlyArray<FeedItem> = [
    all,
    ...feedFolders(store).map((f) => ({
      id: f.id as string,
      name: f.name,
      icon: "folder" as const,
      emoji: f.emoji,
      fresh: feedUnread(store, f.id, now) > 0,
    })),
    ...(store.savedPosts === null
      ? []
      : [{ id: SAVED_FEED, name: t("feed.saved"), icon: "bookmark" as const, emoji: null, fresh: false }]),
  ]
  return { feeds, open: feeds.find((f) => f.id === picked) ?? all }
}

/** Opens a feed; the open one again goes to its newest post, or back to where I left off. */
export const usePickFeed = () => {
  const { open } = useFeeds()
  const here = useAppRoute()._tag === "Feed"
  return (id: string | null) => {
    setUi(here && open.id === id ? { feedTap: getUi().feedTap + 1 } : { feedFolderId: id })
    if (!here) void navigate(feedHref)
  }
}
