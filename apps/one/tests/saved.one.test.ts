import { emptyStore, type Store } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import { OPEN_RULES } from "@nawah/contracts"
import { ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { keeper } from "../src/session/keeper.ts"
import { forgetStore, MAX_AGE_MS, readStore, saveStore } from "../src/session/saved.ts"
import { makeSession } from "../src/session/session.ts"

const wait = (ms: number) => new Promise<void>((r) => setTimeout(() => r(), ms))
const real = { kind: "real", url: "https://chat.test", name: null } as const

const device = () => {
  const kept = new Map<string, string>()
  return {
    kept,
    read: (k: string) => kept.get(k) ?? null,
    write: (k: string, v: string | null) => {
      if (v === null) kept.delete(k)
      else kept.set(k, v)
      return true
    },
  }
}

const start = (db: FakeDb, seed?: Store) => {
  const runtime = ManagedRuntime.make(layerFake(db))
  const session = makeSession({
    accountId: "me",
    runtime: runtime as never,
    onEnded: () => {},
    visible: () => true,
    info: { app: "nawah", name: null, rules: OPEN_RULES, needsSetup: false, accountDeletion: false },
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
  // It names whose it is: nobody else is shown it. After 30 days it says too little to show anyone.
  expect(readStore(prefs, real, "p_somebody_else")).toBe(null)
  expect(readStore(prefs, real, store.me!.person.id)?.home.length).toBe(store.home.length)
  expect(readStore(prefs, real, store.me!.person.id, Date.now() + MAX_AGE_MS + 1000)).toBe(null)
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

const unreachable = () => {
  const db = new FakeDb()
  db.trouble.setOnline(false)
  return db
}

check("a start without the server has the saved chats, and says it is offline", async () => {
  const first = start(new FakeDb())
  await wait(400)
  const seed = first.session.getState().store
  await first.stop()
  const { session } = start(unreachable(), seed)
  expect(session.getState().chats).toBe("ready")
  await wait(100)
  expect(session.getState().connection).toBe("offline")
  expect(session.getState().store.home.length).toBe(seed.home.length)
})

check("a first start without the server says the chats didn't load; one that answers has them", async () => {
  const down = start(unreachable())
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

check("a write that fails leaves no older copy behind", async () => {
  const db = new FakeDb()
  db.bots.set("b_qa", { ...db.bots.get("b_qa")!, handle: "qa_bot" })
  const { session } = start(db)
  await wait(400)
  const prefs = device()
  saveStore(prefs, real, session.getState().store)
  expect(prefs.kept.size).toBe(1)
  saveStore({ ...prefs, write: (k, v) => (v === null ? prefs.write(k, v) : false) }, real, session.getState().store)
  expect(prefs.kept.size).toBe(0)
})

check("a Group's long member list stays out of the copy, and it says that there are more", async () => {
  const db = new FakeDb()
  db.bots.set("b_qa", { ...db.bots.get("b_qa")!, handle: "qa_bot" })
  const { session } = start(db)
  await wait(400)
  const s = session.getState().store
  const view = await session.call("groups.get", { groupId: "g_team" as never })
  const many = Array.from({ length: 400 }, (_, i) => ({ ...view.members[1]!, memberId: `p_${i}` as never }))
  const prefs = device()
  saveStore(prefs, real, { ...s, groups: { g_team: { ...view, members: [...view.members, ...many] } } })
  const kept = readStore(prefs, real)!.groups["g_team"]!
  expect(kept.members.length < 60).toBe(true)
  expect(kept.members.some((m) => m.memberId === (s.me!.person.id as string))).toBe(true)
  expect(kept.capped).toBe(true)
})

test("steady activity doesn't put the saving off for ever, and leaving the app saves at once", () => {
  let now = 0
  let due: { readonly at: number; readonly run: () => void } | null = null
  const saves: Array<number> = []
  const k = keeper({
    save: () => void saves.push(now),
    rest: 2000,
    most: 15_000,
    now: () => now,
    after: (ms, run) => {
      const mine = { at: now + ms, run }
      due = mine
      return () => {
        if (due === mine) due = null
      }
    },
  })
  const go = (ms: number) => {
    for (const end = now + ms; now < end;) {
      now += 100
      const d = due as { at: number; run: () => void } | null
      if (d && d.at <= now) {
        due = null
        d.run()
      }
    }
  }
  // Something changes every second.
  for (let i = 0; i < 40; i++) {
    k.changed()
    go(1000)
  }
  expect(saves.length >= 2).toBe(true)
  expect(saves[0]! <= 15_100).toBe(true)
  const before = saves.length
  k.changed()
  k.flush()
  expect(saves.length).toBe(before + 1)
  k.flush()
  expect(saves.length).toBe(before + 1)
})

check("after the server's first answer nothing is left from last time that it didn't confirm", async () => {
  const db = new FakeDb()
  const first = start(db)
  await wait(400)
  const { session: was } = first
  for (const id of ["g_team", "g_book"]) {
    const view = await was.call("groups.get", { groupId: id as never })
    was.update((s) => ({ ...s, groups: { ...s.groups, [id]: view } }))
  }
  const seed = was.getState().store
  await first.stop()
  const lost = seed.home.find((r) => r.type === "conversation" && seed.messages[r.conversation.id] !== undefined)!
  const lostId = lost.type === "conversation" ? (lost.conversation.id as string) : ""
  // While I was away: a Group is gone, a Room of another, and a chat. The chat is the one on screen.
  db.groups.delete("g_book")
  const room = seed.groups["g_team"]!.rooms.at(-1)!.room
  db.rooms.delete(room.id)
  db.conversations.delete(lostId)
  const { session } = start(db, seed)
  session.setOpenConversation(lostId)
  await wait(700)
  const now = session.getState().store
  expect(now.groups["g_book"]).toBe(undefined)
  expect(Object.values(now.groups).some((g) => g.rooms.some((r) => r.room.id === room.id))).toBe(false)
  expect(now.messages[lostId]).toBe(undefined)
  expect(now.conversations[lostId]).toBe(undefined)
  expect(now.contacts.every((p) => !seed.contacts.includes(p))).toBe(true)
})

check("the Group on screen stays there while it is confirmed", async () => {
  const db = new FakeDb()
  const first = start(db)
  await wait(400)
  const view = await first.session.call("groups.get", { groupId: "g_team" as never })
  first.session.update((s) => ({ ...s, groups: { ...s.groups, g_team: view } }))
  const seed = first.session.getState().store
  await first.stop()
  const { session } = start(db, seed)
  session.setOpenGroup("g_team")
  let gone = false
  session.subscribe(() => {
    if (session.getState().store.groups["g_team"] === undefined) gone = true
  })
  await wait(700)
  expect(gone).toBe(false)
  expect(session.getState().store.groups["g_team"] === seed.groups["g_team"]).toBe(false)
})
