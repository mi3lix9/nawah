import {
  countsUnread,
  type HomeRow,
  type LiveEvent,
  type Message,
  type Person,
  type ThreadSummary,
} from "@nawah/contracts"
import {
  removeAutomation,
  removeConnection,
  upsertAutomation,
  upsertConnection,
  upsertRun,
  upsertTeamRun,
} from "./agents.ts"
import { applyFeedPost, applyFeedPrefs, applySaved, markChannelRead, removeChannel, upsertChannel } from "./channels.ts"
import { applyStorySettings, removeStory, upsertStory } from "./stories.ts"
import { isFromBlocked } from "./contacts.ts"
import { roomLevel } from "./notify.ts"
import { refreshPinned } from "./pins.ts"
import { firstUnread } from "./receipts.ts"
import { withoutPerson } from "./deletedAccount.ts"
import { isCapped } from "./roles.ts"
import { forgetFollowUps, forgetGroupSummaries, forgetSummaries } from "./summaries.ts"
import {
  type GroupView,
  groupOfConversation,
  joinsFlow,
  type Store,
  upsertHomeRow,
  upsertMessage,
  withBotCopy,
} from "./store.ts"

/** What the reducer needs to know about the screen. */
export interface LiveContext {
  /** The conversation on screen; its messages don't count as unread. */
  readonly openConversationId: string | null
}

/** Ids of one person compared across brands (PersonId vs MemberId). */
export const sameId = (a: string | null | undefined, b: string | null | undefined) => a != null && a === b

export const isMainFlow = (m: Message) => m.threadRootId === null || m.alsoSentToRoom

/** A deleted message leaves no trace (Telegram's), unless it starts a thread with replies: then it stays as "Message deleted". */
export const deletedGone = (m: Message) => m.deletedAt !== null && m.replyCount === 0

/** Recounts a Group row from its rooms (SPEC §6: rooms with unread, not messages). */
const recountGroupRow = (home: ReadonlyArray<HomeRow>, view: GroupView, activityAt: number | null) =>
  home.map((row) =>
    row.type === "group" && row.group.id === view.group.id
      ? {
          ...row,
          unreadRooms: view.rooms.filter((r) => r.unread).length,
          mentioned: view.rooms.some((r) => r.mentioned),
          lastActivityAt: activityAt === null ? row.lastActivityAt : Math.max(row.lastActivityAt, activityAt),
        }
      : row,
  )

const setRoomUnread = (view: GroupView, conversationId: string, unread: boolean, mentioned: boolean): GroupView => ({
  ...view,
  rooms: view.rooms.map((r) =>
    r.room.conversationId === conversationId
      ? { ...r, unread, mentioned: unread ? r.mentioned || mentioned : false }
      : r,
  ),
})

/** Whether something somebody else said after `seq` is loaded: I read only up to there. */
const unreadAfter = (store: Store, conversationId: string, seq: number): boolean => {
  const row = store.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
  const last = row?.type === "conversation" ? row.lastMessage : null
  const known = store.messages[conversationId] ?? (last ? [last] : [])
  return firstUnread(known, seq, store.me?.person.id ?? null) !== null
}

/** Marks a conversation read up to `seq` on this device. Its row and its room badge clear once nothing newer is left. */
export const markConversationRead = (store: Store, conversationId: string, seq: number): Store => {
  const conv = store.conversations[conversationId]
  // Whoever reads asks again and again: what is read already leaves the store as it is.
  const further = conv !== undefined && conv.lastReadSeq < seq
  const conversations = further
    ? { ...store.conversations, [conversationId]: { ...conv, lastReadSeq: seq } }
    : store.conversations
  let next: Store = further ? { ...store, conversations } : store
  if (unreadAfter(store, conversationId, seq)) return next
  const inGroup = groupOfConversation(store, conversationId)
  if (inGroup && (inGroup.room.unread || inGroup.room.mentioned)) {
    const view = setRoomUnread(inGroup.view, conversationId, false, false)
    next = { ...next, groups: { ...next.groups, [view.group.id]: view }, home: recountGroupRow(next.home, view, null) }
  }
  const quiet = next.home.every((row) =>
    row.type === "conversation"
      ? row.conversation.id !== conversationId || !(row.unread || row.mentioned)
      : row.singleRoomConversationId !== conversationId || (row.unreadRooms === 0 && !row.badgeRooms && !row.mentioned),
  )
  if (quiet) return next
  const home = next.home.map((row) =>
    row.type === "conversation" && row.conversation.id === conversationId
      ? { ...row, unread: false, mentioned: false }
      : row.type === "group" && row.singleRoomConversationId === conversationId
        ? { ...row, unreadRooms: 0, badgeRooms: row.badgeRooms === null ? null : 0, mentioned: false }
        : row,
  )
  return { ...next, home }
}

