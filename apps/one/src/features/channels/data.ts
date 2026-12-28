// Channels: loading one, and what its screens do (join, leave, mute, where it shows, topics). The rules are the
// server's; these only call it and keep the store in step until its live events arrive.
import {
  applyChannel,
  applyFeedPage,
  applySaved,
  applySavedPage,
  channelById,
  channelRowById,
  feedKey,
  feedSources,
  markChannelRead,
  muteUntil,
  type MuteFor,
  removeChannel,
  SAVED_FEED,
  type Store,
  upsertChannel,
} from "@nawah/client"
import type { Channel, ChannelRow, ChannelShowIn, FeedPrefs, Message, Photo, SavedCursor } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { One } from "one"
import { useEffect, useRef, useState } from "react"
import { channelHref, navigate, type ChannelPage, withSide } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { callOff, hold } from "../../session/held.ts"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { loadOlder } from "../conversation/pages.ts"
import { appOrigin } from "../group/origin"

/** The channel (mine, a peek, or a linked Group's). It is asked for on every visit, so its settings are never stale. */
export const useChannel = (channelId: string) => {
  const session = useSession()
  const { store } = useSessionState()
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading")
  const [tries, setTries] = useState(0)
  const row = channelRowById(store, channelId)
  useEffect(() => {
    setState("loading")
    let live = true
    session.call("channels.get", { channelId: channelId as never }).then(
      (r) => {
        if (!live) return
        session.update((s) => upsertChannel(s, r))
        setState("ready")
      },
      (e: { _tag?: string }) =>
        live && setState(e._tag === "NotFound" || e._tag === "Forbidden" ? "missing" : "failed"),
    )
    return () => {
      live = false
    }
  }, [session, channelId, tries])
  const channel = row?.channel ?? channelById(store, channelId)
  return {
    row,
    channel,
    missing: state === "missing" && channel === null,
    failed: state === "failed" && channel === null,
    retry: () => setTries((n) => n + 1),
  }
}

/** Its posts, a page at a time from the newest. `useOpenConversation` loads the first page too, but doesn't say when it
 *  can't. */
