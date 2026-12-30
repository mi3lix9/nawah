import { type HomeRow, MUTE_FOREVER, type NotifyLevel, WORKSPACE_RULES } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { type CatchUpItem, catchUp, catchUpPages, newCount } from "./catchUp.ts"
import { FakeDb } from "./fake/db.ts"
import { markConversationRead } from "./live.ts"
import { emptyStore, type GroupView, type Store } from "./store.ts"

const NOW = 1_760_000_000_000

/** A workspace with other Groups, everything read. */
const demo = (loaded: ReadonlyArray<string> | null = null) => {
  const db = new FakeDb(() => NOW, { rules: { ...WORKSPACE_RULES, createGroups: "everyone" } })
  const home = db.homeRows()
  const groupIds = home.flatMap((r) => (r.type === "group" ? [r.group.id as string] : []))
  const store: Store = {
    ...emptyStore,
    me: db.personWithStatus(db.meId),
    server: { ...emptyStore.server, rules: db.serverRules },
    myServer: db.myServer(),
    home: home.map((r): HomeRow =>
      r.type === "group"
        ? { ...r, unreadRooms: 0, badgeRooms: 0, mentioned: false, mutedUntil: null, level: "all" }
        : { ...r, unread: false, mentioned: false, mutedUntil: null, level: "all" },
    ),
    groups: Object.fromEntries(
      (loaded ?? groupIds).map((id): [string, GroupView] => {
        const view = db.groupInfo(id)
        return [
          id,
          {
            ...view,
            rooms: view.rooms.map((r) => ({ ...r, unread: false, mentioned: false, mutedUntil: null, level: null })),
          },
        ]
      }),
    ),
  }
  return { db, store, others: groupIds.filter((id) => id !== "g_team") }
}
type Room = Partial<{ unread: boolean; mentioned: boolean; mutedUntil: number | null; level: NotifyLevel | null }>
const room = (store: Store, groupId: string, name: string | number, change: Room): Store => {
  const view = store.groups[groupId]!
  const rooms = view.rooms.map((r, i) => (r.room.name === name || i === name ? { ...r, ...change } : r))
  return { ...store, groups: { ...store.groups, [groupId]: { ...view, rooms } } }
}
const row = (store: Store, is: (r: HomeRow, i: number) => boolean, change: object): Store => ({
  ...store,
  home: store.home.map((r, i) => (is(r, i) ? ({ ...r, ...change } as HomeRow) : r)),
})
const group = (id: string) => (r: HomeRow) => r.type === "group" && r.group.id === id
const chats = (store: Store) => store.home.flatMap((r) => (r.type === "conversation" ? [r] : []))
const chat = (id: string) => (r: HomeRow) => r.type === "conversation" && r.conversation.id === id
const kinds = (items: ReadonlyArray<CatchUpItem>) => items.map((i) => `${i.kind} ${i.name}`)