/** Newest reply first; the id breaks ties like the server's cursor. */
const byLastReply = (a: Message, b: Message) => b.lastReplyAt! - a.lastReplyAt! || (b.id < a.id ? -1 : 1)

/** A page of `threads.inConversation`: the roots join the conversation's list, their unread flags replace mine. */
export const loadThreadList = (store: Store, conversationId: string, page: ReadonlyArray<ThreadSummary>): Store => {
  const ids = new Set(page.map((t) => t.root.id as string))
  const kept = (store.threadLists[conversationId] ?? []).filter((m) => !ids.has(m.id))
  return {
    ...store,
    threadLists: { ...store.threadLists, [conversationId]: [...kept, ...page.map((t) => t.root)].sort(byLastReply) },
    threadUnread: { ...store.threadUnread, ...Object.fromEntries(page.map((t) => [t.root.id, t.unread])) },
    threadSubscribed: {
      ...store.threadSubscribed,
      ...Object.fromEntries(page.map((t) => [t.root.id, t.subscribed])),
    },
    threadMuted: page.reduce((all, t) => withMute(all, t.root.id, t.mutedUntil), store.threadMuted),
  }
}

const withMute = (muted: Store["threadMuted"], rootId: string, until: number | null): Store["threadMuted"] => {
  if (until !== null) return { ...muted, [rootId]: until }
  const { [rootId]: _gone, ...rest } = muted
  return rest
}

/** I muted a thread until then, or unmuted it (null). */
export const setThreadMuted = (store: Store, rootId: string, until: number | null): Store =>
  (store.threadMuted[rootId] ?? null) === until
    ? store
    : { ...store, threadMuted: withMute(store.threadMuted, rootId, until) }

/**
 * I joined (or left) a thread: from my own click, opening it, or the server's ThreadSubscribed. A joined thread
 * the sidebar's page didn't have (it loads only joined ones) joins its Room's list when its root is known.
 */
export const setThreadSubscribed = (store: Store, rootId: string, subscribed: boolean): Store => {
  if (store.threadSubscribed[rootId] === subscribed) return store
  const next = { ...store, threadSubscribed: { ...store.threadSubscribed, [rootId]: subscribed } }
  const root = subscribed
    ? Object.values(store.messages)
        .flat()
        .find((m) => m.id === rootId)
    : undefined
  return root && root.lastReplyAt !== null ? applyThreadRoot(next, root) : next
}

/** A thread counts as unread for me only while I follow it (Discord-style). */
export const threadIsUnread = (store: Store, rootId: string): boolean =>
  store.threadSubscribed[rootId] === true && store.threadUnread[rootId] === true

export const markThreadReadLocal = (store: Store, rootId: string): Store =>
  store.threadUnread[rootId] ? { ...store, threadUnread: { ...store.threadUnread, [rootId]: false } } : store

/** A root's thread state changed: keep the conversation's thread list in step (a deleted thread has no last reply). */
const applyThreadRoot = (store: Store, root: Message): Store => {
  const list = store.threadLists[root.conversationId]
  if (!list) return store
  const others = list.filter((m) => m.id !== root.id)
  const next = root.lastReplyAt === null ? others : [...others, root].sort(byLastReply)
  return { ...store, threadLists: { ...store.threadLists, [root.conversationId]: next } }
}

