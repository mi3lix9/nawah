import type { Message } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { flowIndex, turnToStop } from "./flow.ts"
import { emptyStore, type Store } from "./store.ts"

const msg = (id: string, o: object = {}): Message =>
  ({
    id,
    conversationId: "c_1",
    threadRootId: null,
    authorId: "b_1",
    kind: "bot-reply",
    streaming: false,
    botTurnId: null,
    deletedAt: null,
    createdAt: 1,
    ...o,
  }) as unknown as Message
const running = (id: string, o: object = {}) => msg(id, { streaming: true, botTurnId: `t_${id}`, ...o })
const store = (o: Partial<Record<"messages" | "threads", Record<string, ReadonlyArray<Message>>>>) =>
  ({ ...emptyStore, ...o }) as unknown as Store

describe("a flow read once", () => {
  it("gives the same answer for the same list, without reading it again", () => {
    let reads = 0
    const list = Array.from({ length: 100 }, (_, i) => {
      const m = msg(`m_${i}`, { botTurnId: `t_${i % 10}` })
      Object.defineProperty(m, "kind", { get: () => (reads++, i % 2 ? "bot-step" : "bot-reply") })
      return m
    })
    const first = flowIndex(list)
    const once = reads
    for (let i = 0; i < 100; i++) assert.strictEqual(flowIndex(list), first)
    assert.strictEqual(reads, once)
    assert.strictEqual(first.steps.get("t_1")?.length, 10)
    assert.strictEqual(first.latest, "m_98")
  })
})

describe("what Stop ends", () => {
  const root = msg("r_1", { kind: "text", authorId: "p_me" })
  it("the turn in the open Thread first, also when a newer one runs elsewhere", () => {
    const s = store({
      messages: { c_1: [root] },
      threads: {
        r_1: [running("a", { threadRootId: "r_1", createdAt: 1 })],
        r_2: [running("b", { threadRootId: "r_2", createdAt: 9 })],
      },
    })
    assert.deepStrictEqual(turnToStop(s, "c_1", "b_1", "r_1"), { turnId: "t_a", threadId: null } as never)
    assert.deepStrictEqual(turnToStop(s, "c_1", "b_1", "r_2"), { turnId: "t_b", threadId: null } as never)
  })
  it("a turn in another Thread of this chat, and which one", () => {
    const s = store({
      messages: { c_1: [root] },
      threads: {
        r_1: [],
        r_2: [running("b", { threadRootId: "r_2" })],
        r_9: [running("c", { threadRootId: "r_9", conversationId: "c_other", createdAt: 99 })],
      },
    })
    assert.deepStrictEqual(turnToStop(s, "c_1", "b_1", "r_1"), { turnId: "t_b", threadId: "r_2" } as never)
    assert.deepStrictEqual(turnToStop(s, "c_1", "b_1", null), { turnId: "t_b", threadId: "r_2" } as never)
  })
  it("one that started by itself, whose first message is the Thread's own", () => {
    const s = store({ messages: { c_1: [running("auto")] } })
    assert.deepStrictEqual(turnToStop(s, "c_1", "b_1", null), { turnId: "t_auto", threadId: "auto" } as never)
    assert.deepStrictEqual(turnToStop(s, "c_1", "b_1", "auto"), { turnId: "t_auto", threadId: null } as never)
  })
  it("in one chat the main flow is the open one", () =>
    assert.deepStrictEqual(turnToStop(store({ messages: { c_1: [running("a")] } }), "c_1", "b_1", "main"), {
      turnId: "t_a",
      threadId: null,
    } as never))
  it("nothing, when nothing of this Bot runs here", () => {
    const s = store({ messages: { c_1: [msg("a", { botTurnId: "t_1" }), running("x", { authorId: "b_2" })] } })
    assert.isNull(turnToStop(s, "c_1", "b_1", "main"))
  })
})
