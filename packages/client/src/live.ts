import type { HomeRow, LiveEvent, Message, Person } from "@nawah/contracts"
import { type GroupView, groupOfConversation, type Store, upsertHomeRow, upsertMessage } from "./store.ts"

/** What the reducer needs to know about the screen. */
export interface LiveContext {
  /** The conversation on screen; its messages don't count as unread. */
  readonly openConversationId: string | null
}

/** Ids of one person compared across brands (PersonId vs MemberId). */
export const sameId = (a: string | null | undefined, b: string | null | undefined) => a != null && a === b

export const isMainFlow = (m: Message) => m.threadRootId === null || m.alsoSentToRoom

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

/** Marks a conversation read on this device: its row and its room badge clear. */
export const markConversationRead = (store: Store, conversationId: string, seq: number): Store => {
  let next: Store = store
  const inGroup = groupOfConversation(store, conversationId)
  if (inGroup) {
    const view = setRoomUnread(inGroup.view, conversationId, false, false)
    next = { ...next, groups: { ...next.groups, [view.group.id]: view }, home: recountGroupRow(next.home, view, null) }
  }
  const home = next.home.map((row) =>
    row.type === "conversation" && row.conversation.id === conversationId
      ? { ...row, unread: false, mentioned: false }
      : row.type === "group" && row.singleRoomConversationId === conversationId
        ? { ...row, unreadRooms: 0, mentioned: false }
        : row,
  )
  const conv = next.conversations[conversationId]
  return {
    ...next,
    home,
    conversations: conv
      ? { ...next.conversations, [conversationId]: { ...conv, lastReadSeq: Math.max(conv.lastReadSeq, seq) } }
      : next.conversations,
  }
}

const applyMessage = (store: Store, message: Message, ctx: LiveContext): Store => {
  const meId = store.me?.person.id ?? null
  const conversationId = message.conversationId
  const loaded = store.messages[conversationId]
  const wasKnown =
    (loaded?.some((m) => m.id === message.id) ?? false) ||
    Object.values(store.threads).some((list) => list.some((m) => m.id === message.id))

  let next: Store = store
  if (!message.streaming && store.todos[message.id]) {
    const { [message.id]: _, ...todos } = store.todos
    next = { ...next, todos }
  }
  if (isMainFlow(message) && loaded) {
    next = { ...next, messages: { ...next.messages, [conversationId]: upsertMessage(loaded, message) } }
  }
  if (message.threadRootId !== null) {
    const replies = next.threads[message.threadRootId]
    if (replies) {
      next = { ...next, threads: { ...next.threads, [message.threadRootId]: upsertMessage(replies, message) } }
    }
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
    message.deletedAt === null &&
    message.editedAt === null &&
    // A room not opened this session has no known seq; a fresh message never has replies
    // or reactions yet, so one that does is an old message the server republished.
    message.replyCount === 0 &&
    message.reactions.length === 0
  const mentionsMe = message.mentions.some((m) => sameId(m.memberId, meId))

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
          lastMessage: !row.lastMessage || message.seq >= row.lastMessage.seq ? message : row.lastMessage,
          unread: row.unread || counts,
          mentioned: row.mentioned || (counts && mentionsMe),
        }
      }
      if (row.type === "group" && row.singleRoomConversationId === conversationId) {
        return {
          ...row,
          lastActivityAt: Math.max(row.lastActivityAt, message.createdAt),
          unreadRooms: row.unreadRooms > 0 || counts ? 1 : 0,
          mentioned: row.mentioned || (counts && mentionsMe),
        }
      }
      return row
    }),
  }
}

/** Folds one server event into the store. Pure: no clocks, no ids. */
export const applyLive = (store: Store, event: LiveEvent, ctx: LiveContext): Store => {
  switch (event._tag) {
    case "MessageUpserted":
      return applyMessage(store, event.message, ctx)
    case "Read": {
      const { marker } = event
      return sameId(marker.memberId, store.me?.person.id)
        ? markConversationRead(store, marker.conversationId, marker.seq)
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
    case "HomeRowUpserted":
      return { ...store, home: upsertHomeRow(store.home, event.row) }
    case "HomeRowRemoved":
      return {
        ...store,
        home: store.home.filter((row) =>
          row.type === "group" ? row.group.id !== event.groupId : row.conversation.id !== event.conversationId,
        ),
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
      return {
        ...store,
        home,
        groups: {
          ...store.groups,
          [event.group.id]: {
            ...view,
            group: event.group,
            sections: event.sections,
            rooms: event.rooms.map((room) => ({
              room,
              unread: known.get(room.id)?.unread ?? false,
              mentioned: known.get(room.id)?.mentioned ?? false,
            })),
          },
        },
      }
    }
    case "MemberChanged": {
      const view = store.groups[event.member.groupId]
      if (!view) return store
      const others = view.members.filter((m) => m.memberId !== event.member.memberId)
      return {
        ...store,
        groups: {
          ...store.groups,
          [view.group.id]: { ...view, members: event.removed ? others : [...others, event.member] },
        },
      }
    }
    case "PresenceChanged": {
      const row = { presence: event.presence, dnd: event.dnd, custom: event.custom }
      const me = store.me
      return {
        ...store,
        presence: { ...store.presence, [event.memberId]: row },
        me: me && sameId(me.person.id, event.memberId) ? { ...me, status: { ...me.status, ...row } } : me,
      }
    }
    case "PersonChanged": {
      const { person } = event
      const swap = <T extends { person: Person }>(p: T): T => (p.person.id === person.id ? { ...p, person } : p)
      const swapMembers = <T extends { members: { people: ReadonlyArray<{ person: Person }> } }>(x: T): T => ({
        ...x,
        members: { ...x.members, people: x.members.people.map(swap) },
      })
      return {
        ...store,
        me: store.me && swap(store.me),
        home: store.home.map((row) => (row.type === "conversation" ? swapMembers(row) : row)),
        conversations: Object.fromEntries(Object.entries(store.conversations).map(([k, v]) => [k, swapMembers(v)])),
      }
    }
    case "Typing": {
      const current = store.typing[event.conversationId] ?? {}
      const token = (current[event.memberId] ?? 0) + 1
      return {
        ...store,
        typing: { ...store.typing, [event.conversationId]: { ...current, [event.memberId]: token } },
      }
    }
    case "BotStatusChanged":
      return {
        ...store,
        botStatus: { ...store.botStatus, [event.status.botId]: event.status },
        bots: store.bots.map((b) => (b.bot.id === event.status.botId ? { ...b, status: event.status } : b)),
      }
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
  }
}

/** Drops a typing entry unless a newer Typing event replaced it. */
export const expireTyping = (store: Store, conversationId: string, memberId: string, token: number): Store => {
  const current = store.typing[conversationId]
  if (!current || current[memberId] !== token) return store
  const { [memberId]: _, ...rest } = current
  return { ...store, typing: { ...store.typing, [conversationId]: rest } }
}
