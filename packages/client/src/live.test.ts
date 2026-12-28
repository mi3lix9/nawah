import { type Approval, MESSAGE_AGENT_DEFAULTS, type Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { FakeDb } from "./fake/db.ts"
import { applyLive, expireTyping, loadThreadList, threadIsUnread, markThreadReadLocal } from "./live.ts"
import { emptyStore, type Store } from "./store.ts"
import { unreadInbox } from "./select.ts"

const T0 = 1_760_000_000_000

/** A store as the app has it after opening Nawah Team, with every room read. */
const teamStore = (): { db: FakeDb; store: Store } => {
  const db = new FakeDb(() => T0)
  const view = db.groupInfo("g_team")
  const read = { ...view, rooms: view.rooms.map((r) => ({ ...r, unread: false, mentioned: false })) }
  const home = db
    .homeRows()
    .map((row) =>
      row.type === "group" && row.group.id === "g_team" ? { ...row, unreadRooms: 0, mentioned: false } : row,
    )
  return {
    db,
    store: {
      ...emptyStore,
      me: { person: db.people.get("p_ali")!, status: db.status.get("p_ali")! },
      home,
      groups: { g_team: read },
    },
  }
}

it("a Bot's new look reaches its row in the chat list too", () => {
  const { db, store } = teamStore()
  const { bot, status } = { bot: { ...db.bots.get("b_atlas")!, avatar: null }, status: db.botStatus.get("b_atlas")! }
  const looks = (s: Store) =>
    s.home.flatMap((r) => (r.type === "conversation" ? r.members.bots : [])).filter((b) => b.bot.id === bot.id)
  assert.isNotEmpty(looks(store).filter((b) => b.bot.avatar !== null))
  const next = applyLive(store, { _tag: "BotStatusChanged", status, bot }, none)
  assert.isEmpty(looks(next).filter((b) => b.bot.avatar !== null))
})

let seq = 100
const msg = (over: Partial<Message> & Pick<Message, "conversationId" | "authorId">): Message => ({
  ...MESSAGE_AGENT_DEFAULTS,
  id: `m_${seq++}` as Message["id"],
  seq: seq,
  kind: "text",
  body: "hi",
  threadRootId: null,
  threadTitle: null,
  tags: [],
  channelId: null,
  signature: null,
  views: null,
  threadClosedAt: null,
  threadClosedBy: null,
  alsoSentToRoom: false,
  replyTo: null,
  forwardedFromName: null,
  deciderId: null,
  story: null,
  mentions: [],
  stickers: [],
  reactions: [],
  replyCount: 0,
  lastReplyAt: null,
  botTurnId: null,
  ref: null,
  content: null,
  streaming: false,
  editedAt: null,
  deletedAt: null,
  createdAt: T0,
  pinnedAt: null,
  pinnedBy: null,
  linkPreview: null,
  pageImages: [],
  ...over,
})

const roomConv = (store: Store, name: string) =>
  store.groups["g_team"]!.rooms.find((r) => r.room.name === name)!.room.conversationId
const teamRow = (store: Store) => {
  const row = store.home.find((r) => r.type === "group" && r.group.id === "g_team")
  if (row?.type !== "group") throw new Error("no team row")
  return row
}
const none = { openConversationId: null }

describe("applyLive", () => {
  it.effect("GroupChanged renames the Group on Home and in the sidebar, and keeps singleRoom in step", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const view = store.groups["g_team"]!
      const group = { ...view.group, name: "Team", photoUpdatedAt: T0 }
      const one = [view.rooms[0]!.room]
      store = applyLive(
        store,
        { _tag: "GroupChanged", group, sections: view.sections, rooms: one, channelLinks: [] },
        none,
      )
      assert.strictEqual(teamRow(store).group.name, "Team")
      assert.strictEqual(teamRow(store).group.photoUpdatedAt, T0)
      assert.strictEqual(teamRow(store).singleRoomConversationId, one[0]!.conversationId)
      assert.strictEqual(store.groups["g_team"]!.group.name, "Team")
    }),
  )

  it.effect("GroupChanged drops a deleted room's Inbox items and keeps the rest", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const view = store.groups["g_team"]!
      const [kept, deleted] = view.rooms.map((r) => r.room)
      const item = (id: string, conversationId: string | null) =>
        ({ id, conversationId, messageId: null, readAt: null, kind: "mention" }) as unknown as Store["inbox"][number]
      store = {
        ...store,
        inbox: [item("i_kept", kept!.conversationId), item("i_gone", deleted!.conversationId), item("i_none", null)],
      }
      const rooms = view.rooms.map((r) => r.room).filter((r) => r.id !== deleted!.id)
      store = applyLive(
        store,
        { _tag: "GroupChanged", group: view.group, sections: view.sections, rooms, channelLinks: [] },
        none,
      )
      assert.deepStrictEqual(
        store.inbox.map((i) => i.id),
        ["i_kept", "i_none"],
      )
    }),
  )

  it.effect("leaving or being removed forgets the Group and its rooms, so it isn't in common or searchable", () =>
    Effect.sync(() => {
      const start = teamStore().store
      const view = start.groups["g_team"]!
      const design = roomConv(start, "design")
      const root = msg({ conversationId: design as never, authorId: "p_sara" as never, replyCount: 1 })
      const reply = msg({ conversationId: design as never, authorId: "p_sara" as never, threadRootId: root.id })
      const item = { id: "i_1", conversationId: design, kind: "mention" } as unknown as Store["inbox"][number]
      const loaded: Store = {
        ...start,
        conversations: {
          [design]: { conversation: { id: design, groupId: "g_team" }, members: {}, lastReadSeq: 0, receipts: [] },
        } as never,
        messages: { [design]: [root] },
        threads: { [root.id]: [reply] },
        threadSubscribed: { [root.id]: true },
        inbox: [item],
      }
      const removed = applyLive(
        loaded,
        {
          _tag: "MemberChanged",
          member: { groupId: view.group.id, memberId: "p_ali" as never, role: "member", joinedAt: T0, roleIds: [] },
          removed: true,
        },
        none,
      )
      const left = applyLive(loaded, { _tag: "HomeRowRemoved", conversationId: null, groupId: view.group.id }, none)
      for (const s of [removed, left]) {
        assert.isUndefined(s.groups["g_team"])
        assert.isUndefined(s.conversations[design])
        assert.isUndefined(s.messages[design])
        assert.isUndefined(s.threads[root.id])
        assert.isUndefined(s.threadSubscribed[root.id])
        assert.deepStrictEqual(s.inbox, [])
        assert.notOk(s.home.some((r) => r.type === "group" && r.group.id === "g_team"))
      }
      // Someone else leaving only drops them from the member list.
      const other = applyLive(
        loaded,
        {
          _tag: "MemberChanged",
          member: { groupId: view.group.id, memberId: "p_sara" as never, role: "member", joinedAt: T0, roleIds: [] },
          removed: true,
        },
        none,
      )
      assert.ok(other.groups["g_team"])
      assert.ok(other.messages[design])
    }),
  )

  it.effect("GroupChanged updates the Home row even when the Group view is not loaded", () =>
    Effect.sync(() => {
      let { store, db } = teamStore()
      store = { ...store, groups: {} }
      const info = db.groupInfo("g_family")
      const group = { ...info.group, name: "Family" }
      const rooms = info.rooms.map((r) => r.room)
      store = applyLive(store, { _tag: "GroupChanged", group, sections: [], rooms, channelLinks: [] }, none)
      const row = store.home.find((r) => r.type === "group" && r.group.id === "g_family")
      assert.ok(row?.type === "group")
      assert.strictEqual(row.group.name, "Family")
      assert.strictEqual(row.singleRoomConversationId, rooms[0]!.conversationId)
    }),
  )

  it.effect("a Group row counts rooms with unread messages, not messages (SPEC §6)", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const design = roomConv(store, "design")
      const bugs = roomConv(store, "bugs")
      const hassan = "p_hassan" as Message["authorId"]

      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: hassan }) },
        none,
      )
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: hassan }) },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 1, "two messages in one room count once")
      assert.isFalse(teamRow(store).mentioned)

      store = applyLive(
        store,
        {
          _tag: "MessageUpserted",
          message: msg({
            conversationId: bugs,
            authorId: hassan,
            body: "@ali look",
            mentions: [{ memberId: "p_ali" as never, start: 0, end: 4 }],
          }),
        },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 2)
      assert.isTrue(teamRow(store).mentioned, "an @ in any room marks the Group")
      assert.isTrue(store.groups["g_team"]!.rooms.find((r) => r.room.conversationId === bugs)!.mentioned)
    }),
  )

  it.effect("a reply quoting my message marks the Group with @", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const design = roomConv(store, "design")
      const hassan = "p_hassan" as Message["authorId"]
      const replyTo = { id: "m_mine" as never, authorId: "p_ali" as never, excerpt: "mine", deleted: false }
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: hassan, replyTo }) },
        none,
      )
      assert.isTrue(teamRow(store).mentioned)
    }),
  )

  it.effect("my own messages and the open room don't count as unread", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const general = roomConv(store, "general")
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: general, authorId: "p_ali" as never }) },
        none,
      )
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: general, authorId: "p_hassan" as never }) },
        { openConversationId: general },
      )
      assert.strictEqual(teamRow(store).unreadRooms, 0)
    }),
  )

  it.effect(
    "an old message that changes doesn't stand alone before the loaded ones: the pages between would be lost",
    () =>
      Effect.sync(() => {
        let { store } = teamStore()
        const design = roomConv(store, "design")
        const [old, first, last] = [1, 2, 3].map(() => msg({ conversationId: design, authorId: "p_hassan" as never }))
        store = { ...store, messages: { ...store.messages, [design]: [first!, last!] }, roots: { [old!.id]: old! } }
        const put = (message: Message) => (store = applyLive(store, { _tag: "MessageUpserted", message }, none))
        const pinned = { ...old!, pinnedAt: 5 }
        put(pinned)
        assert.deepStrictEqual(
          store.messages[design]!.map((m) => m.id),
          [first!.id, last!.id],
        )
        // The open Thread it starts follows it.
        assert.strictEqual(store.roots[old!.id]!.pinnedAt, 5)
        put({ ...first!, body: "changed" })
        assert.strictEqual(store.messages[design]![0]!.body, "changed")
        store = applyLive(store, { _tag: "HomeRowRemoved", conversationId: design as never, groupId: null }, none)
        assert.deepStrictEqual(store.roots, {})
      }),
  )

  it.effect("a Read marker before the newest message leaves the room unread, and says how far I read", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const design = roomConv(store, "design")
      const first = msg({ conversationId: design, authorId: "p_hassan" as never })
      store = { ...store, messages: { ...store.messages, [design]: [] } }
      for (const message of [first, msg({ conversationId: design, authorId: "p_hassan" as never })])
        store = applyLive(store, { _tag: "MessageUpserted", message }, none)
      const read = (seq: number) =>
        applyLive(
          store,
          { _tag: "Read", marker: { conversationId: design as never, memberId: "p_ali" as never, seq } },
          none,
        )
      assert.strictEqual(teamRow(read(first.seq)).unreadRooms, 1)
      assert.strictEqual(teamRow(read(999)).unreadRooms, 0)
    }),
  )

  it.effect("my Read marker clears the room and recounts the Group", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const design = roomConv(store, "design")
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: "p_hassan" as never }) },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 1)
      store = applyLive(
        store,
        { _tag: "Read", marker: { conversationId: design as never, memberId: "p_ali" as never, seq: 999 } },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 0)
      // someone else's read marker changes nothing
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: "p_hassan" as never }) },
        none,
      )
      store = applyLive(
        store,
        { _tag: "Read", marker: { conversationId: design as never, memberId: "p_hassan" as never, seq: 999 } },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 1)
    }),
  )

  it.effect("a streamed Bot reply stays one message and ends with the final text", () =>
    Effect.sync(() => {
      const conv = "c_bot" as Message["conversationId"]
      let store: Store = { ...emptyStore, messages: { [conv]: [] } }
      const base = msg({
        conversationId: conv,
        authorId: "b_atlas" as never,
        kind: "bot-reply",
        body: "",
        streaming: true,
      })
      for (const body of ["On", "On it.", "On it. Looking"]) {
        store = applyLive(store, { _tag: "MessageUpserted", message: { ...base, body } }, none)
      }
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: { ...base, body: "On it. Looking now.", streaming: false } },
        none,
      )
      const list = store.messages[conv]!
      assert.strictEqual(list.length, 1)
      assert.strictEqual(list[0]!.body, "On it. Looking now.")
      assert.isFalse(list[0]!.streaming)
    }),
  )

  it.effect("an approval decision updates the card's approval", () =>
    Effect.sync(() => {
      const pending: Approval = {
        id: "a_1" as never,
        botId: "b_atlas" as never,
        turnId: "t_1" as never,
        conversationId: "c_bot" as never,
        t3RequestId: "r_1" as never,
        tool: "Bash",
        summary: "Run the test suite",
        detail: "bun run test",
        questions: null,
        answers: null,
        state: "pending",
        decidedBy: null,
        decidedAt: null,
        createdAt: T0,
        reason: null,
        similar: null,
        action: null,
        groupId: null,
      }
      let store = applyLive(emptyStore, { _tag: "ApprovalUpserted", approval: pending }, none)
      assert.strictEqual(store.approvals["a_1"]!.state, "pending")
      store = applyLive(
        store,
        {
          _tag: "ApprovalUpserted",
          approval: { ...pending, state: "allowed", decidedBy: "p_ali" as never, decidedAt: T0 + 5 },
        },
        none,
      )
      assert.strictEqual(store.approvals["a_1"]!.state, "allowed")
      assert.strictEqual(Object.keys(store.approvals).length, 1)
    }),
  )

  it.effect("a reply's to-do list is replaced whole and cleared when the reply stops streaming", () =>
    Effect.sync(() => {
      const conv = "c_bot" as Message["conversationId"]
      const reply = msg({ conversationId: conv, authorId: "b_atlas" as never, kind: "bot-reply", streaming: true })
      const todos = (items: ReadonlyArray<{ text: string; status: "pending" | "running" | "completed" }>) =>
        ({ _tag: "BotTodos", botId: "b_atlas", turnId: "t_1", replyMessageId: reply.id, items }) as const
      let store: Store = { ...emptyStore, messages: { [conv]: [reply] } }
      store = applyLive(store, todos([{ text: "Read", status: "running" }]) as never, none)
      store = applyLive(
        store,
        todos([
          { text: "Read", status: "completed" },
          { text: "Fix", status: "running" },
        ]) as never,
        none,
      )
      assert.deepStrictEqual(
        store.todos[reply.id]?.map((i) => i.status),
        ["completed", "running"],
      )
      store = applyLive(store, { _tag: "MessageUpserted", message: { ...reply, body: "Done" } }, none)
      assert.strictEqual(store.todos[reply.id]?.length, 2, "still streaming: kept")
      store = applyLive(store, { _tag: "MessageUpserted", message: { ...reply, body: "Done", streaming: false } }, none)
      assert.isUndefined(store.todos[reply.id])
    }),
  )

  it.effect("thread replies go to their thread, not the main flow, unless also sent to the room", () =>
    Effect.sync(() => {
      const conv = "c_x" as Message["conversationId"]
      const root = msg({ conversationId: conv, authorId: "p_ali" as never })
      let store: Store = { ...emptyStore, messages: { [conv]: [root] }, threads: { [root.id]: [] } }
      store = applyLive(
        store,
        {
          _tag: "MessageUpserted",
          message: msg({ conversationId: conv, authorId: "p_omar" as never, threadRootId: root.id }),
        },
        none,
      )
      assert.strictEqual(store.messages[conv]!.length, 1)
      assert.strictEqual(store.threads[root.id]!.length, 1)
      store = applyLive(
        store,
        {
          _tag: "MessageUpserted",
          message: msg({
            conversationId: conv,
            authorId: "p_omar" as never,
            threadRootId: root.id,
            alsoSentToRoom: true,
          }),
        },
        none,
      )
      assert.strictEqual(store.messages[conv]!.length, 2)
      assert.strictEqual(store.threads[root.id]!.length, 2)
    }),
  )

  it.effect(
    "thread lists: load, a reply from someone else marks unread, close keeps it listed, delete removes it",
    () =>
      Effect.sync(() => {
        const conv = "c_t" as Message["conversationId"]
        const root = msg({ conversationId: conv, authorId: "p_ali" as never, replyCount: 1, lastReplyAt: T0 })
        const older = msg({ conversationId: conv, authorId: "p_omar" as never, replyCount: 1, lastReplyAt: T0 - 10 })
        const me = { person: { id: "p_ali" }, status: {} } as unknown as Store["me"]
        let store: Store = { ...emptyStore, me, messages: { [conv]: [older, root] } }
        store = loadThreadList(store, conv, [
          { root: older, unread: false, subscribed: false, mutedUntil: null },
          { root, unread: false, subscribed: true, mutedUntil: null },
        ])
        assert.deepStrictEqual(
          store.threadLists[conv]!.map((m) => m.id),
          [root.id, older.id],
        )

        const reply = msg({ conversationId: conv, authorId: "p_omar" as never, threadRootId: older.id })
        store = applyLive(store, { _tag: "MessageUpserted", message: reply }, none)
        store = applyLive(
          store,
          { _tag: "MessageUpserted", message: { ...older, replyCount: 2, lastReplyAt: T0 + 5 } },
          none,
        )
        assert.strictEqual(store.threadUnread[older.id], true)
        // Unread counts only for a thread I follow; ThreadSubscribed flips it.
        assert.isFalse(threadIsUnread(store, older.id))
        store = applyLive(
          store,
          {
            _tag: "ThreadSubscribed",
            conversationId: conv,
            rootMessageId: older.id,
            subscribed: true,
            mutedUntil: null,
          },
          none,
        )
        assert.isTrue(threadIsUnread(store, older.id))
        store = applyLive(
          store,
          {
            _tag: "ThreadSubscribed",
            conversationId: conv,
            rootMessageId: older.id,
            subscribed: false,
            mutedUntil: null,
          },
          none,
        )
        assert.isFalse(threadIsUnread(store, older.id))
        // Joining a thread the list didn't have (the sidebar loads only joined ones) adds its root.
        const other = msg({ conversationId: conv, authorId: "p_omar" as never, replyCount: 1, lastReplyAt: T0 + 1 })
        const before = store
        const joined = applyLive(
          { ...store, messages: { [conv]: [...store.messages[conv]!, other] } },
          {
            _tag: "ThreadSubscribed",
            conversationId: conv,
            rootMessageId: other.id,
            subscribed: true,
            mutedUntil: null,
          },
          none,
        )
        assert.include(
          joined.threadLists[conv]!.map((m) => m.id),
          other.id,
        )
        store = before
        assert.deepStrictEqual(
          store.threadLists[conv]!.map((m) => m.id),
          [older.id, root.id],
        )
        store = markThreadReadLocal(store, older.id)
        assert.strictEqual(store.threadUnread[older.id], false)

        // My own reply never marks unread.
        const mine = msg({ conversationId: conv, authorId: "p_ali" as never, threadRootId: root.id })
        store = applyLive(store, { _tag: "MessageUpserted", message: mine }, none)
        assert.notStrictEqual(store.threadUnread[root.id], true)

        const closed = { ...root, threadClosedAt: T0 + 9, threadClosedBy: "p_ali" as never }
        store = applyLive(store, { _tag: "MessageUpserted", message: closed }, none)
        assert.strictEqual(store.threadLists[conv]!.find((m) => m.id === root.id)!.threadClosedAt, T0 + 9)

        const alsoSent = { ...reply, id: "m_also" as Message["id"], alsoSentToRoom: true }
        store = {
          ...store,
          messages: { [conv]: [...store.messages[conv]!, alsoSent] },
          threads: { [older.id]: [reply] },
        }
        store = applyLive(store, { _tag: "ThreadDeleted", conversationId: conv, rootMessageId: older.id }, none)
        assert.deepStrictEqual(
          store.threadLists[conv]!.map((m) => m.id),
          [root.id],
        )
        assert.strictEqual(store.threads[older.id], undefined)
        assert.isFalse(store.messages[conv]!.some((m) => m.id === "m_also"))
        // The root comes back with no replies: it is not a thread any more.
        store = applyLive(
          store,
          { _tag: "MessageUpserted", message: { ...root, replyCount: 0, lastReplyAt: null } },
          none,
        )
        assert.strictEqual(store.threadLists[conv]!.length, 0)
      }),
  )

  it.effect("deleting a thread drops its replies' Inbox items and the badge follows", () =>
    Effect.sync(() => {
      const conv = "c_i" as Message["conversationId"]
      const root = msg({ conversationId: conv, authorId: "p_ali" as never, replyCount: 1, lastReplyAt: T0 })
      const reply = msg({ conversationId: conv, authorId: "p_omar" as never, threadRootId: root.id })
      const other = msg({ conversationId: conv, authorId: "p_omar" as never })
      const item = (id: string, messageId: Message["id"] | null) =>
        ({ id, messageId, readAt: null, kind: "reply" }) as unknown as Store["inbox"][number]
      const store: Store = {
        ...emptyStore,
        messages: { [conv]: [root, other] },
        threads: { [root.id]: [reply] },
        inbox: [item("i_1", reply.id), item("i_2", other.id), item("i_3", null)],
      }
      assert.strictEqual(unreadInbox(store), 3)
      const after = applyLive(store, { _tag: "ThreadDeleted", conversationId: conv, rootMessageId: root.id }, none)
      assert.deepStrictEqual(
        after.inbox.map((i) => i.id),
        ["i_2", "i_3"],
      )
      assert.strictEqual(unreadInbox(after), 2)
    }),
  )

  it.effect("typing expires only for the latest token", () =>
    Effect.sync(() => {
      let store = applyLive(
        emptyStore,
        { _tag: "Typing", conversationId: "c" as never, threadRootId: null, memberId: "p_h" as never },
        none,
      )
      store = applyLive(
        store,
        { _tag: "Typing", conversationId: "c" as never, threadRootId: null, memberId: "p_h" as never },
        none,
      )
      assert.strictEqual(store.typing["c"]!["p_h"], 2)
      store = expireTyping(store, "c", "p_h", 1)
      assert.strictEqual(store.typing["c"]!["p_h"], 2, "a stale timer leaves a newer ping alone")
      store = expireTyping(store, "c", "p_h", 2)
      assert.isUndefined(store.typing["c"]!["p_h"])
    }),
  )

  it.effect("a person's new message ends their typing where they wrote it, a change to an old one does not", () =>
    Effect.sync(() => {
      const c = "c" as never
      const hassan = "p_hassan" as Message["authorId"]
      const typing = (store: Store, memberId: string, threadRootId: string | null = null) =>
        applyLive(
          store,
          { _tag: "Typing", conversationId: c, threadRootId: threadRootId as never, memberId: memberId as never },
          none,
        )
      const old = msg({ conversationId: c, authorId: hassan, seq: 3 })
      let store: Store = { ...emptyStore, messages: { c: [old] } }
      store = typing(typing(typing(store, "p_hassan"), "p_h"), "p_hassan", "m_root")
      const liked = { ...old, reactions: [{ emoji: "👍", memberIds: [], sticker: null }] }
      store = applyLive(store, { _tag: "MessageUpserted", message: liked }, none)
      assert.isDefined(store.typing["c"]!["p_hassan"], "somebody reacted to what they said before")
      const said = msg({ conversationId: c, authorId: hassan, seq: 4 })
      store = applyLive(store, { _tag: "MessageUpserted", message: said }, none)
      assert.isUndefined(store.typing["c"]!["p_hassan"], "it is said")
      assert.isDefined(store.typing["c"]!["p_h"], "another one still types")
      assert.isDefined(store.typing["m_root"]!["p_hassan"], "and so does Hassan in a Thread")
    }),
  )

  it.effect("typing in a thread shows in that thread, not in the room's main flow", () =>
    Effect.sync(() => {
      const store = applyLive(
        emptyStore,
        { _tag: "Typing", conversationId: "c" as never, threadRootId: "m_root" as never, memberId: "p_h" as never },
        none,
      )
      assert.isUndefined(store.typing["c"]?.["p_h"])
      assert.strictEqual(store.typing["m_root"]!["p_h"], 1)
      assert.isUndefined(expireTyping(store, "m_root", "p_h", 1).typing["m_root"]!["p_h"])
    }),
  )

  it.effect("a republished old message in a room not opened this session stays read", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const hassan = "p_hassan" as Message["authorId"]
      const design = roomConv(store, "design")
      assert.isUndefined(store.conversations[design], "never opened: no known seq")
      const root = msg({ conversationId: design, authorId: hassan, seq: 3, replyCount: 2 })
      store = applyLive(store, { _tag: "MessageUpserted", message: root }, none)
      const reacted = msg({
        conversationId: design,
        authorId: hassan,
        seq: 4,
        reactions: [{ emoji: "👍", memberIds: [], sticker: null }],
      })
      store = applyLive(store, { _tag: "MessageUpserted", message: reacted }, none)
      assert.strictEqual(teamRow(store).unreadRooms, 0)
      const fresh = msg({ conversationId: design, authorId: hassan, seq: 9 })
      store = applyLive(store, { _tag: "MessageUpserted", message: fresh }, none)
      assert.strictEqual(teamRow(store).unreadRooms, 1, "a fresh message still counts")
    }),
  )

  it.effect("deleting a chat's last message shows the message before it on Home", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const hassan = "p_hassan" as Message["authorId"]
      const chat = store.home.find((r) => r.type === "conversation" && !r.members.bots.length)
      if (chat?.type !== "conversation") throw new Error("no chat row")
      const id = chat.conversation.id
      const before = msg({ conversationId: id, authorId: hassan, seq: 7, body: "see you" })
      const last = msg({ conversationId: id, authorId: hassan, seq: 8, body: "oops" })
      store = {
        ...store,
        messages: { ...store.messages, [id]: [before, last] },
        home: store.home.map((r) => (r === chat ? { ...chat, lastMessage: last } : r)),
      }
      store = applyLive(store, { _tag: "MessageUpserted", message: { ...last, body: "", deletedAt: 1 } }, none)
      const row = store.home.find((r) => r.type === "conversation" && r.conversation.id === id)
      if (row?.type !== "conversation") throw new Error("row gone")
      assert.strictEqual(row.lastMessage?.body, "see you")
    }),
  )

  it.effect("a republished old message (thread root, reaction) doesn't make a read chat or room unread", () =>
    Effect.sync(() => {
      let { store } = teamStore()
      const hassan = "p_hassan" as Message["authorId"]
      // a read chat whose last message is seq 40
      const chat = store.home.find((r) => r.type === "conversation" && !r.members.bots.length)
      if (chat?.type !== "conversation") throw new Error("no chat row")
      const last = msg({ conversationId: chat.conversation.id, authorId: hassan, seq: 40 })
      store = {
        ...store,
        home: store.home.map((r) => (r === chat ? { ...chat, unread: false, mentioned: false, lastMessage: last } : r)),
      }
      const oldRoot = msg({ conversationId: chat.conversation.id, authorId: hassan, seq: 12, replyCount: 1 })
      store = applyLive(store, { _tag: "MessageUpserted", message: oldRoot }, none)
      const row = store.home.find((r) => r.type === "conversation" && r.conversation.id === chat.conversation.id)
      if (row?.type !== "conversation") throw new Error("row gone")
      assert.isFalse(row.unread, "an old root is not new")
      assert.strictEqual(row.lastMessage?.seq, 40, "and doesn't replace the last message")

      // a read room, last read at seq 50, gets a reaction on seq 20
      const design = roomConv(store, "design")
      store = {
        ...store,
        conversations: {
          [design]: {
            conversation: {} as never,
            members: { people: [], bots: [], guests: [], former: [] },
            lastReadSeq: 50,
            receipts: [],
          },
        },
      }
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: hassan, seq: 20 }) },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 0)
      // a really new one still counts
      store = applyLive(
        store,
        { _tag: "MessageUpserted", message: msg({ conversationId: design, authorId: hassan, seq: 51 }) },
        none,
      )
      assert.strictEqual(teamRow(store).unreadRooms, 1)
    }),
  )

  it.effect("PersonChanged updates me and that person wherever a conversation shows them, and nobody else", () =>
    Effect.sync(() => {
      const { store: base, db } = teamStore()
      const chat = db.homeRows().find((r) => r.type === "conversation" && r.members.people.length > 0)
      assert.ok(chat?.type === "conversation")
      const other = chat.members.people[0]!.person
      const store: Store = {
        ...base,
        home: [chat],
        conversations: {
          [chat.conversation.id]: {
            conversation: chat.conversation,
            members: chat.members,
            lastReadSeq: 0,
            receipts: [],
          },
        },
      }
      const mine = { ...store.me!.person, displayName: "Ali B.", photoUpdatedAt: T0 }
      let next = applyLive(store, { _tag: "PersonChanged", person: mine }, none)
      assert.deepStrictEqual(next.me!.person, mine)
      assert.deepStrictEqual(next.me!.status, store.me!.status)

      const renamed = { ...other, displayName: "Renamed", photoUpdatedAt: T0 }
      next = applyLive(next, { _tag: "PersonChanged", person: renamed }, none)
      const row = next.home[0]
      assert.ok(row?.type === "conversation")
      assert.deepStrictEqual(row.members.people[0]!.person, renamed)
      assert.deepStrictEqual(next.conversations[chat.conversation.id]!.members.people[0]!.person, renamed)
      assert.deepStrictEqual(next.me!.person, mine)
    }),
  )
})

