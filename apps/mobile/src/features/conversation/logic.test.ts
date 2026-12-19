import { describe, expect, it } from "@effect/vitest"
import { emptyStore, type Store } from "@nawah/client"
import type { Approval, BotWithStatus, Message, PersonWithStatus } from "@nawah/contracts"
import {
  alsoSendLabel,
  approvalCard,
  botChatStop,
  bubbleSide,
  listRows,
  liveSelection,
  oneLine,
  opensThread,
  type Pending,
  placeholderFor,
  repliesLabel,
  replyQuote,
  rowIndexOf,
  type Row,
  dayAt,
  unseenBelow,
  threadName,
  threadTitleInput,
  threadStop,
  typingWords,
  unreadSettled,
  withOlder,
  withThread,
  workingLine,
} from "./logic.ts"

const T0 = new Date(2026, 11, 17, 10, 0).getTime()
const msg = (o: { readonly [K in keyof Message]?: unknown } & { id: string; seq: number }): Message =>
  ({
    conversationId: "c1",
    authorId: "p_me",
    kind: "text",
    body: "hi",
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    botTurnId: null,
    ref: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    threadTitle: null,
    threadClosedAt: null,
    threadClosedBy: null,
    createdAt: T0 + o.seq * 60_000,
    ...o,
  }) as unknown as Message
const person = (id: string, name: string): PersonWithStatus =>
  ({
    person: { id, handle: name.toLowerCase(), displayName: name, avatarColor: "#000", createdAt: 0 },
    status: { presence: "online", dnd: false, custom: null },
  }) as unknown as PersonWithStatus
const bot = (ownerId: string): BotWithStatus =>
  ({
    bot: {
      id: "b_atlas",
      ownerId,
      handle: "atlas",
      displayName: "Atlas",
      connectorId: "k1",
      t3ProjectId: "pr",
      t3ProjectName: "nawah",
      replyIn: "mention",
      createdAt: 0,
    },
    status: { botId: "b_atlas", state: "working", detail: null },
  }) as unknown as BotWithStatus
const me = person("p_me", "Ali")
const sara = person("p_sara", "Sara Haddad")
const base: Store = { ...emptyStore, me }

const botChat = (ownerId: string) =>
  ({
    conversation: { id: "c1", kind: "bot-chat", groupId: null, roomId: null, title: null, createdAt: 0 },
    members: { people: [me], bots: [bot(ownerId)], guests: [], former: [] },
    lastReadSeq: 0,
  }) as never

