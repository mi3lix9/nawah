import { applyBootstrap, applyGroupGet, bootstrap, type Call, emptyStore, type Store } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import { NawahClient } from "@nawah/client"
import { Effect, ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { addSearch, findAll, placeOf, plain, recentPlaces, unloadedGroups } from "../src/features/shell/find.ts"
import { inboxOf, needsOf, readItems, unreadItems } from "../src/features/shell/waiting.ts"

/** Asks a fresh demo server, and lets go of it whatever happens: a live client keeps the run from ending. */
const ask = async <A>(f: (call: Call) => Effect.Effect<A, unknown>): Promise<A> => {
  const rt = ManagedRuntime.make(layerFake(new FakeDb()))
  try {
    return await rt.runPromise(Effect.flatMap(NawahClient, (c) => f(c.call)) as never)
  } finally {
    await rt.dispose()
  }
}
const load = () =>
  ask((call) =>
    Effect.gen(function* () {
      const s = applyBootstrap(emptyStore, yield* bootstrap(call))
      return applyGroupGet(s, yield* call("groups.get", { groupId: "g_team" as never }))
    }),
  )
const store = load()
const names = (s: Store, q: string, kind: Parameters<typeof findAll>[2] = null) =>
  findAll(s, q, kind).chats.map((c) => (c._tag === "chat" && c.row.type === "group" ? c.row.group.name : c._tag))

test("a word finds chats, Rooms and what was said in a chat, not only titles (SH-05)", async () => {
  const s = await store
  expect(findAll(s, "reconnect", null).messages.length > 0).toBe(true)
  expect(findAll(s, "#gener", null).rooms.map((r) => r.room.name)).toEqual(["general"])
  expect(names(s, "book").includes("Book Club")).toBe(true)
  expect(findAll(s, "@hussein", "people").chats.length > 0).toBe(true)
})

test("a pin notice is not something that was said", async () => {
  const s = await store
  const page = await ask((call) =>
    call("groups.get", { groupId: "g_team" as never }).pipe(
      Effect.flatMap((g) =>
        call("messages.list", {
          conversationId: g.rooms.find((r) => r.room.name === "general")!.room.conversationId,
          beforeSeq: null,
          limit: 50,
        }),
      ),
    ),
  )
  const room = page[0]!.conversationId
  const found = findAll({ ...s, messages: { ...s.messages, [room]: page } }, "excerpt", null)
  expect(page.some((m) => m.body.includes("excerpt"))).toBe(true)
  expect(found.messages.length).toBe(0)
})

test("Groups whose Rooms aren't here yet are the ones to load", async () => {
  const s = await store
  const ids = unloadedGroups(s)
  expect(ids.includes("g_team")).toBe(false)
  expect(ids.every((id) => s.groups[id] === undefined)).toBe(true)
})

test("a kind keeps only itself, and nothing typed finds nothing", async () => {
  const s = await store
  const groups = findAll(s, "a", "groups")
  expect(groups.chats.every((c) => c._tag === "chat" && c.row.type === "group")).toBe(true)
  expect([groups.rooms.length, groups.messages.length]).toEqual([0, 0])
  expect(findAll(s, "  ", null)).toEqual({ chats: [], rooms: [], messages: [] })
})

test("Arabic is found however it is typed", () => {
  expect(plain("أحمد")).toBe(plain("احمد"))
  expect(plain("مُراجعة")).toBe(plain("مراجعه"))
})

test("a message says its Room and Group, a chat only its name", async () => {
  const s = await store
  const room = s.groups["g_team"]!.rooms.find((r) => r.room.name === "general")!
  expect(placeOf(s, room.room.conversationId)).toEqual({ name: "general", group: "Nawah Team" })
})

test("last searches are kept once each, newest first", () => {
  expect(addSearch(["keys", "release"], " Release ")).toEqual(["Release", "keys"])
  expect(addSearch(["keys"], "a")).toEqual(["keys"])
  expect(addSearch(["1a", "2a", "3a", "4a", "5a"], "6a").length).toBe(5)
})

test("the Inbox counts each thing once, and reading it takes it off the card but not off the list", async () => {
  const s = await store
  const needs = needsOf(s)
  expect(needs.all > 0).toBe(true)
  expect(needs.approvals + needs.mentions + needs.others).toBe(needs.all)
  expect(new Set(inboxOf(s).map((w) => w.id)).size).toBe(inboxOf(s).length)
  const read = readItems(s, unreadItems(s), 1)
  expect(needsOf(read).all).toBe(needs.approvals)
  expect(inboxOf(read).length).toBe(inboxOf(s).length)
})

test("on a company server Rooms and everyone who works here are found, and its own Group isn't a chat", async () => {
  const open = await store
  const members = await ask((call) => call("groups.members", { groupId: "g_team" as never }))
  const s: Store = {
    ...open,
    contacts: [],
    home: open.home.filter((r) => r.type === "group"),
    server: { ...open.server, rules: { ...open.server.rules, mode: "workspace" } },
    myServer: { ...open.myServer, homeGroupId: "g_team" as never },
  }
  const kinds = (q: string) => findAll(s, q, null, members).chats.map((c) => c._tag)
  expect(kinds("hussein")).toEqual(["person"])
  expect(kinds("atlas")).toEqual(["bot"])
  expect(kinds("nawah team")).toEqual([])
  expect(findAll(s, "gener", null, members).rooms.length).toBe(1)
  // Its other Groups are.
  expect(kinds("product team")).toEqual(["chat"])
  expect(recentPlaces(s).some((p) => p._tag === "chat" && p.row.type === "group")).toBe(true)
  expect(recentPlaces(s).some((p) => p._tag === "room" && p.groupId === "g_team")).toBe(true)
})

test("before anything is typed the recent chats and Rooms are there, and a Group with several Rooms is there as those", async () => {
  const s = await store
  const places = recentPlaces(s)
  const rooms = places.flatMap((p) => (p._tag === "room" ? [p] : []))
  expect(rooms.length).toBe(3)
  expect(new Set(rooms.map((r) => r.groupId))).toEqual(new Set(["g_team"]))
  // What is new for me comes first.
  const isNew = (id: string) => s.groups["g_team"]!.rooms.find((r) => r.room.id === id)!.unread
  const news = rooms.map((r) => isNew(r.room.id))
  expect(news).toEqual([...news].sort((a, b) => Number(b) - Number(a)))
  expect(places.some((p) => p._tag === "chat")).toBe(true)
  expect(places.some((p) => p._tag === "chat" && p.row.type === "group" && p.row.group.id === "g_team")).toBe(false)
})
