import type { Approval, HomeRow, Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { mentionCandidates } from "./compose.ts"
import {
  approvalClosed,
  botWho,
  customStatus,
  forumPosts,
  postTags,
  directory,
  homeRowPreview,
  mentionsBot,
  runningTurn,
  todoProgress,
  unknownBotAuthor,
} from "./select.ts"
import { emptyStore, type Store } from "./store.ts"

const reply = (over: Partial<Message>): Message =>
  ({ id: "m1", authorId: "b1", kind: "bot-reply", streaming: true, botTurnId: "t1", ...over }) as Message

describe("runningTurn (D13)", () => {
  it("is the Bot's streaming reply with a turn to stop", () => {
    assert.strictEqual(runningTurn([reply({})], "b1")?.botTurnId, "t1")
  })
  it("a streaming reply without a turn id has nothing to stop", () => {
    assert.isNull(runningTurn([reply({ botTurnId: null })], "b1"))
  })
})

describe("customStatus", () => {
  const now = new Date(2026, 0, 1, 10, 0).getTime()
  it("empty or cleared is null", () => {
    assert.isNull(customStatus({ emoji: "", text: "", clearAfter: "1h", clear: false }, now))
    assert.isNull(customStatus({ emoji: "🌴", text: "Away", clearAfter: "1h", clear: true }, now))
  })
  it("clear after sets until; today is the local end of day", () => {
    assert.deepStrictEqual(customStatus({ emoji: "🌴", text: "", clearAfter: "1h", clear: false }, now), {
      emoji: "🌴",
      until: now + 3_600_000,
    })
    assert.strictEqual(
      customStatus({ emoji: "", text: "Out", clearAfter: "today", clear: false }, now)?.until,
      new Date(2026, 0, 1, 23, 59, 59, 999).getTime(),
    )
    assert.deepStrictEqual(customStatus({ emoji: "", text: "Out", clearAfter: "never", clear: false }, now), {
      text: "Out",
    })
  })
})

describe("homeRowPreview", () => {
  const me = { person: { id: "p_me", displayName: "Me" } } as Store["me"]
  const row = (kind: string, lastMessage: Partial<Message> | null) =>
    ({
      type: "conversation",
      conversation: { id: "c1", kind },
      members: { people: [{ person: { id: "p_b", displayName: "Badr Hamad" } }], bots: [], guests: [], former: [] },
      lastMessage: lastMessage && { deletedAt: null, streaming: false, ...lastMessage },
    }) as unknown as HomeRow
  const store = { ...emptyStore, me }
  it("a chat shows the other person's text alone, mine with You", () => {
    assert.deepStrictEqual(homeRowPreview(store, row("chat", { authorId: "p_b", body: "hi" } as never)), {
      text: "hi",
      tone: "muted",
    })
    assert.strictEqual(
      homeRowPreview(store, row("chat", { authorId: "p_me", body: "yo" } as never)).text,
      "You: \u2068yo\u2069",
    )
  })
  it("a Group whose Bot waits for me says so, as a Bot Chat does; nobody else has that Approval", () => {
    const group = { type: "group", group: { id: "g_1", name: "Team" }, unreadRooms: 2 } as unknown as HomeRow
    const waits = (over: object, bots: ReadonlyArray<string> = ["b_1"]) =>
      homeRowPreview(
        {
          ...store,
          bots: bots.map((id) => ({ bot: { id, displayName: "Atlas" } })) as never,
          approvals: {
            a_1: { id: "a_1", botId: "b_1", conversationId: "c_1", state: "pending", groupId: "g_1", ...over } as never,
          },
        },
        group,
      )
    assert.deepStrictEqual(waits({}), { text: "● Atlas · waiting for your OK", tone: "warn" })
    for (const quiet of [
      waits({ state: "allowed" }),
      waits({ groupId: "g_2" }),
      waits({ groupId: null }),
      waits({}, []),
    ])
      assert.strictEqual(quiet.tone, "muted")
  })
  it("a Bot's page shows its title, never its HTML", () => {
    const m = { authorId: "p_b", kind: "bot-html", body: "<h1>x</h1>", ref: "Report" } as never
    assert.strictEqual(homeRowPreview(store, row("chat", m)).text, "📄 Report")
  })
  it("no message yet", () => {
    assert.strictEqual(homeRowPreview(store, row("chat", null)).text, "No messages yet")
  })
})

describe("zen bot turns", () => {
  const approval = (state: Approval["state"]) => ({ id: "ap1", state }) as unknown as Approval
  const card = (body: string) => ({ id: "a1", kind: "approval", ref: "ap1", body }) as Message
  const store = emptyStore

  it("approvalClosed: hides decided or answered cards, keeps open ones and plain messages", () => {
    assert.isFalse(approvalClosed(store, card("Needs approval")))
    assert.isFalse(approvalClosed(store, card("Asks a question")))
    for (const b of ["Allowed", "Always allowed", "Denied", "Expired", "Answered"])
      assert.isTrue(approvalClosed(store, card(b)))
    assert.isFalse(approvalClosed({ ...store, approvals: { ap1: approval("pending") } }, card("Allowed")))
    assert.isTrue(approvalClosed({ ...store, approvals: { ap1: approval("allowed") } }, card("Needs approval")))
    assert.isFalse(approvalClosed(store, { id: "t", kind: "message", body: "Allowed" } as unknown as Message))
  })

  it("todoProgress: done of total, the running item before the next pending one", () => {
    const todos = [
      { text: "Plan", status: "completed" },
      { text: "Test", status: "running" },
      { text: "Ship", status: "pending" },
    ]
    assert.deepStrictEqual(todoProgress(todos), { done: 1, total: 3, now: todos[1] })
    assert.strictEqual(todoProgress([todos[0]!, todos[2]!]).now, todos[2])
  })
})

describe("guest Bots", () => {
  const bot = (id: string, handle: string, displayName: string) =>
    ({ bot: { id, handle, displayName, photoUpdatedAt: null }, status: {} }) as never
  const atlas = bot("b_atlas", "atlas", "Atlas")
  const helper = bot("b_helper", "helper", "Helper")
  const store = {
    ...emptyStore,
    conversations: {
      c1: {
        members: { people: [], bots: [atlas], guests: [helper, bot("b_atlas", "atlas", "Old Atlas")], former: [] },
      },
    },
  } as unknown as Store
  it("directory shows a guest Bot's name; a member copy wins", () => {
    const dir = directory(store)
    assert.strictEqual(dir.get("b_helper")?.name, "Helper")
    assert.strictEqual(dir.get("b_atlas")?.name, "Atlas")
  })
  it("directory names people who wrote and then left, instead of Someone; a member copy wins", () => {
    const p = (id: string, displayName: string) =>
      ({ person: { id, handle: id, displayName, avatarColor: "#000", photoUpdatedAt: null }, status: {} }) as never
    const dir = directory({
      ...emptyStore,
      conversations: {
        c1: {
          members: {
            people: [p("p_sara", "Sara")],
            bots: [],
            guests: [],
            former: [p("p_huda", "Huda"), p("p_sara", "Old Sara")],
          },
        },
      },
    } as unknown as Store)
    assert.strictEqual(dir.get("p_huda")?.name, "Huda")
    assert.strictEqual(dir.get("p_sara")?.name, "Sara")
  })
  it("mention picker lists members, then guest Bots not already listed, marked guest", () => {
    const list = mentionCandidates([botWho(atlas)], "", null, [botWho(atlas), botWho(helper)])
    assert.deepStrictEqual(
      list.map((w) => [w.handle, w.guest ?? false]),
      [
        ["atlas", false],
        ["helper", true],
      ],
    )
  })
})

describe("unknownBotAuthor", () => {
  const bot = (id: string) => ({ bot: { id, handle: id, displayName: id, photoUpdatedAt: null }, status: {} }) as never
  const store = {
    ...emptyStore,
    conversations: { c1: { members: { people: [], bots: [bot("b_member")], guests: [bot("b_guest")], former: [] } } },
  } as unknown as Store
  const upsert = (conversationId: string, authorId: string) =>
    ({ _tag: "MessageUpserted", message: { conversationId, authorId } }) as never
  it("a Bot the store doesn't know, in a loaded conversation, names the conversation to reload", () => {
    assert.strictEqual(unknownBotAuthor(store, upsert("c1", "b_new")), "c1")
  })
  it("known member, known guest, a person, an unloaded conversation, or another event: null", () => {
    assert.isNull(unknownBotAuthor(store, upsert("c1", "b_member")))
    assert.isNull(unknownBotAuthor(store, upsert("c1", "b_guest")))
    assert.isNull(unknownBotAuthor(store, upsert("c1", "p_someone")))
    assert.isNull(unknownBotAuthor(store, upsert("c2", "b_new")))
    assert.isNull(unknownBotAuthor(store, { _tag: "Typing" } as never))
  })
})

describe("mentionsBot", () => {
  const mention = (memberId: string) => ({ mentions: [{ memberId, start: 0, end: 4 }] }) as unknown as Message
  it("a guest Bot this conversation has never seen still counts, so the sender's thread opens", () => {
    assert.isTrue(mentionsBot(emptyStore, mention("b_guest")))
  })
  it("a person does not", () => {
    assert.isFalse(mentionsBot(emptyStore, mention("p_ann")))
  })
})

describe("forum Posts", () => {
  const post = (id: string, tags: ReadonlyArray<string>, closed = false) =>
    ({ id, tags, threadClosedAt: closed ? 1 : null }) as unknown as Message
  const store = {
    ...emptyStore,
    threadLists: { c_f: [post("a", ["bug"]), post("b", ["idea", "bug"]), post("c", [], true)] },
  } as unknown as Store
  it("filters open or closed Posts by tag, keeping the list's order", () => {
    assert.deepStrictEqual(
      forumPosts(store, "c_f", false, null).map((m) => m.id),
      ["a", "b"],
    )
    assert.deepStrictEqual(
      forumPosts(store, "c_f", false, "idea").map((m) => m.id),
      ["b"],
    )
    assert.deepStrictEqual(
      forumPosts(store, "c_f", true, null).map((m) => m.id),
      ["c"],
    )
    assert.deepStrictEqual(forumPosts(store, "c_none", false, null), [])
  })
  it("a Post's tags come in the room's order, without removed ones", () => {
    const room = {
      tags: [
        { id: "idea", name: "Idea" },
        { id: "bug", name: "Bug" },
      ],
    }
    assert.deepStrictEqual(
      postTags(room, { tags: ["bug", "gone", "idea"] }).map((t) => t.name),
      ["Idea", "Bug"],
    )
    assert.deepStrictEqual(postTags(undefined, { tags: ["bug"] }), [])
  })
})