describe("listRows", () => {
  it("adds day dividers, groups one author's plain messages and puts pending last", () => {
    const yesterday = msg({ id: "m1", seq: 1, createdAt: T0 - 86_400_000 })
    const a = msg({ id: "m2", seq: 2 })
    const b = msg({ id: "m3", seq: 3 })
    const later = msg({ id: "m4", seq: 4, createdAt: T0 + 20 * 60_000 })
    const p: Pending = {
      clientId: "x",
      conversationId: "c1",
      body: "yo",
      threadRootId: null,
      alsoSentToRoom: false,
      failed: false,
      at: T0,
    }
    const rows = listRows([yesterday, a, b, later], [p], { readSeq: null, meId: "p_me", now: T0 })
    expect(rows.map((r) => (r.type === "message" ? `${r.key}${r.grouped ? "+" : ""}` : r.type))).toEqual([
      "day",
      "m1",
      "day",
      "m2",
      "m3+",
      "m4",
      "pending",
    ])
    expect(rows[0]).toMatchObject({ label: "Yesterday" })
    expect(rows[2]).toMatchObject({ label: "Today" })
  })

  it("marks the last of each run (avatar and tail), as the web's MessageList does", () => {
    const a = msg({ id: "m1", seq: 1 })
    const b = msg({ id: "m2", seq: 2 })
    const other = msg({ id: "m3", seq: 3, authorId: "p_sara" })
    const later = msg({ id: "m4", seq: 4, createdAt: T0 + 20 * 60_000 })
    const rows = listRows([a, b, other, later], [], { readSeq: null, meId: "p_me", now: T0 })
    const flags = rows.flatMap((r) =>
      r.type === "message" ? [`${r.key}${r.grouped ? "+" : ""}${r.last ? "!" : ""}`] : [],
    )
    expect(flags).toEqual(["m1", "m2+!", "m3!", "m4!"])
  })

  it("drops the day divider before a thread's first reply on its root's day", () => {
    const root = msg({ id: "r", seq: 1, createdAt: T0 - 60_000 })
    const reply = msg({ id: "m1", seq: 2 })
    const types = (after?: Message) =>
      listRows([reply], [], { readSeq: null, meId: "p_me", now: T0, ...(after && { after }) }).map((r) => r.type)
    expect(types(root)).toEqual(["message"])
    expect(types(msg({ id: "r0", seq: 0, createdAt: T0 - 86_400_000 }))).toEqual(["day", "message"])
    expect(types()).toEqual(["day", "message"])
  })

  it("shows a send once when its message arrives live before the send's reply", () => {
    const p: Pending = {
      clientId: "x",
      conversationId: "c1",
      body: "yo",
      threadRootId: null,
      alsoSentToRoom: false,
      failed: false,
      at: T0,
    }
    const arrived = msg({ id: "m1", seq: 1, authorId: "p_me", body: "yo", createdAt: T0 + 300 })
    const old = msg({ id: "m0", seq: 0, authorId: "p_me", body: "yo", createdAt: T0 - 10 * 60_000 })
    const keys = (all: Parameters<typeof listRows>[0]) =>
      listRows(all, [p], { readSeq: null, meId: "p_me", now: T0 }).map((r) => r.type)
    expect(keys([arrived])).toEqual(["day", "message"])
    // The same words sent long before don't hide the new send.
    expect(keys([old])).toEqual(["day", "message", "pending"])
  })

  it("puts New messages before the first unread message from someone else, and breaks grouping there", () => {
    const list = [
      msg({ id: "m1", seq: 1, authorId: "p_sara" }),
      msg({ id: "m2", seq: 2, authorId: "p_me" }),
      msg({ id: "m3", seq: 3, authorId: "p_sara" }),
      msg({ id: "m4", seq: 4, authorId: "p_sara" }),
    ]
    const rows = listRows(list, [], { readSeq: 1, meId: "p_me", now: T0 })
    expect(rows.map((r) => r.key)).toEqual(["day-m1", "m1", "m2", "new", "m3", "m4"])
    expect(rows.find((r) => r.key === "m3")).toMatchObject({ grouped: false })
    expect(rows.find((r) => r.key === "new")).toMatchObject({ count: 2 })
  })

  it("counts only others' messages past the mark, not mine or Bot steps", () => {
    const list = [
      msg({ id: "m1", seq: 1, authorId: "p_sara" }),
      msg({ id: "m2", seq: 2, authorId: "p_me" }),
      msg({ id: "m3", seq: 3, authorId: "b_atlas", kind: "bot-step" }),
      msg({ id: "m4", seq: 4, authorId: "p_sara" }),
    ]
    const rows = listRows(list, [], { readSeq: 1, meId: "p_me", now: T0 })
    expect(rows.map((r) => r.key)).toEqual(["day-m1", "m1", "m2", "m3", "new", "m4"])
    expect(rows.find((r) => r.key === "new")).toMatchObject({ count: 1 })
  })

  it("freezes the count at open: messages past `until` aren't new", () => {
    const list = [1, 2, 3, 4].map((n) => msg({ id: `m${n}`, seq: n, authorId: "p_sara" }))
    const rows = listRows(list, [], { readSeq: 1, until: 3, meId: "p_me", now: T0 })
    expect(rows.find((r) => r.key === "new")).toMatchObject({ count: 2 })
  })

  it("has no New messages divider when everything is read or mine", () => {
    const list = [msg({ id: "m1", seq: 1 }), msg({ id: "m2", seq: 2 })]
    expect(listRows(list, [], { readSeq: 0, meId: "p_me", now: T0 }).some((r) => r.type === "new")).toBe(false)
    expect(listRows([], [], { readSeq: 0, meId: "p_me", now: T0 })).toEqual([])
  })

  it("hides a deleted message and leaves it out of New messages; a deleted thread root with replies stays", () => {
    const list = [
      msg({ id: "m1", seq: 1, authorId: "p_sara" }),
      msg({ id: "m2", seq: 2, authorId: "p_sara", deletedAt: T0 }),
      msg({ id: "m3", seq: 3, authorId: "p_sara", deletedAt: T0, replyCount: 2 }),
      msg({ id: "m4", seq: 4, authorId: "p_sara" }),
    ]
    const rows = listRows(list, [], { readSeq: 1, meId: "p_me", now: T0 })
    expect(rows.map((r) => r.key)).toEqual(["day-m1", "m1", "m3", "new", "m4"])
    expect(rows.find((r) => r.key === "new")).toMatchObject({ count: 1 })
  })
})