describe("botThreads", () => {
  it("a streaming Bot reply marks its thread working, an open card needs you, the final reply clears it", () => {
    const { store } = teamStore()
    const c = "c_bot" as Message["conversationId"]
    const bot = "b_atlas" as Message["authorId"]
    const root = "m_root" as Message["id"]
    const at = (s: Store, m: Message) => applyLive(s, { _tag: "MessageUpserted", message: m }, none)
    const reply = msg({ conversationId: c, authorId: bot, kind: "bot-reply", threadRootId: root, streaming: true })
    let next = at(store, reply)
    assert.strictEqual(next.botThreads[root], "working")
    const card = msg({ conversationId: c, authorId: bot, kind: "approval", body: "Needs approval", threadRootId: root })
    next = at(next, card)
    assert.strictEqual(next.botThreads[root], "needs-you")
    next = at(next, { ...card, body: "Allowed" })
    assert.strictEqual(next.botThreads[root], "working")
    next = at(next, { ...reply, streaming: false, body: "Done" })
    assert.isUndefined(next.botThreads[root])
    // A person's reply says nothing about the Bot.
    next = at(next, msg({ conversationId: c, authorId: "p_ali" as Message["authorId"], threadRootId: root }))
    assert.isUndefined(next.botThreads[root])
  })
})

