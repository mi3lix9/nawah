import { expect, test } from "one/test"
import { Gone, saveInTurn, type Thing } from "../src/session/saveInTurn.ts"

type Doc = { readonly a: number; readonly b: number }
let n = 0
/** One document on a server that answers when the test says. */
const world = (start: Doc | undefined = { a: 0, b: 0 }) => {
  let now: Doc | undefined = start
  const listeners = new Set<() => void>()
  const set = (v: Doc | undefined) => {
    now = v
    listeners.forEach((l) => l())
  }
  const thing: Thing<Doc> = {
    key: `doc${n++}`,
    read: () => now,
    write: set,
    subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)),
  }
  const sent: Array<{ doc: Doc; ok: () => void; no: () => void }> = []
  const send = (doc: Doc) =>
    new Promise<Doc>((ok, no) => sent.push({ doc, ok: () => ok(doc), no: () => no(new Error("no")) }))
  const save = (patch: Partial<Doc>) => {
    const out: { got?: boolean | string } = {}
    saveInTurn(thing, (d) => ({ ...d, ...patch }), send).then(
      (x) => (out.got = x),
      (e: Error) => (out.got = e instanceof Gone ? "gone" : e.message),
    )
    return out
  }
  return { save, sent, set, now: () => now, watched: () => listeners.size }
}
const tick = () => new Promise<void>((done) => void setTimeout(() => done(), 0))

test("each shows at once, waits its turn, and is built on the one before", async () => {
  const w = world()
  const [one, two] = [w.save({ a: 1 }), w.save({ b: 2 })]
  expect(w.now()).toEqual({ a: 1, b: 2 })
  await tick()
  expect(w.sent.length).toBe(1)
  w.sent[0]!.ok()
  await tick()
  expect(w.sent[1]!.doc).toEqual({ a: 1, b: 2 })
  w.sent[1]!.ok()
  await tick()
  expect([one.got, two.got, w.watched()]).toEqual([true, true, 0])
})

test("failing with nothing newer shows what the server has, also after two failures", async () => {
  const w = world()
  const [one, two] = [w.save({ a: 1 }), w.save({ a: 2 })]
  await tick()
  w.sent[0]!.no()
  await tick()
  expect(w.now()).toEqual({ a: 2, b: 0 })
  expect(one.got).toBe(false)
  w.sent[1]!.no()
  await tick()
  expect(w.now()).toEqual({ a: 0, b: 0 })
  expect(two.got).toBe("no")
})

test("what a failed one changed goes with the newer one", async () => {
  const w = world()
  w.save({ a: 1 })
  w.save({ b: 2 })
  await tick()
  w.sent[0]!.no()
  await tick()
  expect(w.sent[1]!.doc).toEqual({ a: 1, b: 2 })
})

test("another device's change stays, under mine", async () => {
  const w = world()
  w.save({ a: 1 })
  const two = w.save({ a: 3 })
  await tick()
  w.set({ a: 0, b: 9 })
  expect(w.now()).toEqual({ a: 3, b: 9 })
  w.sent[0]!.no()
  await tick()
  expect(w.sent[1]!.doc).toEqual({ a: 3, b: 9 })
  w.sent[1]!.no()
  await tick()
  expect(w.now()).toEqual({ a: 0, b: 9 })
  expect(two.got).toBe("no")
})

test("changed back while the first is on its way, it is sent too; what is already so isn't", async () => {
  const w = world()
  w.save({ a: 1 })
  w.save({ a: 0 })
  await tick()
  w.sent[0]!.ok()
  await tick()
  expect(w.sent[1]!.doc).toEqual({ a: 0, b: 0 })
  w.sent[1]!.ok()
  await tick()
  const same = w.save({ a: 0 })
  await tick()
  expect([same.got, w.sent.length]).toEqual([true, 2])
})

test("deleted on another device, it isn't sent and doesn't come back", async () => {
  const w = world()
  w.save({ a: 1 })
  const two = w.save({ a: 2 })
  await tick()
  w.set(undefined)
  w.sent[0]!.no()
  await tick()
  expect([w.now(), two.got, w.sent.length]).toEqual([undefined, "gone", 1])
})

test("what can't be shown any more is still sent, once", async () => {
  const listeners = new Set<() => void>()
  let shows = 0
  const thing: Thing<string> = {
    key: `doc${n++}`,
    read: () => "all",
    write: () => {
      shows++
      if (shows > 20) throw new Error("goes round")
      listeners.forEach((l) => l())
    },
    subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)),
  }
  const sent: Array<string> = []
  const got = await saveInTurn(
    thing,
    () => "nothing",
    async (v) => (sent.push(v), v),
  )
  expect([got, sent.join()]).toEqual([true, "nothing"])
})
