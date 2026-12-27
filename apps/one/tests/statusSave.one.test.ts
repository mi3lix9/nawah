import { applyBootstrap, bootstrap, type Call, emptyStore, NawahClient, type Store } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import type { ChatRef } from "@nawah/contracts"
import { Effect, ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { levelOf } from "../src/features/shell/levels.ts"
import { saveLevel } from "../src/features/shell/saveLevel.ts"
import { setCustom, setDnd } from "../src/features/status/save.ts"

const start = async (prepare: (db: FakeDb) => void = () => {}) => {
  const db = new FakeDb()
  prepare(db)
  const rt = ManagedRuntime.make(layerFake(db))
  let store = await rt.runPromise(
    Effect.gen(function* () {
      const { call } = (yield* NawahClient) as { call: Call }
      return applyBootstrap(emptyStore, yield* bootstrap(call))
    }) as unknown as Effect.Effect<Store>,
  )
  await rt.dispose()
  const calls: Array<{ payload: any; ok: (x?: unknown) => void; no: () => void }> = []
  const listeners = new Set<() => void>()
  const session = {
    getState: () => ({ store, connection: "online" }),
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    update: (f: (s: Store) => Store) => {
      store = f(store)
      listeners.forEach((l) => l())
    },
    call: (_: string, payload: any) =>
      new Promise((ok, no) => calls.push({ payload, ok: (x = payload) => ok(x), no: () => no(new Error("no")) })),
  }
  return { session: session as never, calls, store: () => store }
}
const tick = () => new Promise<void>((done) => void setTimeout(() => done(), 0))
const later = (h: number) => (Date.now() + h * 3_600_000) as never

test("Do not disturb given another end while the first is on its way ends at the second", async () => {
  const f = await start()
  const [one, two] = [later(1), later(9)]
  void setDnd(f.session, true, one)
  await tick()
  void setDnd(f.session, true, two)
  f.calls[0]!.ok()
  await tick()
  expect(f.calls[1]!.payload.dndUntil).toBe(two)
  f.calls[1]!.ok()
  await tick()
  // Sent once: the next status leaves its end alone.
  void setCustom(f.session, { text: "Lunch" } as never)
  await tick()
  expect("dndUntil" in f.calls[2]!.payload).toBe(false)
  f.calls[2]!.ok({ ...f.calls[2]!.payload, dndUntil: two })
  await tick()
})

test("Do not disturb that didn't save says nothing of itself with the next status", async () => {
  const f = await start()
  const failed = setDnd(f.session, true).catch(() => "failed")
  await tick()
  f.calls[0]!.no()
  expect(await failed).toBe("failed")
  void setCustom(f.session, { text: "Lunch" } as never)
  await tick()
  expect("dndUntil" in f.calls[1]!.payload).toBe(false)
  f.calls[1]!.ok({ ...f.calls[1]!.payload, dndUntil: null })
  await tick()
})

test("two quick levels: the last one holds, and a failed one shows what the server has", async () => {
  const f = await start()
  const ref = { _tag: "Group", id: "g_team" } as unknown as ChatRef
  const was = levelOf(f.store(), ref)
  const [one, two] = [saveLevel(f.session, ref, "mentions"), saveLevel(f.session, ref, "nothing")]
  two.catch(() => {})
  await tick()
  expect(levelOf(f.store(), ref)).toBe("nothing")
  expect(f.calls.length).toBe(1)
  f.calls[0]!.no()
  expect(await one).toBe(false)
  await tick()
  f.calls[1]!.no()
  await tick()
  expect(levelOf(f.store(), ref)).toBe(was)
})

test("a Room's level changes at once also when its Group was never opened", async () => {
  let ref = {} as ChatRef
  const f = await start((db) => {
    const room = [...db.rooms.values()].find((r) => r.groupId === "g_team")!
    ref = { _tag: "Conversation", id: room.conversationId }
    db.chats.setLevel(ref, "mentions")
  })
  expect(f.store().groups["g_team"]).toBe(undefined)
  expect(levelOf(f.store(), ref)).toBe("mentions")
  void saveLevel(f.session, ref, "nothing")
  expect(levelOf(f.store(), ref)).toBe("nothing")
  await tick()
  f.calls[0]!.ok()
  await tick()
  void saveLevel(f.session, ref, null)
  await tick()
  expect(f.calls[1]!.payload.level).toBe(null)
  expect(levelOf(f.store(), ref)).toBe(null)
  f.calls[1]!.ok()
  await tick()
})
