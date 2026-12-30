import { FakeDb, layerFake } from "@nawah/client/fake"
import { catchUp, newCount } from "@nawah/client"
import { WORKSPACE_RULES } from "@nawah/contracts"
import { ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { loadGroup, loadPage, markRead, unloaded } from "../src/features/catchup/load.ts"
import { goBack, goOn, keepUnread, replied, START, withKept } from "../src/features/catchup/progress.ts"
import { makeSession, type Session } from "../src/session/session.ts"

const wait = (ms: number) => new Promise<void>((r) => setTimeout(() => r(), ms))

test("Next marks what showed as read; Keep unread, and what never showed, doesn't", () => {
  const read = goOn(START, "a", "ready")
  expect(read.marks).toBe(true)
  expect([read.to.at, read.to.kept.size]).toEqual([1, 0])
  const kept = keepUnread(read.to, "b")
  expect([kept.at, [...kept.kept]]).toEqual([2, ["b"]])
  for (const state of ["loading", "failed"] as const) {
    const skipped = goOn(START, "a", state)
    expect(skipped.marks).toBe(false)
    expect([...skipped.to.kept]).toEqual(["a"])
  }
  // Gone: nothing to mark, and nothing left unread.
  const gone = goOn(START, "a", "gone")
  expect([gone.marks, gone.to.kept.size]).toEqual([false, 0])
})

test("going back changes nothing but the page, and Next on a kept one reads it after all", () => {
  const back = goBack(keepUnread(START, "a"))
  expect([back.at, [...back.kept]]).toEqual([0, ["a"]])
  expect(goBack(START).at).toBe(0)
  expect(goOn(back, "a", "ready").to.kept.size).toBe(0)
  // The server didn't take the mark.
  expect([...withKept(goOn(back, "a", "ready").to, "a", true).kept]).toEqual(["a"])
})

test("a reply that arrives late moves nobody who went on", () => {
  expect(replied(START, "a", 0).at).toBe(1)
  expect(replied({ at: 3, kept: new Set(["a"]) }, "a", 0)).toEqual({ at: 3, kept: new Set() })
})

/** A signed-in session on a workspace that lets everyone make Groups. */
const inWorkspace = async (body: (db: FakeDb, session: Session) => Promise<void>) => {
  const rules = { ...WORKSPACE_RULES, createGroups: "everyone" as const }
  const db = new FakeDb(Date.now, { rules })
  const live = ManagedRuntime.make(layerFake(db))
  const session = makeSession({
    accountId: "me",
    runtime: live as never,
    onEnded: () => {},
    visible: () => true,
    info: { app: "nawah", name: null, rules, needsSetup: false },
    onInfo: () => {},
    prefs: { read: () => null, write: () => {} },
  })
  try {
    for (let i = 0; i < 100 && session.getState().chats !== "ready"; i++) await wait(50)
    await loadGroup(session, "g_team")
    await body(db, session)
  } finally {
    await session.dispose()
    await live.dispose()
  }
}
const items = (s: Session) => catchUp(s.getState().store, Date.now())
const readOn = (db: FakeDb, id: string) => db.participants.get(id)!.get(db.meId) ?? 0

test("opening a page doesn't mark it as read, on the server or here; Next does", () =>
  inWorkspace(async (db, session) => {
    const chat = items(session).find((i) => i.kind === "chat")!
    const room = items(session).find((i) => i.kind === "room")!
    if (chat.kind !== "chat" || room.kind !== "room") throw new Error("the demo has both")
    for (const { page, key } of [chat, room]) {
      const id = page.conversationId
      const [before, count] = [readOn(db, id), items(session).length]
      await loadPage(session, id)
      await wait(100)
      expect(readOn(db, id)).toBe(before)
      expect(items(session).length).toBe(count)
      const news = newCount(session.getState().store, id)!
      expect(news.count > 0).toBe(true)

      const last = session.getState().store.messages[id]!.at(-1)!.seq
      await markRead(session, id, last)
      expect(readOn(db, id)).toBe(last)
      expect(items(session).some((i) => i.key === key)).toBe(false)
      expect(items(session).length).toBe(count - 1)
    }
  }))

test("a mark the server doesn't take leaves it unread", () =>
  inWorkspace(async (db, session) => {
    const chat = items(session).find((i) => i.kind === "chat")!
    if (chat.kind !== "chat") throw new Error("the demo has one")
    const id = chat.page.conversationId
    await loadPage(session, id)
    db.trouble.fail.add("conversations.markRead")
    const failed = await markRead(session, id, 9999).then(
      () => false,
      () => true,
    )
    expect(failed).toBe(true)
    expect(items(session).some((i) => i.key === chat.key)).toBe(true)
  }))

test("another Group has its pages once it is loaded", () =>
  inWorkspace(async (_db, session) => {
    const groups = unloaded(items(session))
    expect(groups.length > 0).toBe(true)
    await Promise.all(groups.map((id) => loadGroup(session, id)))
    expect(unloaded(items(session))).toEqual([])
    expect(
      items(session)
        .filter((i) => i.kind === "group")
        .every((i) => i.kind === "group" && i.pages!.length > 0),
    ).toBe(true)
  }))