describe("paging and threads", () => {
  it("withOlder puts an older page first without duplicates, and skips unloaded chats", () => {
    const s = { ...base, messages: { c1: [msg({ id: "m3", seq: 3 }), msg({ id: "m4", seq: 4 })] } }
    const next = withOlder(s, "c1", [msg({ id: "m1", seq: 1 }), msg({ id: "m2", seq: 2 }), msg({ id: "m3", seq: 3 })])
    expect(next.messages["c1"]!.map((m) => m.seq)).toEqual([1, 2, 3, 4])
    expect(withOlder(base, "c9", [msg({ id: "m1", seq: 1 })])).toBe(base)
  })

  it("withThread keeps live replies that arrived while the thread loaded and refreshes the root", () => {
    const root = msg({ id: "r", seq: 1, replyCount: 2 })
    const live = msg({ id: "x2", seq: 3, threadRootId: "r" as never })
    const s = { ...base, messages: { c1: [msg({ id: "r", seq: 1 })] }, threads: { r: [live] } }
    const next = withThread(s, root, [msg({ id: "x1", seq: 2, threadRootId: "r" as never })])
    expect(next.threads["r"]!.map((m) => m.id)).toEqual(["x1", "x2"])
    expect(next.messages["c1"]![0]!.replyCount).toBe(2)
  })
})

describe("words", () => {
  it("typingWords names others, never me", () => {
    const s = {
      ...base,
      conversations: {
        c1: {
          ...(botChat("p_me") as object),
          members: { people: [me, sara], bots: [], guests: [], former: [] },
        } as never,
      },
      typing: { c1: { p_me: 1, p_sara: 1 } },
    }
    expect(typingWords(s, "c1")).toBe("Sara is typing…")
    expect(typingWords(base, "c1")).toBe("")
    // Typing in a thread is keyed by its root: it shows there, not in the room.
    expect(typingWords({ ...s, typing: { m_root: { p_sara: 1 } } }, "m_root")).toBe("Sara is typing…")
    expect(typingWords({ ...s, typing: { m_root: { p_sara: 1 } } }, "c1")).toBe("")
  })

  it("placeholderFor and alsoSendLabel match the web", () => {
    expect(placeholderFor(base, botChat("p_me"))).toBe("Ask Atlas to do something…")
    const chat = {
      conversation: { id: "c2", kind: "chat" },
      members: { people: [me, sara], bots: [], guests: [], former: [] },
    } as never
    expect(placeholderFor(base, chat)).toBe("Message Sara Haddad")
    expect(alsoSendLabel("room")).toBe("Also send to room")
    expect(alsoSendLabel("chat")).toBe("Also send to chat")
    expect(alsoSendLabel("bot-chat")).toBeNull()
  })
})

