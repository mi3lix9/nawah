import { describe, expect, it } from "@effect/vitest"
import { emptyStore, type Store } from "@nawah/client"
import type { Approval, BotWithStatus, Message, PersonWithStatus, Question } from "@nawah/contracts"
import {
  alsoSendLabel,
  type AnswerDraft,
  answersOf,
  approvalCard,
  approvalClosed,
  botChatStop,
  bubbleSide,
  listRows,
  oneLine,
  opensThread,
  type Pending,
  pickAnswer,
  placeholderFor,
  repliesLabel,
  replyQuote,
  rowIndexOf,
  threadName,
  threadTitleInput,
  threadStop,
  typeAnswer,
  typingWords,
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
    members: { people: [me], bots: [bot(ownerId)] },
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
  })

  it("has no New messages divider when everything is read or mine", () => {
    const list = [msg({ id: "m1", seq: 1 }), msg({ id: "m2", seq: 2 })]
    expect(listRows(list, [], { readSeq: 0, meId: "p_me", now: T0 }).some((r) => r.type === "new")).toBe(false)
    expect(listRows([], [], { readSeq: 0, meId: "p_me", now: T0 })).toEqual([])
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
      conversations: { c1: { ...(botChat("p_me") as object), members: { people: [me, sara], bots: [] } } as never },
      typing: { c1: { p_me: 1, p_sara: 1 } },
    }
    expect(typingWords(s, "c1")).toBe("Sara is typing…")
    expect(typingWords(base, "c1")).toBe("")
  })

  it("placeholderFor and alsoSendLabel match the web", () => {
    expect(placeholderFor(base, botChat("p_me"))).toBe("Ask Atlas to do something…")
    const chat = { conversation: { id: "c2", kind: "chat" }, members: { people: [me, sara], bots: [] } } as never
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
        c1: { ...(botChat("p_me") as object), members: { people: [me, sara], bots: [bot("p_me")] } } as never,
      },
    }
    expect(approvalCard(other, card)).toMatchObject({
      pending: true,
      headline: "needs Ali's OK",
      title: "Atlas asked to run something on Ali's computer",
      action: { kind: "waiting", words: "Waiting for Ali" },
    })
    const decided = { ...owner, approvals: { ap1: { ...approval, state: "allowed", decidedBy: "p_me" } as Approval } }
    expect(approvalCard(decided, { ...card, body: "Allowed" })).toMatchObject({
      pending: false,
      headline: "Allowed by you",
      action: null,
    })
    expect(approvalCard(other, { ...card, body: "Denied" })).toMatchObject({
      pending: false,
      headline: "Denied",
      action: null,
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
  it("mine on the right, others and Bot replies on the left, approvals and steps stay cards", () => {
    expect(bubbleSide(msg({ id: "a", seq: 1 }), "p_me")).toBe("me")
    expect(bubbleSide(msg({ id: "b", seq: 2, authorId: "p_sara" }), "p_me")).toBe("other")
    expect(bubbleSide(msg({ id: "c", seq: 3, authorId: "b_atlas", kind: "bot-reply" }), "p_me")).toBe("other")
    expect(bubbleSide(msg({ id: "d", seq: 4, authorId: "b_atlas", kind: "approval" }), "p_me")).toBe("card")
    expect(bubbleSide(msg({ id: "e", seq: 5, authorId: "b_atlas", kind: "bot-step" }), "p_me")).toBe("card")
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

describe("reply quote", () => {
  const store: Store = {
    ...base,
    conversations: {
      c2: { conversation: { id: "c2", kind: "chat" }, members: { people: [me, sara], bots: [] } } as never,
    },
  }
  it("squeezes the excerpt to one line", () => {
    expect(oneLine("  Login\n\nis   broken \n")).toBe("Login is broken")
    expect(
      replyQuote(store, { id: "m1", authorId: "p_sara", excerpt: "Login\nbroken", deleted: false } as never),
    ).toEqual({ name: "Sara Haddad", text: "Login broken", deleted: false })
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
  const approval = (state: Approval["state"]) => ({ id: "ap1", state }) as unknown as Approval
  const card = (body: string) => msg({ id: "a1", seq: 1, kind: "approval", ref: "ap1", body })

  it("approvalClosed: hides decided or answered cards, keeps open ones and plain messages", () => {
    expect(approvalClosed(base, card("Needs approval"))).toBe(false)
    expect(approvalClosed(base, card("Asks a question"))).toBe(false)
    for (const b of ["Allowed", "Always allowed", "Denied", "Expired", "Answered"])
      expect(approvalClosed(base, card(b))).toBe(true)
    expect(approvalClosed({ ...base, approvals: { ap1: approval("pending") } }, card("Allowed"))).toBe(false)
    expect(approvalClosed({ ...base, approvals: { ap1: approval("allowed") } }, card("Needs approval"))).toBe(true)
    expect(approvalClosed(base, msg({ id: "t", seq: 1, body: "Allowed" }))).toBe(false)
  })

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

describe("question answers", () => {
  const q = (o: Partial<Question> & { id: string }): Question => ({
    header: "H",
    question: "Q?",
    options: [
      { label: "A", description: "", value: null },
      { label: "B", description: "", value: "b" },
    ],
    multiSelect: false,
    allowCustomAnswer: false,
    ...o,
  })

  it("needs every question answered; single picks one, multi sends a list, free text wins for single", () => {
    const qs = [q({ id: "one" }), q({ id: "many", multiSelect: true }), q({ id: "own", allowCustomAnswer: true })]
    expect(answersOf(qs, {})).toBeNull()
    let d: AnswerDraft = {}
    d = { ...d, one: pickAnswer(qs[0]!, d.one, "A") }
    d = { ...d, one: pickAnswer(qs[0]!, d.one, "b") }
    d = { ...d, many: pickAnswer(qs[1]!, d.many, "A") }
    d = { ...d, many: pickAnswer(qs[1]!, d.many, "b") }
    d = { ...d, many: pickAnswer(qs[1]!, d.many, "A") }
    expect(answersOf(qs, d)).toBeNull()
    d = { ...d, own: typeAnswer(qs[2]!, pickAnswer(qs[2]!, d.own, "A"), "  my way ") }
    expect(answersOf(qs, d)).toEqual({ one: "b", many: ["b"], own: "my way" })
    expect(answersOf(qs, { ...d, own: { picked: [], custom: "  " } })).toBeNull()
  })
})