describe("ReceiptChanged", () => {
  const withConv = (receipts: Array<{ memberId: string; deliveredSeq: number; readSeq: number }>): Store =>
    ({
      ...emptyStore,
      conversations: {
        c1: {
          conversation: { id: "c1" },
          members: { people: [], bots: [], guests: [], former: [] },
          lastReadSeq: 0,
          receipts,
        },
      },
    }) as unknown as Store
  const changed = (receipt: { memberId: string; deliveredSeq: number; readSeq: number }) =>
    ({ _tag: "ReceiptChanged", conversationId: "c1", receipt }) as unknown as Parameters<typeof applyLive>[1]

  it("adds a member's receipt and raises an existing one", () => {
    const added = applyLive(withConv([]), changed({ memberId: "p_b", deliveredSeq: 3, readSeq: 1 }), none)
    assert.deepStrictEqual(added.conversations["c1"]!.receipts, [
      { memberId: "p_b", deliveredSeq: 3, readSeq: 1 },
    ] as never)
    const raised = applyLive(added, changed({ memberId: "p_b", deliveredSeq: 5, readSeq: 4 }), none)
    assert.deepStrictEqual(raised.conversations["c1"]!.receipts, [
      { memberId: "p_b", deliveredSeq: 5, readSeq: 4 },
    ] as never)
  })
  it("marks never move backward, per field", () => {
    const store = withConv([{ memberId: "p_b", deliveredSeq: 5, readSeq: 4 }])
    const next = applyLive(store, changed({ memberId: "p_b", deliveredSeq: 2, readSeq: 6 }), none)
    assert.deepStrictEqual(next.conversations["c1"]!.receipts, [
      { memberId: "p_b", deliveredSeq: 5, readSeq: 6 },
    ] as never)
  })
  it("an unloaded conversation is ignored", () => {
    const next = applyLive(emptyStore, changed({ memberId: "p_b", deliveredSeq: 2, readSeq: 1 }), none)
    assert.strictEqual(next, emptyStore)
  })
})