/** Drops everything cached of a conversation I can no longer see: its flow, threads, typing and Inbox items. */
const forgetConversation = (store: Store, conversationId: string): Store => {
  const roots = new Set(
    [...(store.messages[conversationId] ?? []), ...(store.threadLists[conversationId] ?? [])].map(
      (m) => m.id as string,
    ),
  )
  const without = <T>(record: Record<string, T>, keys: (k: string) => boolean): Record<string, T> =>
    Object.fromEntries(Object.entries(record).filter(([k]) => !keys(k)))
  const gone = (k: string) => roots.has(k)
  return {
    ...store,
    conversations: without(store.conversations, (k) => k === conversationId),
    messages: without(store.messages, (k) => k === conversationId),
    threadLists: without(store.threadLists, (k) => k === conversationId),
    pins: without(store.pins, (k) => k === conversationId || roots.has(k)),
    threads: without(store.threads, (k) => gone(k) || store.roots[k]?.conversationId === conversationId),
    roots: without(store.roots, (k) => store.roots[k]!.conversationId === conversationId),
    threadUnread: without(store.threadUnread, gone),
    threadSubscribed: without(store.threadSubscribed, gone),
    threadMuted: without(store.threadMuted, gone),
    botThreads: without(store.botThreads, gone),
    typing: without(store.typing, (k) => k === conversationId || roots.has(k)),
    inbox: store.inbox.filter((i) => i.conversationId !== conversationId),
    summaries: forgetSummaries(store.summaries, conversationId),
    followUps: forgetFollowUps(store.followUps, conversationId),
  }
}

const removeThread = (store: Store, conversationId: string, rootId: string): Store => {
  const { [rootId]: _r, ...threads } = store.threads
  const { [rootId]: _u, ...threadUnread } = store.threadUnread
  const { [rootId]: _s, ...threadSubscribed } = store.threadSubscribed
  const flow = store.messages[conversationId]
  const list = store.threadLists[conversationId]
  // The server drops the replies' Inbox items without an event; the badge counts `store.inbox`.
  const replyIds = new Set([
    ...(store.threads[rootId] ?? []).map((m) => m.id),
    ...(flow ?? []).filter((m) => m.threadRootId === rootId).map((m) => m.id),
  ])
  return {
    ...store,
    threads,
    threadUnread,
    threadSubscribed,
    threadMuted: withMute(store.threadMuted, rootId, null),
    inbox: store.inbox.filter((i) => i.messageId === null || !replyIds.has(i.messageId)),
    messages: flow
      ? { ...store.messages, [conversationId]: flow.filter((m) => m.threadRootId !== rootId) }
      : store.messages,
    threadLists: list
      ? { ...store.threadLists, [conversationId]: list.filter((m) => m.id !== rootId) }
      : store.threadLists,
  }
}

/** What a Bot's message says about its thread: a streaming reply works, an open card waits, a final reply ends it. */
const botThreadState = (m: Message): "working" | "needs-you" | null | undefined =>
  m.kind === "bot-reply"
    ? m.streaming
      ? "working"
      : null
    : m.kind === "approval"
      ? m.body === "Needs approval" || m.body === "Asks a question"
        ? "needs-you"
        : "working"
      : undefined

const withBotThread = (store: Store, rootId: string, state: "working" | "needs-you" | null): Store => {
  const { [rootId]: _, ...rest } = store.botThreads
  return { ...store, botThreads: state === null ? rest : { ...rest, [rootId]: state } }
}

/** A Home row's preview after `message`: a deleted one gives way to the newest shown message loaded before it (Telegram's). */
const lastShown = (last: Message | null, message: Message, loaded: ReadonlyArray<Message> | undefined) => {
  if (last && message.seq < last.seq) return last
  if (!deletedGone(message)) return message
  return loaded?.findLast((m) => isMainFlow(m) && m.seq < message.seq && !deletedGone(m)) ?? message
}