describe("Bots", () => {
  const streaming = msg({
    id: "r1",
    seq: 2,
    kind: "bot-reply",
    authorId: "b_atlas" as never,
    streaming: true,
    botTurnId: "t1" as never,
    threadRootId: "m1" as never,
  })

  it("opens a thread after my top-level send in a Bot chat, not after a reply", () => {
    const s = { ...base, conversations: { c1: botChat("p_me") } }
    expect(opensThread(s, msg({ id: "m1", seq: 1 }))).toBe(true)
    expect(opensThread(s, msg({ id: "m2", seq: 2, threadRootId: "m1" as never }))).toBe(false)
  })

  it("Stop shows for the Bot's owner only", () => {
    const mine = { ...base, conversations: { c1: botChat("p_me") }, threads: { m1: [streaming] } }
    expect(botChatStop(mine, botChat("p_me"))).toEqual({ botId: "b_atlas", turnId: "t1" })
    const theirs = { ...mine, conversations: { c1: botChat("p_sara") } }
    expect(botChatStop(theirs, botChat("p_sara"))).toBeNull()
    expect(threadStop(mine, undefined, [streaming])).toEqual({ botId: "b_atlas", turnId: "t1" })
    expect(threadStop(theirs, undefined, [streaming])).toBeNull()
    expect(threadStop(mine, undefined, [{ ...streaming, streaming: false }])).toBeNull()
  })

  it("approvalCard: a turn on the asker's own computer is theirs; others wait for the asker", () => {
    const root = msg({ id: "m1", seq: 1, authorId: "p_sara" as never })
    const card = msg({
      id: "a2",
      seq: 3,
      kind: "approval",
      authorId: "b_atlas" as never,
      ref: "ap2",
      body: "Needs approval",
      threadRootId: "m1" as never,
    })
    const shared = { ...bot("p_me"), bot: { ...bot("p_me").bot, runsOn: "user-then-owner" } } as never
    const room = {
      ...(botChat("p_me") as object),
      members: { people: [me, sara], bots: [shared], guests: [], former: [] },
    } as never
    const approval = { id: "ap2", botId: "b_atlas", tool: "Bash", summary: "run", state: "pending" } as never
    // Sara runs it on her computer: she decides.
    const asker = {
      ...base,
      me: sara,
      conversations: { c1: room },
      messages: { c1: [root] },
      approvals: { ap2: approval },
      runners: { b_atlas: { botId: "b_atlas" } as never },
    }
    expect(approvalCard(asker, card).action).toMatchObject({ kind: "decide", approvalId: "ap2" })
    // The owner, without the approval, sees it waits for Sara.
    const owner = { ...base, bots: [shared], conversations: { c1: room }, messages: { c1: [root] } }
    expect(
      approvalCard({ ...owner, me: { ...me, person: { ...me.person, id: "p_other" } } as never }, card).action,
    ).toMatchObject({
      kind: "waiting",
      words: "Waiting for Sara",
    })
  })

  it("approvalCard: the owner decides, everyone else waits for the owner", () => {
    const card = msg({
      id: "a1",
      seq: 3,
      kind: "approval",
      authorId: "b_atlas" as never,
      ref: "ap1",
      body: "Needs approval",
    })
    const approval = {
      id: "ap1",
      botId: "b_atlas",
      tool: "Bash",
      summary: "run tests",
      detail: "bun test",
      state: "pending",
      decidedBy: null,
    } as unknown as Approval
    const owner = { ...base, bots: [bot("p_me")], approvals: { ap1: approval } }
    expect(approvalCard(owner, card)).toMatchObject({
      pending: true,
      headline: "needs your OK",
      title: "Atlas wants to: run tests",
      tool: "Bash",
      action: { kind: "decide", approvalId: "ap1" },
    })
    const other = {
      ...base,
      me: sara,
      conversations: {
        c1: {
          ...(botChat("p_me") as object),
          members: { people: [me, sara], bots: [bot("p_me")], guests: [], former: [] },
        } as never,
      },
    }
    expect(approvalCard(other, card)).toMatchObject({
      pending: true,
      headline: "needs Ali's OK",
      title: "Atlas asked to run something on Ali's computer",
      action: { kind: "waiting", words: "Waiting for Ali" },
    })
    const qs = [{ id: "q1", header: "H", question: "Which?", options: [], multiSelect: false, allowCustomAnswer: true }]
    const asking = { ...owner, approvals: { ap1: { ...approval, tool: "question", questions: qs } as Approval } }
    const question = { ...card, body: "Asks a question" }
    expect(approvalCard(asking, question)).toMatchObject({
      pending: true,
      headline: "Question",
      title: "Atlas asks:",
      tool: null,
      questions: qs,
      action: { kind: "answer", approvalId: "ap1" },
    })
    expect(approvalCard(other, question)).toMatchObject({
      pending: true,
      headline: "Ali's question",
      title: "Atlas asked Ali a question",
      action: { kind: "waiting", words: "Waiting for Ali" },
    })
  })
})

