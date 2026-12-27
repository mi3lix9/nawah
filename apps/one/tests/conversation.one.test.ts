// What stands between messages, and which way a bubble's words run.
import { emptyStore, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { expect, test } from "one/test"
import { makeForward } from "../src/features/conversation/forward.ts"
import { mayDelete, mayHide } from "../src/features/conversation/message/may.ts"
import { newestOnScreen, readTo } from "../src/features/conversation/onScreen.ts"
import { type Places, placeRows } from "../src/features/conversation/placeRows.ts"
import { loadUntil } from "../src/features/conversation/pages.ts"
import { bubbleClass, runsRtl } from "../src/features/conversation/message/bubble.ts"
import { findRoot, loadOlderReplies, loadRepliesUntil, loadThread } from "../src/features/thread/load.ts"

const DAY = 86_400_000
const noon = new Date(2026, 0, 5, 12).getTime()
const say = (seq: number, at: number, authorId = "p_hussein") =>
  ({ id: `m${seq}`, seq, createdAt: at, authorId, kind: "text", ref: null }) as unknown as Message
const rows = (list: ReadonlyArray<Message>, more: Partial<Places<never>> = {}) =>
  placeRows<never>(list, { me: "p_ali", ...more })
const keys = (list: ReturnType<typeof rows>) =>
  list.map((r) => (r.kind === "message" ? r.message.id : r.kind === "above" ? "above" : r.key)) as Array<string>

test("each day has its line, named after its first message", () => {
  const list = [say(1, noon - DAY), say(2, noon), say(3, noon + 60_000)]
  expect(keys(rows(list))).toEqual(["day-m1", "m1", "day-m2", "m2", "m3"])
  // An older page with the same day: that line goes and another comes, so no row seems to move to the top.
  expect(keys(rows([say(0, noon - DAY - 60_000), ...list]))).toEqual(["day-m0", "m0", "m1", "day-m2", "m2", "m3"])
})

test("the unread line comes after the day's, and only others' newer messages are fresh", () => {
  const list = [say(1, noon - DAY), say(2, noon), say(3, noon + 1, "p_ali")]
  const got = rows(list, { unread: { messageId: "m2", count: 1 }, readSeq: 1 })
  expect(keys(got)).toEqual(["day-m1", "m1", "day-m2", "unread", "m2", "m3"])
  expect(keys(got.filter((r) => r.kind === "message" && r.fresh))).toEqual(["m2"])
})

test("under a Thread's first message there is no second day line for the same day", () => {
  expect(keys(rows([say(2, noon)], { after: say(1, noon - 60_000) }))).toEqual(["m2"])
})

test("the first letter with a direction decides", () => {
  expect(runsRtl("هل وصلت؟")).toBe(true)
  expect(runsRtl("👍 12: ok")).toBe(false)
  expect(runsRtl("«2026» كانت سنة")).toBe(true)
  expect(runsRtl("12 👍")).toBe(false)
})

test("a bubble's small corners are on its own side, where it meets its neighbours", () => {
  expect(bubbleClass(false, false, true).includes("rounded-ss-tight")).toBe(true)
  expect(bubbleClass(false, true, true).includes("tight")).toBe(false)
  expect(bubbleClass(true, true, false).includes("rounded-ee-tight")).toBe(true)
})

const list = (...seqs: ReadonlyArray<number>) => seqs.map((n) => say(n, noon + n))

test("a message is on screen with most of it, or half the screen of a long one", () => {
  const at = (seq: number | undefined, y: number, height: number) => ({
    row: seq === undefined ? {} : { seq },
    el: { y, height },
  })
  const drawn = [at(1, 0, 100), at(2, 100, 100), at(undefined, 200, 20), at(3, 220, 100), at(4, 320, 2000)]
  expect(newestOnScreen(drawn, (el) => el, 0, 200)).toBe(2)
  expect(newestOnScreen(drawn, (el) => el, 0, 270)).toBe(2)
  expect(newestOnScreen(drawn, (el) => el, 0, 290)).toBe(3)
  expect(newestOnScreen(drawn, (el) => el, 100, 500)).toBe(3)
  expect(newestOnScreen(drawn, (el) => el, 100, 600)).toBe(4)
  expect(newestOnScreen(drawn, (el) => el, 5000, 5400)).toBe(0)
})

test("what has no row of its own is read with the message before it, and nothing before one was on screen", () => {
  const shows = (m: Message) => ![1, 4, 6].includes(m.seq)
  expect(readTo(list(1, 2, 3, 4, 5, 6), 0, shows)).toBe(0)
  expect(readTo(list(1, 2, 3, 4, 5, 6), 3, shows)).toBe(4)
  expect(readTo(list(1, 2, 3, 4, 5, 6), 5, shows)).toBe(6)
  expect(readTo(list(1, 4), 0, shows)).toBe(4)
  expect(readTo([], 0, shows)).toBe(0)
})

/** A session over `store` whose calls answer with `answer`. */
const session = (store: Partial<Store>, answer: (tag: string, payload: any) => unknown) => {
  let now = { ...emptyStore, ...store } as Store
  const calls: Array<{ tag: string; payload: any }> = []
  return {
    calls,
    store: () => now,
    session: {
      getState: () => ({ store: now, connection: "online" }),
      update: (f: (s: Store) => Store) => void (now = f(now)),
      call: async (tag: string, payload: unknown) => {
        calls.push({ tag, payload })
        return answer(tag, payload)
      },
    } as never,
  }
}
const me = { person: { id: "p_ali" } } as never

test("a Channel's admin deletes anybody's comment for everyone; a reader only their own", () => {
  const comment = { ...say(1, noon), conversationId: "c1" } as Message
  const channel = (role: string) =>
    ({
      ...emptyStore,
      me,
      channels: { ch: { channel: { id: "ch", conversationId: "c1", comments: true }, membership: { role } } },
    }) as unknown as Store
  expect(mayDelete(channel("admin"), comment)).toBe(true)
  expect(mayDelete(channel("owner"), comment)).toBe(true)
  expect(mayDelete(channel("subscriber"), comment)).toBe(false)
  expect(mayDelete(channel("subscriber"), { ...comment, authorId: "p_ali" } as never)).toBe(true)
  expect(mayHide(channel("admin"), comment)).toBe(false)
})

test("the one message of a request I sent can't go only for me", () => {
  const mine = { ...say(1, noon, "p_ali"), conversationId: "c1" } as Message
  const chat = (request: unknown) =>
    ({ ...emptyStore, me, conversations: { c1: { conversation: { kind: "chat", request } } } }) as unknown as Store
  expect(mayHide(chat({ from: "p_ali", to: "p_mahdi" }), mine)).toBe(false)
  expect(mayHide(chat({ from: "p_mahdi", to: "p_ali" }), mine)).toBe(true)
  expect(mayHide(chat(null), mine)).toBe(true)
})

test("more than 100 messages are forwarded in parts, in order, and pressing again sends only the rest", async () => {
  const all = Array.from({ length: 250 }, (_, i) => ({ ...say(i + 1, noon + i), deletedAt: null }) as Message)
  let broken = true
  const f = session({ messages: { c1: all } }, (_, p) => {
    if (broken && p.clientId.endsWith("-0-1")) throw new Error("no")
  })
  const forward = makeForward(f.session, all.map((m) => m.id).reverse())
  const failed = await forward.to("c2", false).then(
    () => false,
    () => true,
  )
  expect(failed).toBe(true)
  // Nothing after the part that failed.
  expect(f.calls.map((c) => c.payload.messageIds.length)).toEqual([100, 100])
  broken = false
  await forward.to("c2", false)
  expect(f.calls.slice(2).map((c) => c.payload.messageIds[0])).toEqual(["m101", "m201"])
  expect(f.calls[2]!.payload.clientId).toBe(f.calls[1]!.payload.clientId)
  expect(f.calls.at(-1)!.payload.messageIds.length).toBe(50)
  await forward.to("c3", true)
  expect(new Set(f.calls.map((c) => c.payload.clientId)).size).toBe(6)
})

test("looking for a message further back ends: it is here, it is gone, it is too far, or the server is away", async () => {
  const at = (first: number, answer: (beforeSeq: number) => unknown) =>
    session({ messages: { c1: list(first) } }, (_, p) => answer(p.beforeSeq))
  const is = (m: Message) => m.seq <= 1
  const near = at(3, (n) => list(n - 1))
  expect(await loadUntil(near.session, "c1", is)).toBe("here")
  expect(near.store().messages["c1"]!.map((m) => m.seq)).toEqual([1, 2, 3])
  const far = at(100_000, (n) => list(n - 1))
  expect(await loadUntil(far.session, "c1", is)).toBe("far")
  expect(far.calls.length).toBe(100)
  expect(await loadUntil(at(50, () => []).session, "c1", is)).toBe("gone")
  const offline = at(50, () => {
    throw new Error("offline")
  })
  const said = await loadUntil(offline.session, "c1", is).catch((e: Error) => e.message)
  expect(said).toBe("offline")
})

test("a Thread opened from an old message leaves the chat's loaded messages without a hole", async () => {
  const flow = [say(501, noon), say(502, noon)].map((m) => ({ ...m, conversationId: "c1" }) as Message)
  const root = { ...say(4, noon - DAY), conversationId: "c1" } as Message
  const f = session({ messages: { c1: flow } }, () => ({ root, replies: [], subscribed: true, mutedUntil: null }))
  await loadThread(f.session, root.id)
  expect(f.store().messages["c1"]!.map((m) => m.seq)).toEqual([501, 502])
  expect(findRoot(f.store(), root.id)).toBe(root)
})

test("a Thread's older replies join the newer ones; those past a hole make way for them", async () => {
  const reply = (n: number) => ({ ...say(n, noon + n), conversationId: "c1", threadRootId: "r" }) as Message
  const from = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => reply(a + i))
  const root = { id: "r", conversationId: "c1" }
  let count = 150
  const f = session({}, (_, p) => {
    const replies = from(1, count).filter((m) => p.beforeSeq === null || m.seq < p.beforeSeq)
    return { root, replies: replies.slice(-100), subscribed: true, mutedUntil: null }
  })
  const seqs = () => f.store().threads["r"]!.map((m) => m.seq)
  await loadThread(f.session, "r")
  expect([seqs()[0], seqs().length]).toEqual([51, 100])
  expect(await loadOlderReplies(f.session, "r")).toBe(50)
  expect([seqs()[0], seqs().length]).toEqual([1, 150])
  // Still joined: they stay.
  count = 160
  await loadThread(f.session, "r")
  expect(seqs().length).toBe(160)
  count = 400
  await loadThread(f.session, "r")
  expect([seqs()[0], seqs().length]).toEqual([301, 100])
  expect(await loadRepliesUntil(f.session, "r", (m) => m.seq <= 120)).toBe("here")
  expect([seqs()[0], seqs().length]).toEqual([101, 300])
})