const applyMessage = (store: Store, message: Message, ctx: LiveContext): Store => {
  const meId = store.me?.person.id ?? null
  const conversationId = message.conversationId
  const loaded = store.messages[conversationId]
  const wasKnown =
    (loaded?.some((m) => m.id === message.id) ?? false) ||
    Object.values(store.threads).some((list) => list.some((m) => m.id === message.id))

  let next: Store = refreshPinned(store, message)
  if (!message.streaming && store.todos[message.id]) {
    const { [message.id]: _, ...todos } = store.todos
    next = { ...next, todos }
  }
  if (next.roots[message.id]) next = { ...next, roots: { ...next.roots, [message.id]: message } }
  if (isMainFlow(message) && loaded && joinsFlow(loaded, message)) {
    next = { ...next, messages: { ...next.messages, [conversationId]: upsertMessage(loaded, message) } }
  }
  if (message.threadRootId !== null) {
    const replies = next.threads[message.threadRootId]
    if (replies) {
      next = { ...next, threads: { ...next.threads, [message.threadRootId]: upsertMessage(replies, message) } }
    }
    const state = botThreadState(message)
    if (state !== undefined) next = withBotThread(next, message.threadRootId, state)
    // Someone else's new reply: the thread is unread for me until I open it. A fresh reply is never pinned and has no
    // reactions yet, so one that is or has is an old reply the server republished.
    if (
      !wasKnown &&
      !sameId(message.authorId, meId) &&
      message.kind !== "bot-step" &&
      message.kind !== "system" &&
      message.pinnedAt === null &&
      message.reactions.length === 0
    )
      next = { ...next, threadUnread: { ...next.threadUnread, [message.threadRootId]: true } }
  } else {
    next = applyThreadRoot(next, message)
  }
  if (!isMainFlow(message)) return next

  // The newest seq this client already knew of: a republished old message (a thread
  // root whose counters changed, a reaction) is not news.
  const chatRow = next.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
  const knownSeq = Math.max(
    chatRow?.type === "conversation" ? (chatRow.lastMessage?.seq ?? 0) : 0,
    next.conversations[conversationId]?.lastReadSeq ?? 0,
  )
  const counts =
    !wasKnown &&
    message.seq > knownSeq &&
    !sameId(message.authorId, meId) &&
    conversationId !== ctx.openConversationId &&
    message.kind !== "bot-step" &&
    // Group notices (a pin, a join) are never unread, as on the server.
    message.kind !== "system" &&
    message.deletedAt === null &&
    message.editedAt === null &&
    // A room not opened this session has no known seq; a fresh message never has replies
    // or reactions yet, so one that does is an old message the server republished.
    message.replyCount === 0 &&
    message.reactions.length === 0
  // A mention, or a reply quoting my message: the "@" marker.
  const mentionsMe =
    !isFromBlocked(store, message) &&
    (message.mentions.some((m) => sameId(m.memberId, meId)) ||
      (message.replyTo !== null && sameId(message.replyTo.authorId, meId)))

  const inGroup = groupOfConversation(next, conversationId)
  if (inGroup) {
    const view = counts ? setRoomUnread(inGroup.view, conversationId, true, mentionsMe) : inGroup.view
    return {
      ...next,
      groups: { ...next.groups, [view.group.id]: view },
      home: recountGroupRow(next.home, view, message.createdAt),
    }
  }

  return {
    ...next,
    home: next.home.map((row) => {
      if (row.type === "conversation" && row.conversation.id === conversationId) {
        return {
          ...row,
          lastMessage: lastShown(row.lastMessage, message, next.messages[conversationId]),
          unread: row.unread || counts,
          mentioned: row.mentioned || (counts && mentionsMe),
        }
      }
      if (row.type === "group" && row.singleRoomConversationId === conversationId) {
        const own = row.roomNotify.find((r) => r.conversationId === conversationId)
        const badge = countsUnread(
          { unread: counts, mentioned: counts && mentionsMe },
          roomLevel(own?.level ?? null, row.level),
          own?.mutedUntil ?? null,
          message.createdAt,
        )
        return {
          ...row,
          lastActivityAt: Math.max(row.lastActivityAt, message.createdAt),
          unreadRooms: row.unreadRooms > 0 || counts ? 1 : 0,
          badgeRooms: row.badgeRooms === null ? null : row.badgeRooms > 0 || badge ? 1 : 0,
          mentioned: row.mentioned || (counts && mentionsMe),
        }
      }
      return row
    }),
  }
}

/**
 * Drops a Group I'm no longer in and everything cached of its rooms. Groups in common, mentions and search read
 * `store.groups`, so it must not linger there.
 */
export const forgetGroup = (store: Store, groupId: string): Store => {
  const rooms = new Set([
    ...(store.groups[groupId]?.rooms.map((r) => r.room.conversationId as string) ?? []),
    ...Object.values(store.conversations)
      .filter((c) => c.conversation.groupId === groupId)
      .map((c) => c.conversation.id as string),
  ])
  const { [groupId]: _gone, ...groups } = store.groups
  const { [groupId]: _members, ...pageMembers } = store.pageMembers
  return [...rooms].reduce(forgetConversation, {
    ...store,
    groups,
    pageMembers,
    summaries: forgetGroupSummaries(store.summaries, groupId),
    home: store.home.filter((row) =>
      row.type === "group" ? row.group.id !== groupId : !rooms.has(row.conversation.id),
    ),
  })
}

