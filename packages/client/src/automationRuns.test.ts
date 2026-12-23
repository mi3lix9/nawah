import { assert, describe, it } from "@effect/vitest"
import type { Approval, Message } from "@nawah/contracts"
import { approvalOfTurn, otherApprovals, runPost, runUnloaded, runWaits } from "./automationRuns.ts"
import { emptyStore, type Store } from "./store.ts"

const m = (id: string, o: Partial<Message> = {}) =>
  ({
    id,
    authorId: "b_1",
    kind: "bot-reply",
    body: "hi",
    ref: null,
    createdAt: 10,
    deletedAt: null,
    replyCount: 0,
    ...o,
  }) as Message
const root = m("m_run", { kind: "system", lastReplyAt: 30 as never })
const store = (thread: ReadonlyArray<Message> | null, approvals: ReadonlyArray<Partial<Approval>> = []): Store => ({
  ...emptyStore,
  threads: thread ? { m_run: thread } : {},
  approvals: Object.fromEntries(approvals.map((a) => [a.id!, a as Approval])),
})

describe("an automation run in a chat", () => {
  it("its post is the Bot's first reply, not the talk after it", () => {
    const thread = [
      m("m_1", { kind: "bot-step" }),
      m("m_2", { authorId: "p_1" as never, kind: "text" }),
      m("m_3", { deletedAt: 5 as never }),
      m("m_4"),
      m("m_5", { createdAt: 30 as never }),
    ]
    assert.strictEqual(runPost(store(thread), root)?.id, "m_4")
    assert.isNull(runPost(store(null), root))
  })
  it("its Thread is read again only when it has something newer", () => {
    assert.isTrue(runUnloaded(store(null), root))
    assert.isTrue(runUnloaded(store([m("m_1")]), root))
    assert.isFalse(runUnloaded(store([m("m_1", { createdAt: 30 as never })]), root))
    assert.isFalse(runUnloaded(store(null), { ...root, lastReplyAt: null }))
  })
  it("it waits while its card is open, for its owner and for those who can't read the Approval", () => {
    const card = (body: string) => m("m_c", { kind: "approval", body, ref: "a_1" })
    const approval = (state: Approval["state"]) => [
      { id: "a_1" as never, botId: "b_1" as never, turnId: "t_1" as never, state },
    ]
    assert.strictEqual(runWaits(store([card("Needs approval")]), root)?.id, "m_c")
    assert.isNull(runWaits(store([card("Allowed")]), root))
    assert.strictEqual(runWaits(store([card("Needs approval")], approval("pending")), root)?.id, "m_c")
    assert.isNull(runWaits(store([card("Needs approval")], approval("allowed")), root))

    assert.strictEqual(approvalOfTurn(store(null, approval("pending")), "b_1", "t_1" as never)?.id, "a_1")
    assert.isNull(approvalOfTurn(store(null, approval("denied")), "b_1", "t_1" as never))
    assert.isNull(approvalOfTurn(store(null, approval("pending")), "b_1", null))
    // A turn I asked for myself is in no list: its Approval is still said.
    const others = (state: Approval["state"], shown: ReadonlyArray<string>) =>
      otherApprovals(store(null, approval(state)), "b_1", shown as never).map((a) => a.id as string)
    assert.deepStrictEqual(others("pending", []), ["a_1"])
    assert.deepStrictEqual(others("pending", ["t_1"]), [])
    assert.deepStrictEqual(others("allowed", []), [])
  })
})
