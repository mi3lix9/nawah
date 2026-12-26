import { emptyStore, type Store } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import { OPEN_RULES } from "@nawah/contracts"
import { ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { forgetStore, readStore, saveStore } from "../src/session/saved.ts"
import { makeSession } from "../src/session/session.ts"

const wait = (ms: number) => new Promise<void>((r) => setTimeout(() => r(), ms))
const real = { kind: "real", url: "https://chat.test", name: null } as const

const device = () => {
  const kept = new Map<string, string>()
  return {
    kept,
    read: (k: string) => kept.get(k) ?? null,
    write: (k: string, v: string | null) => void (v === null ? kept.delete(k) : kept.set(k, v)),
  }
}

const start = (db: FakeDb, seed?: Store) => {
  const runtime = ManagedRuntime.make(layerFake(db))
  const session = makeSession({
    accountId: "me",
    runtime: runtime as never,
    onEnded: () => {},
    visible: () => true,
    info: { app: "nawah", name: null, rules: OPEN_RULES, needsSetup: false },
    onInfo: () => {},
    prefs: { read: () => null, write: () => {} },
    ...(seed ? { seed } : {}),
  })
  const stop = () => session.dispose().then(() => runtime.dispose())
  running.push(stop)
  return { session, stop }
}

/** A client left running keeps the whole run from ending, so each test stops its own, also when it fails. */
const running: Array<() => Promise<void>> = []
const check = (name: string, run: () => void | Promise<void>) =>
  test(name, async () => {
    try {
      await run()
    } finally {
      await Promise.all(running.splice(0).map((stop) => stop()))
    }
  })

check("a saved list comes back on the same server, and only there", async () => {
  const db = new FakeDb()
  // The demo's "qa" is shorter than a handle may be; a server has none like it.
  db.bots.set("b_qa", { ...db.bots.get("b_qa")!, handle: "qa_bot" })
  const { session } = start(db)
  await wait(400)
  const { store } = session.getState()
  const prefs = device()
  saveStore(prefs, real, store)
  const back = readStore(prefs, real)
  expect(back?.me?.person.id).toBe(store.me!.person.id)
  expect(back?.home.length).toBe(store.home.length)
  expect(back?.folders).toEqual(store.folders)
  expect(readStore(prefs, { ...real, url: "https://other.test" })).toBe(null)
  forgetStore(prefs)
  expect(readStore(prefs, real)).toBe(null)
})

check("what can't be read, or an account that hasn't loaded, is nothing saved", () => {
  const prefs = device()
  saveStore(prefs, real, emptyStore)
  expect(prefs.kept.size).toBe(0)
  prefs.write("saved", '{"url":"https://chat.test","store":{"me":3}}')
  expect(readStore(prefs, real)).toBe(null)
})

check("a start without the server has the saved chats, and says it is offline", async () => {
  const first = start(new FakeDb())
  await wait(400)
  const seed = first.session.getState().store
  await first.stop()
  const { session } = start(new FakeDb(Date.now, { network: "down" }), seed)
  expect(session.getState().chats).toBe("ready")
  await wait(100)
  expect(session.getState().connection).toBe("offline")
  expect(session.getState().store.home.length).toBe(seed.home.length)
})

check("a first start without the server says the chats didn't load; one that answers has them", async () => {
  const down = start(new FakeDb(Date.now, { network: "down" }))
  await wait(100)
  expect(down.session.getState().chats).toBe("failed")
  const up = start(new FakeDb())
  await wait(400)
  expect(up.session.getState().chats).toBe("ready")
})

check("a saved page never leaves a gap before the messages that came since", async () => {
  const db = new FakeDb()
  const id = db.homeRows().find((r) => r.type === "conversation")!
  const chat = id.type === "conversation" ? id.conversation.id : ""
  const first = start(db)
  await wait(400)
  const seed = first.session.getState().store
  await first.stop()
  expect(seed.messages[chat]!.length > 0).toBe(true)
  const said = Array.from({ length: 120 }, (_, i) =>
    db.insertMessage({ conversationId: chat, authorId: "p_hussein", body: `new ${i}` }),
  )
  const { session } = start(db, seed)
  session.setOpenConversation(chat)
  await wait(500)
  const now = session.getState().store.messages[chat]!
  const from = now[0]!.seq
  // Every message since the first one shown is there: nothing old stands before a hole.
  expect(now.map((m) => m.seq)).toEqual(
    db.messages
      .get(chat)!
      .map((m) => m.seq)
      .filter((s) => s >= from),
  )
  expect(now.at(-1)!.id).toBe(said.at(-1)!.id)
})