/** "Delete only for me", from this device or another: the message goes from everything loaded (its row follows by itself). */
export const forgetMessage = (store: Store, message: Pick<Message, "id" | "conversationId">): Store => {
  const others = <T extends { readonly id: string }>(list: ReadonlyArray<T>) => list.filter((m) => m.id !== message.id)
  const { conversationId } = message
  const flow = store.messages[conversationId]
  const roots = store.threadLists[conversationId]
  return {
    ...store,
    messages: flow ? { ...store.messages, [conversationId]: others(flow) } : store.messages,
    threads: Object.fromEntries(Object.entries(store.threads).map(([root, replies]) => [root, others(replies)])),
    threadLists: roots ? { ...store.threadLists, [conversationId]: others(roots) } : store.threadLists,
    roots: Object.fromEntries(Object.entries(store.roots).filter(([id]) => id !== message.id)),
    pins: Object.fromEntries(
      Object.entries(store.pins).map(([k, f]) => [
        k,
        { ...f, pins: f.pins.filter((x) => x.message.id !== message.id) },
      ]),
    ),
    // A Post I reported, or that a report hides.
    feed: Object.fromEntries(Object.entries(store.feed).map(([key, posts]) => [key, others(posts)])),
    // An approval or a Bot request still waits for my answer.
    inbox: store.inbox.filter((i) => i.messageId !== message.id || (i.kind !== "mention" && i.kind !== "reply")),
    home: store.home.map((row) =>
      row.type === "conversation" && row.lastMessage?.id === message.id
        ? { ...row, lastMessage: (flow ? others(flow) : []).findLast((m) => isMainFlow(m) && !deletedGone(m)) ?? null }
        : row,
    ),
  }
}

/** A Group's row carries my levels and mutes of its Rooms: the loaded Group takes them (from another device, say). */
const withRoomNotify = (store: Store, row: HomeRow): Store => {
  const view = row.type === "group" ? store.groups[row.group.id] : undefined
  if (row.type !== "group" || !view) return store
  const own = new Map(row.roomNotify.map((r) => [r.conversationId as string, r]))
  const rooms = view.rooms.map((r) => {
    const mine = own.get(r.room.conversationId)
    return { ...r, level: mine?.level ?? null, mutedUntil: mine?.mutedUntil ?? null }
  })
  return { ...store, groups: { ...store.groups, [row.group.id]: { ...view, rooms } } }
}