export const usePosts = (conversationId: string) => {
  const session = useSession()
  const loaded = useSessionState().store.messages[conversationId]
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const page = useRef({ busy: false, more: true })
  const load = (before: number) => {
    if (page.current.busy || !page.current.more) return Promise.resolve()
    page.current.busy = true
    return loadOlder(session, conversationId, before)
      .then((n) => void (page.current.more = n > 0))
      .finally(() => {
        page.current.busy = false
      })
  }
  useEffect(() => {
    page.current = { busy: false, more: true }
    setFailed(false)
    if (session.getState().store.messages[conversationId]) return
    let live = true
    load(Number.MAX_SAFE_INTEGER).catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [session, conversationId, tries])
  return {
    failed: failed && !loaded,
    retry: () => setTries((n) => n + 1),
    older: () => void load(loaded?.[0]?.seq ?? Number.MAX_SAFE_INTEGER).catch(() => {}),
  }
}

/** The side pane of a Channel, on one of its pages, from anywhere. */
export const openChannelPage = (channelId: string, page: ChannelPage = "about", from: "chats" | "feed" = "feed") => {
  openSheet(null)
  return void navigate(withSide(channelHref(channelId, from), { _tag: "channel", page }))
}

const copy = (text: string, done: string, toast: (text: string) => void) =>
  void One.Clipboard.setString(text).then(
    (ok) => toast(ok === false ? t("copyFailed") : done),
    () => toast(t("copyFailed")),
  )
export const copyLink = (href: string, toast: (text: string) => void) =>
  copy(`${appOrigin()}${href}`, t("post.linkCopied"), toast)
export const copyText = (text: string, toast: (text: string) => void) => copy(text, t("common.copied"), toast)

/** One page of the Feed (`source`), the first or the next. Answers how many arrived. */
export const loadFeed = (
  session: Session,
  source: { folderId: string | null; channelId: string | null },
  more: boolean,
  limit = 40,
) => {
  const key = feedKey(source)
  const last = more ? session.getState().store.feed[key]?.at(-1) : undefined
  return session
    .call("feed.posts", {
      folderId: source.folderId as never,
      channelId: source.channelId as never,
      before: last ? { createdAt: last.createdAt, id: last.id } : null,
      limit,
    })
    .then((page) => {
      session.update((s) => applyFeedPage(s, key, page, !more))
      return page.length
    })
}

/** One page of the posts I saved, after `before` (null: the first). Answers the next page's cursor, null at the end. */
export const loadSaved = async (session: Session, before: SavedCursor | null, limit = 40) => {
  const page = await session.call("feed.saved", { before, limit })
  session.update((s) =>
    applySavedPage(
      s,
      page.map((p) => p.message),
      before === null,
    ),
  )
  // A saved post's channel may be one I only peeked at.
  const store = session.getState().store
  const missing = new Set(page.flatMap(({ message: m }) => (channelById(store, m.channelId) ? [] : [m.channelId!])))
  await Promise.all(
    [...missing].map((channelId) =>
      session.call("channels.get", { channelId }).then(
        (r) => session.update((s) => upsertChannel(s, r)),
        () => {},
      ),
    ),
  )
  const last = page.at(-1)
  return last && page.length >= limit ? { savedAt: last.savedAt, id: last.message.id } : null
}

/** The channel's settings changed on the server: every copy of it follows. */
const putChannel = (session: Session) => (c: Channel) => session.update((s) => applyChannel(s, c))

export const useChannelActions = () => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error) => {
    toast(e.message)
    throw e
  }
  const row = (r: ChannelRow) => (session.update((s) => upsertChannel(s, r)), r)
  /** By its id, or by an invite's `code`. Leaving it may still wait behind its Undo. */
  const join = async (
    channelId: string,
    code: string | null,
    showIn: ChannelShowIn,
    topics: ReadonlyArray<string> | null,
  ) => {
    await callOff(`channel:${channelId}`)
    const r = await session.call("channels.join", {
      channelId: code ? null : (channelId as never),
      code,
      showIn,
      topics,
    })
    // An invite doesn't say whose it is before.
    await callOff(`channel:${r.channel.id}`)
    return row(r)
  }
  return {
    /** Join: asks "Show it in" first when Settings › Feed says so, else uses the default. */
    startJoin: (channelId: string, code: string | null = null) => {
      const prefs = session.getState().store.feedPrefs
      if (prefs.askOnJoin) return openSheet({ _tag: "ShowIn", channelId, join: true, code })
      void join(channelId, code, prefs.defaultShowIn, null)
        .then((r) => (openSheet(null), r))
        .then((r) => (toast(t("channel.joined")), void navigate(channelHref(r.channel.id, "feed"))))
        .catch(fail)
    },
    join: (...how: Parameters<typeof join>) => join(...how).catch(fail),
    setMembership: (channelId: string, showIn: ChannelShowIn, topics: ReadonlyArray<string> | null) =>
      session
        .call("channels.setMembership", { channelId: channelId as never, showIn, topics })
        .then(row)
        .catch(fail),
    /** Out of my lists at once; the server hears of it when Undo can't be pressed any more. */
    leave: (channelId: string) => {
      let was: ChannelRow | null = null
      hold(session, {
        key: `channel:${channelId}`,
        text: t("ch.left"),
        hide: (s) => {
          const row = s.channels[channelId]
          const posts = Object.entries(s.feed).some(
            ([key, list]) => key !== SAVED_FEED && list.some((m) => m.channelId === channelId),
          )
          if (!row && !posts) return s
          was = row ?? was
          // Its page stays open to look at, with Join.
          const peek = row ? { ...row, membership: null } : s.channelPeeks[channelId]
          const without = removeChannel(s, channelId)
          return peek ? upsertChannel(without, peek) : without
        },
        show: (s) => (was ? upsertChannel(s, was) : s),
        send: () => session.call("channels.leave", { channelId: channelId as never }),
      })
    },
    mute: (channelId: string, choice: MuteFor | null) => {
      const until = choice === null ? null : muteUntil(choice, Date.now())
      session.update((s) => {
        const r = s.channels[channelId]
        return r?.membership ? upsertChannel(s, { ...r, membership: { ...r.membership, mutedUntil: until } }) : s
      })
      toast(t(choice === null ? "ch.unmuted" : "ch.muted"))
      return session.call("channels.mute", { channelId: channelId as never, until }).catch(fail)
    },
    setPostTopic: (messageId: string, topicId: string | null) =>
      session.call("channels.setPostTopic", { messageId: messageId as never, topicId }).catch(fail),
    update: (
      c: Channel,
      patch: Partial<Pick<Channel, "name" | "handle" | "about" | "visibility" | "signPosts" | "comments">>,
    ) => {
      const next = { ...c, ...patch }
      return session
        .call("channels.update", {
          channelId: c.id,
          name: next.name,
          handle: next.visibility === "public" ? next.handle : null,
          about: next.about,
          visibility: next.visibility,
          signPosts: next.signPosts,
          comments: next.comments,
        })
        .then(putChannel(session))
        .catch(fail)
    },
    setPhoto: (channelId: string, photo: Photo | null) =>
      session
        .call("channels.setPhoto", { channelId: channelId as never, photo })
        .then(putChannel(session))
        .catch(fail),
    deletePost: (messageId: string) =>
      session.call("messages.delete", { messageId: messageId as never }).then(
        () => toast(t("post.deleted")),
        (e: Error) => toast(e.message),
      ),
    /** Reads every post of a feed (a folder's channels, or all of them). */
    markFeedRead: (folderId: string | null) => {
      const unread = feedSources(session.getState().store, folderId).filter((r) => r.unreadPosts > 0 && r.lastPost)
      return Promise.all(
        unread.map(({ channel: { conversationId }, lastPost }) => {
          session.update((s) => markChannelRead(s, conversationId, lastPost!.seq))
          return session.call("conversations.markRead", { conversationId, seq: lastPost!.seq })
        }),
      ).catch(fail)
    },
    setSaved: (messageId: string, saved: boolean) => {
      session.update((s) => applySaved(s, messageId, saved))
      return session.call("feed.setSaved", { messageId: messageId as never, saved }).then(
        () => toast(t(saved ? "post.savedWhere" : "post.unsaved")),
        (e: Error) => {
          session.update((s) => applySaved(s, messageId, !saved))
          toast(e.message)
        },
      )
    },
    /** Saved whole, so each change is built on the one before. */
    setPrefs: (patch: Partial<FeedPrefs>) =>
      saveInTurn(
        inStore<FeedPrefs>(
          session,
          "feedPrefs",
          (st) => st.feedPrefs,
          (st, feedPrefs) => ({ ...st, feedPrefs }),
        ),
        (prefs) => ({ ...prefs, ...patch }),
        (prefs) => session.call("feed.setPrefs", { prefs }),
      ),
  }
}

/** The posts of a channel's main flow, as loaded, oldest first. */
export const postsOf = (store: Store, conversationId: string): ReadonlyArray<Message> =>
  (store.messages[conversationId] ?? []).filter(
    (m) => m.channelId !== null && m.threadRootId === null && m.deletedAt === null,
  )

/** "2,418 subscribers"; `short`, where there is little room: "2.4K subscribers". */
export const subscribersLabel = (c: Channel, short = false) => {
  const label = t("channel.subscribers", { count: c.subscriberCount })
  return short ? label.replace(formatNumber(c.subscriberCount), compact(c.subscriberCount)) : label
}

/** Compact counts for views: 950, 1.9K, 18K. */
export const compact = (n: number) =>
  n < 1000 ? String(n) : n < 10_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : `${Math.round(n / 1000)}K`