describe("bubbles", () => {
  it("mine on the right, others and Bot replies on the left, approvals, steps and pages stay cards", () => {
    expect(bubbleSide(msg({ id: "a", seq: 1 }), "p_me")).toBe("me")
    expect(bubbleSide(msg({ id: "b", seq: 2, authorId: "p_sara" }), "p_me")).toBe("other")
    expect(bubbleSide(msg({ id: "c", seq: 3, authorId: "b_atlas", kind: "bot-reply" }), "p_me")).toBe("other")
    expect(bubbleSide(msg({ id: "d", seq: 4, authorId: "b_atlas", kind: "approval" }), "p_me")).toBe("card")
    expect(bubbleSide(msg({ id: "e", seq: 5, authorId: "b_atlas", kind: "bot-step" }), "p_me")).toBe("card")
    expect(bubbleSide(msg({ id: "g", seq: 7, authorId: "b_atlas", kind: "bot-html" }), "p_me")).toBe("card")
    expect(bubbleSide(msg({ id: "f", seq: 6 }), null)).toBe("other")
  })
})

describe("thread names", () => {
  it("the header shows the name, else the root's first line, else the fallback", () => {
    expect(threadName(msg({ id: "r", seq: 1, body: "Fix login\nmore", threadTitle: "Login bug" }), "Thread")).toBe(
      "Login bug",
    )
    expect(threadName(msg({ id: "r", seq: 1, body: "\n  Fix login  \nmore" }), "Thread")).toBe("Fix login")
    expect(threadName(msg({ id: "r", seq: 1, body: "x", deletedAt: T0 }), "Thread")).toBe("Thread")
    expect(threadName(msg({ id: "r", seq: 1, body: "" }), "Task")).toBe("Task")
    expect(threadName(undefined, "Thread")).toBe("Thread")
  })

  it("the replies row carries the name when there is one", () => {
    expect(repliesLabel(msg({ id: "r", seq: 1, replyCount: 3, threadTitle: "Login bug" }))).toBe(
      "Login bug · 3 replies",
    )
    expect(repliesLabel(msg({ id: "r", seq: 1, replyCount: 1 }))).toBe("1 reply")
  })

  it("a rename is trimmed, empty clears it, and it is at most 120 characters", () => {
    expect(threadTitleInput("  Login bug ")).toEqual({ title: "Login bug" })
    expect(threadTitleInput("   ")).toEqual({ title: null })
    expect(threadTitleInput("x".repeat(120))).toEqual({ title: "x".repeat(120) })
    expect(threadTitleInput("x".repeat(121))).toEqual({ error: "A thread name is at most 120 characters" })
  })
})

describe("unreadSettled", () => {
  const list = [msg({ id: "m5", seq: 5 })]
  const o = { loaded: true, hasOlder: true, loadingOlder: false, pages: 0 }
  it("waits for the screen's own load and for paging to reach the first unread", () => {
    expect(unreadSettled(list, 1, { ...o, loaded: false })).toBe(false)
    expect(unreadSettled(list, 1, o)).toBe(false)
    expect(unreadSettled(list, 1, { ...o, loadingOlder: true, pages: 1 })).toBe(false)
  })
  it("is settled once the first unread is in, nothing older is left, or the page cap is hit", () => {
    expect(unreadSettled(list, 4, o)).toBe(true)
    expect(unreadSettled(list, 1, { ...o, hasOlder: false })).toBe(true)
    expect(unreadSettled(list, 1, { ...o, pages: 3 })).toBe(true)
  })
})