/** Folds one server event into the store. Pure: no clocks, no ids. */
export const applyLive = (store: Store, event: LiveEvent, ctx: LiveContext): Store => {
  switch (event._tag) {
    case "MessageUpserted":
      if (event.message.hidden) return forgetMessage(store, event.message)
      return applyFeedPost(applyMessage(endTyping(store, event.message), event.message, ctx), event.message)
    case "ThreadDeleted":
      return removeThread(store, event.conversationId, event.rootMessageId)
    case "ThreadSubscribed":
      return setThreadMuted(
        setThreadSubscribed(store, event.rootMessageId, event.subscribed),
        event.rootMessageId,
        event.mutedUntil,
      )
    case "Read": {
      const { marker } = event
      return sameId(marker.memberId, store.me?.person.id)
        ? markChannelRead(
            markConversationRead(store, marker.conversationId, marker.seq),
            marker.conversationId,
            marker.seq,
          )
        : store
    }
    case "ReceiptChanged": {
      const conv = store.conversations[event.conversationId]
      if (!conv) return store
      const { receipt } = event
      const old = conv.receipts.find((r) => r.memberId === receipt.memberId)
      // Marks only go up: a late event never un-reads.
      const merged = {
        ...receipt,
        deliveredSeq: Math.max(old?.deliveredSeq ?? 0, receipt.deliveredSeq),
        readSeq: Math.max(old?.readSeq ?? 0, receipt.readSeq),
      }
      const receipts = old ? conv.receipts.map((r) => (r === old ? merged : r)) : [...conv.receipts, merged]
      return { ...store, conversations: { ...store.conversations, [event.conversationId]: { ...conv, receipts } } }
    }
    case "HomeRowUpserted": {
      const next = withRoomNotify({ ...store, home: upsertHomeRow(store.home, event.row) }, event.row)
      if (event.row.type !== "conversation") return next
      // An open Chat follows its row: a request that was accepted.
      const { conversation } = event.row
      const open = store.conversations[conversation.id]
      return open
        ? { ...next, conversations: { ...store.conversations, [conversation.id]: { ...open, conversation } } }
        : next
    }
    case "HomeRowRemoved": {
      if (event.groupId) return forgetGroup(store, event.groupId)
      const home = store.home.filter((row) => row.type === "group" || row.conversation.id !== event.conversationId)
      // A room I lost (a role or an overwrite took `ViewRoom`): forget what was cached of it.
      return event.conversationId === null
        ? { ...store, home }
        : forgetConversation({ ...store, home }, event.conversationId)
    }
    case "GroupChanged": {
      const home = store.home.map((row) =>
        row.type === "group" && row.group.id === event.group.id
          ? {
              ...row,
              group: event.group,
              singleRoomConversationId: event.rooms.length === 1 ? event.rooms[0]!.conversationId : null,
            }
          : row,
      )
      const view = store.groups[event.group.id]
      if (!view) return { ...store, home }
      const known = new Map(view.rooms.map((r) => [r.room.id as string, r]))
      // A deleted room's Inbox items go with it on the server, without an event; the badge counts `store.inbox`.
      const kept = new Set(event.rooms.map((r) => r.conversationId as string))
      const gone = new Set(view.rooms.map((r) => r.room.conversationId as string).filter((c) => !kept.has(c)))
      return {
        ...store,
        home,
        inbox: gone.size
          ? store.inbox.filter((i) => i.conversationId === null || !gone.has(i.conversationId))
          : store.inbox,
        groups: {
          ...store.groups,
          [event.group.id]: {
            ...view,
            group: event.group,
            sections: event.sections,
            channelLinks: event.channelLinks,
            rooms: event.rooms.map((room) => ({
              room,
              unread: known.get(room.id)?.unread ?? false,
              mentioned: known.get(room.id)?.mentioned ?? false,
              level: known.get(room.id)?.level ?? null,
              mutedUntil: known.get(room.id)?.mutedUntil ?? null,
              // A room that's new here has what the Group gives until `groups.get` is asked again.
              myPermissions: known.get(room.id)?.myPermissions ?? view.myPermissions,
            })),
          },
        },
      }
    }
    case "MemberChanged": {
      // I left or was removed: the Group goes from this device (its home row goes with HomeRowRemoved).
      if (event.removed && sameId(event.member.memberId, store.me?.person.id))
        return forgetGroup(store, event.member.groupId)
      const view = store.groups[event.member.groupId]
      if (!view) return store
      const others = view.members.filter((m) => m.memberId !== event.member.memberId)
      const { [event.member.memberId]: _was, ...paged } = store.pageMembers[view.group.id] ?? {}
      return {
        ...store,
        pageMembers: {
          ...store.pageMembers,
          [view.group.id]: event.removed ? paged : { ...paged, [event.member.memberId]: event.member },
        },
        groups: {
          ...store.groups,
          [view.group.id]: {
            ...view,
            capped: isCapped(view),
            members: event.removed ? others : [...others, event.member],
          },
        },
      }
    }
    case "PresenceChanged": {
      const row = { presence: event.presence, dnd: event.dnd, custom: event.custom, lastSeen: event.lastSeen }
      const me = store.me
      return {
        ...store,
        presence: { ...store.presence, [event.memberId]: row },
        me:
          me && sameId(me.person.id, event.memberId)
            ? { ...me, status: { ...me.status, ...row, dndUntil: event.dndUntil } }
            : me,
      }
    }
    case "PersonChanged": {
      const { person: incoming } = event
      if (incoming.deleted) return withoutPerson(store, incoming)
      // The event can't know how I name them: my own `contact` stays.
      const swap = <T extends { person: Person }>(p: T): T =>
        p.person.id === incoming.id ? { ...p, person: { ...incoming, contact: p.person.contact } } : p
      const swapMembers = <T extends { members: { people: ReadonlyArray<{ person: Person }> } }>(x: T): T => ({
        ...x,
        members: { ...x.members, people: x.members.people.map(swap) },
      })
      return {
        ...store,
        me: store.me && swap(store.me),
        home: store.home.map((row) => (row.type === "conversation" ? swapMembers(row) : row)),
        conversations: Object.fromEntries(Object.entries(store.conversations).map(([k, v]) => [k, swapMembers(v)])),
        contacts: store.contacts.map(swap),
        blocked: store.blocked.map(swap),
      }
    }
    case "Typing": {
      const where = typingWhere(event)
      const current = store.typing[where] ?? {}
      const token = (current[event.memberId] ?? 0) + 1
      return {
        ...store,
        typing: { ...store.typing, [where]: { ...current, [event.memberId]: token } },
      }
    }
    case "BotStatusChanged": {
      const { bot, status } = event
      const next = {
        ...store,
        botStatus: { ...store.botStatus, [status.botId]: status },
        bots: store.bots.map((b) => (b.bot.id === status.botId ? { ...b, status } : b)),
      }
      if (!bot) return next
      // A Bot of mine made on another device joins my list.
      const added = sameId(bot.ownerId, store.me?.person.id) && !store.bots.some((b) => b.bot.id === bot.id)
      return withBotCopy(added ? { ...next, bots: [...next.bots, { bot, status }] } : next, bot)
    }
    case "RunnerStatusChanged":
      return store
    case "BotStep":
      return {
        ...store,
        steps: {
          ...store.steps,
          [event.replyMessageId]: [...(store.steps[event.replyMessageId] ?? []), event.step],
        },
      }
    case "BotTodos":
      return { ...store, todos: { ...store.todos, [event.replyMessageId]: event.items } }
    case "ApprovalUpserted":
      return { ...store, approvals: { ...store.approvals, [event.approval.id]: event.approval } }
    case "InboxCreated":
      return store.inbox.some((i) => i.id === event.item.id) ? store : { ...store, inbox: [event.item, ...store.inbox] }
    case "FoldersChanged":
      return { ...store, folders: event.state }
    case "AutomationUpserted":
      return upsertAutomation(store, event.automation)
    case "AutomationRemoved":
      return removeAutomation(store, event.id, event.botId)
    case "AutomationRunUpserted":
      return upsertRun(store, event.run)
    case "TeamRunUpserted":
      return upsertTeamRun(store, event.run)
    case "ConnectionUpserted":
      return upsertConnection(store, event.connection)
    case "ConnectionRemoved":
      return removeConnection(store, event.id, event.groupId)
    case "StatusRulesChanged":
      return { ...store, statusRules: event.state }
    case "ChannelUpserted":
      return upsertChannel(store, event.row)
    case "ChannelRemoved":
      return removeChannel(store, event.channelId)
    case "FeedPrefsChanged":
      return applyFeedPrefs(store, event.prefs)
    case "SavedPostChanged":
      return applySaved(store, event.messageId, event.saved)
    case "StoryUpserted":
      return upsertStory(store, event.story)
    case "StoryRemoved":
      return removeStory(store, event.storyId, event.owner)
    case "StorySettingsChanged":
      return applyStorySettings(store, event.settings)
  }
}

/** Where a Typing event shows: its thread when it has one, else the conversation's main flow. */
export const typingWhere = (event: { readonly conversationId: string; readonly threadRootId: string | null }) =>
  event.threadRootId ?? event.conversationId

/** Who said something no longer types it. A change to an older message (a reaction, an edit) says nothing new. */
const endTyping = (store: Store, m: Message): Store => {
  const where = typingWhere(m)
  const token = store.typing[where]?.[m.authorId]
  const list = m.threadRootId === null ? store.messages[m.conversationId] : store.threads[m.threadRootId]
  return token === undefined || (list ?? []).some((x) => x.id === m.id || x.seq > m.seq)
    ? store
    : expireTyping(store, where, m.authorId, token)
}

/** Drops a typing entry (`where`: a conversationId or a thread root id) unless a newer Typing event replaced it. */
export const expireTyping = (store: Store, where: string, memberId: string, token: number): Store => {
  const current = store.typing[where]
  if (!current || current[memberId] !== token) return store
  const { [memberId]: _, ...rest } = current
  return { ...store, typing: { ...store.typing, [where]: rest } }
}