describe("catchUp", () => {
  it("is empty with nothing new, and on an open server", () => {
    const { store } = demo()
    assert.deepStrictEqual(catchUp(store, NOW), [])
    const unread = row(store, (r) => r.type === "conversation", { unread: true })
    assert.isAbove(catchUp(unread, NOW).length, 1)
    const open = { ...unread, server: { ...unread.server, rules: { ...unread.server.rules, mode: "open" as const } } }
    assert.deepStrictEqual(catchUp(open, NOW), [])
    // Not known yet which Group is the main one: it would show as another one.
    assert.deepStrictEqual(catchUp({ ...unread, myServer: { ...unread.myServer, homeGroupId: null } }, NOW), [])
  })

  it("has unread Chats and Bot chats, latest first", () => {
    const { store } = demo()
    const items = catchUp(
      row({ ...store, home: [...store.home].reverse() }, (r) => r.type === "conversation", { unread: true }),
      NOW,
    )
    assert.strictEqual(items.length, chats(store).filter((r) => r.conversation.request === null).length)
    assert.isTrue(items.some((i) => i.kind === "chat" && i.row.conversation.kind === "bot-chat"))
    const at = items.map((i) => i.at)
    assert.deepStrictEqual(
      at,
      [...at].sort((a, b) => b - a),
    )
  })

  it("has the main Group's Rooms only where I'm mentioned", () => {
    const { store } = demo()
    const unread = room(store, "g_team", "general", { unread: true })
    assert.deepStrictEqual(catchUp(unread, NOW), [])
    const named = room(unread, "g_team", "bugs", { unread: true, mentioned: true })
    assert.deepStrictEqual(kinds(catchUp(named, NOW)), ["room bugs"])
  })

  it("has another Group as one circle, with a page for each Room that is new", () => {
    const { store, others } = demo()
    const id = others.find((x) => store.groups[x]!.rooms.length > 1)!
    const two = room(room(store, id, 0, { unread: true }), id, 1, { unread: true })
    const [only, ...rest] = catchUp(two, NOW)
    assert.strictEqual(rest.length, 0)
    assert.isTrue(only?.kind === "group" && only.rooms === 2)
    assert.strictEqual(catchUpPages([only!], null).length, 2)
    // The Room that mentions me has a circle of its own, and isn't there twice.
    const named = catchUp(room(two, id, 1, { mentioned: true }), NOW)
    assert.deepStrictEqual(named.map((i) => i.kind).sort(), ["group", "room"])
    const pages = catchUpPages(named, null).map((p) => p.conversationId)
    assert.strictEqual(new Set(pages).size, 2)
  })

  it("shows a Group that isn't loaded, without pages; never the main one", () => {
    const { store, others } = demo([])
    const s = row(store, (r) => r.type === "group", { unreadRooms: 2, badgeRooms: 2 })
    const items = catchUp(s, NOW)
    assert.strictEqual(items.length, others.length)
    assert.isTrue(items.every((i) => i.kind === "group" && i.pages === null && i.rooms === 2))
  })

  it("leaves out what is muted, unless I'm mentioned", () => {
    const { store, others } = demo()
    const id = chats(store)[0]!.conversation.id
    const muted = row(store, chat(id), { unread: true, mutedUntil: MUTE_FOREVER })
    assert.deepStrictEqual(catchUp(muted, NOW), [])
    assert.strictEqual(catchUp(row(muted, chat(id), { mentioned: true }), NOW).length, 1)

    const quiet = room(row(store, group(others[0]!), { mutedUntil: MUTE_FOREVER }), others[0]!, 0, { unread: true })
    assert.deepStrictEqual(catchUp(quiet, NOW), [])
    assert.deepStrictEqual(
      catchUp(room(quiet, others[0]!, 0, { mentioned: true }), NOW).map((i) => i.kind),
      ["room"],
    )
    const mutedRoom = room(store, others[0]!, 0, { unread: true, mutedUntil: MUTE_FOREVER })
    assert.deepStrictEqual(catchUp(mutedRoom, NOW), [])
  })

  it("follows the level: mentions only, or nothing at all", () => {
    const { store } = demo()
    const id = chats(store)[0]!.conversation.id
    const at = (level: NotifyLevel, mentioned: boolean) =>
      catchUp(row(store, chat(id), { unread: true, level, mentioned }), NOW).length
    assert.deepStrictEqual([at("mentions", false), at("mentions", true), at("nothing", true)], [0, 1, 0])
    const off = room(store, "g_team", "bugs", { unread: true, mentioned: true, level: "nothing" })
    assert.deepStrictEqual(catchUp(off, NOW), [])
  })

  it("leaves out someone who only asks to chat", () => {
    const { db, store } = demo()
    db.receiveRequest("p_mahdi", "Hi")
    const asks = db.homeRows().filter((r) => r.type === "conversation" && r.conversation.request !== null)
    assert.strictEqual(asks.length, 1)
    assert.isTrue(asks[0]!.type === "conversation" && asks[0]!.unread)
    assert.deepStrictEqual(catchUp({ ...store, home: [...store.home, ...asks] }, NOW), [])
  })
})

describe("the pages", () => {
  it("start at the circle that was pressed, and still have them all", () => {
    const { store } = demo()
    const items = catchUp(
      row(store, (r) => r.type === "conversation", { unread: true }),
      NOW,
    )
    const ids = (from: string | null) => catchUpPages(items, from).map((p) => p.conversationId)
    assert.deepStrictEqual(ids(items[2]!.key), [...ids(null).slice(2), ...ids(null).slice(0, 2)])
    assert.deepStrictEqual(ids("c:gone"), ids(null))
  })

  it("count what is new, and say when older ones aren't here; read, the circle goes", () => {
    const { db, store } = demo()
    const id = chats(store).find(
      (r) => r.conversation.kind === "chat" && db.list(r.conversation.id, null, 50).length > 3,
    )!.conversation.id
    const messages = db.list(id, null, 50)
    const conversation = { ...db.conversationInfo(id), lastReadSeq: 0 }
    const s: Store = {
      ...row(store, chat(id), { unread: true }),
      conversations: { [id]: conversation },
      messages: { [id]: messages },
    }
    const theirs = messages.filter((m) => m.authorId !== db.meId && m.kind !== "system").length
    assert.deepStrictEqual(newCount(s, id), { count: theirs, more: messages[0]!.seq > 1 })
    assert.isTrue(newCount({ ...s, messages: { [id]: messages.slice(2) } }, id)?.more)
    assert.isNull(newCount(store, id))
    assert.strictEqual(catchUp(s, NOW).length, 1)
    assert.deepStrictEqual(catchUp(markConversationRead(s, id, messages.at(-1)!.seq), NOW), [])
  })
})