describe("reply quote", () => {
  const store: Store = {
    ...base,
    conversations: {
      c2: {
        conversation: { id: "c2", kind: "chat" },
        members: { people: [me, sara], bots: [], guests: [], former: [] },
      } as never,
    },
  }
  it("squeezes the excerpt to one line", () => {
    expect(oneLine("  Login\n\nis   broken \n")).toBe("Login is broken")
    expect(
      replyQuote(store, { id: "m1", authorId: "p_sara", excerpt: "Login\nbroken", deleted: false } as never),
    ).toEqual({ name: "Sara Haddad", text: "Login broken", deleted: false })
  })
  it("a Bot's page quotes and names its thread by its title, never its HTML", () => {
    const page = msg({ id: "pg", seq: 1, kind: "bot-html", body: "<h1>x</h1>", ref: "Report" })
    const loaded = { ...store, messages: { c2: [page] } }
    expect(
      replyQuote(loaded, { id: "pg", authorId: "p_sara", excerpt: "<h1>x</h1>", deleted: false } as never).text,
    ).toBe("📄 Report")
    expect(threadName(page, "Thread")).toBe("📄 Report")
  })
  it("says Message deleted once the quoted message is deleted", () => {
    expect(replyQuote(store, { id: "m1", authorId: "p_sara", excerpt: "", deleted: true } as never)).toMatchObject({
      text: "Message deleted",
      deleted: true,
    })
  })
  it("finds the quoted message's row in the newest-first list, -1 when not loaded", () => {
    const rows = [
      ...listRows([msg({ id: "m1", seq: 1 }), msg({ id: "m2", seq: 2 })], [], { readSeq: null, meId: "p_me", now: T0 }),
    ].reverse()
    expect(rowIndexOf(rows, "m1")).toBe(rows.length - 2)
    expect(rowIndexOf(rows, "m2")).toBe(0)
    expect(rowIndexOf(rows, "gone")).toBe(-1)
  })
})

describe("zen bot turns", () => {
  it("workingLine: thinking, then the latest step, then to-do progress with the running item", () => {
    const r = msg({ id: "r", seq: 1, kind: "bot-reply", body: "", streaming: true })
    expect(workingLine(base, r)).toEqual({ words: "Thinking…", todos: [] })
    const steps = { r: [{ title: "Read a file" }, { title: "Ran tests" }] } as never
    expect(workingLine({ ...base, steps }, r).words).toBe("Ran tests")
    const todos = {
      r: [
        { text: "Plan", status: "completed" },
        { text: "Write", status: "completed" },
        { text: "Test", status: "running" },
        { text: "Ship", status: "pending" },
        { text: "Tell", status: "pending" },
      ],
    } as Store["todos"]
    expect(workingLine({ ...base, steps, todos }, r)).toMatchObject({ progress: "2 of 5", words: "Test" })
  })
})

describe("liveSelection", () => {
  it("keeps, in tap order, only ids whose message is loaded and still selectable", () => {
    const list = [
      msg({ id: "a", seq: 1 }),
      msg({ id: "b", seq: 1, deletedAt: 5 }),
      msg({ id: "c", seq: 1, kind: "bot-reply", streaming: true }),
      msg({ id: "d", seq: 1 }),
    ]
    expect(liveSelection(["d", "b", "gone", "c", "a"], list)).toEqual(["d", "a"])
  })
  it("is null when none are left, so selection ends", () => {
    expect(liveSelection(["b"], [msg({ id: "b", seq: 1, deletedAt: 5 })])).toBeNull()
  })
})

describe("unseenBelow and dayAt", () => {
  const data = [
    { type: "message", key: "m3" },
    { type: "pending", key: "p1" },
    { type: "day", key: "d2", label: "Today" },
    { type: "message", key: "m2" },
    { type: "new", key: "new", count: 1 },
    { type: "day", key: "d1", label: "Yesterday" },
  ] as unknown as ReadonlyArray<Row>
  it("counts the messages under the lowest visible row", () => {
    expect(unseenBelow(data, 0)).toBe(0)
    expect(unseenBelow(data, 2)).toBe(2)
    expect(unseenBelow(data, 6)).toBe(3)
  })
  it("finds the day of a row from the divider above it", () => {
    expect(dayAt(data, 0)).toBe("Today")
    expect(dayAt(data, 3)).toBe("Yesterday")
    expect(dayAt([], 0)).toBe(null)
  })
})
