import { type HomeRow, MUTE_FOREVER, OPEN_MY_SERVER, WORKSPACE_RULES } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { feedTabShown } from "./channels.ts"
import { FakeDb } from "./fake/db.ts"
import { unreadConversations } from "./select.ts"
import { folderRows } from "./folders.ts"
import { emptyStore, type GroupView, type Store } from "./store.ts"
import {
  chatsOf,
  chatsUnread,
  companyMark,
  homeGroup,
  homeGroupId,
  homeRoom,
  isHomeGroup,
  membersWithoutChat,
  workspacePeople,
} from "./workspace.ts"

const NOW = 1_760_000_000_000
const ids = (list: ReadonlyArray<{ readonly person: { readonly id: string } }>) => list.map((p) => p.person.id)

/** The demo server's store, as a client has it after the bootstrap and `groups.get`. */
const demo = (workspace = true, rules: object = {}) => {
  const db = new FakeDb(() => NOW, workspace ? { rules: { ...WORKSPACE_RULES, ...rules } } : {})
  const store: Store = {
    ...emptyStore,
    me: db.personWithStatus(db.meId),
    server: { ...emptyStore.server, rules: db.serverRules },
    myServer: db.myServer(),
    home: db.homeRows(),
    groups: { g_team: db.groupInfo("g_team") },
  }
  return { db, store }
}

const withChats = (store: Store, f: (r: HomeRow, i: number) => HomeRow): Store => ({
  ...store,
  home: store.home.map(f),
})
const quiet = (store: Store) => withChats(store, (r) => (r.type === "group" ? r : { ...r, unread: false }))

describe("the workspace's Group", () => {
  it("is null on an open server, whatever the server says", () => {
    const { store } = demo(false)
    assert.isNull(homeGroupId({ ...store, myServer: { ...OPEN_MY_SERVER, homeGroupId: "g_team" as never } }))
    assert.isUndefined(homeGroup(store))
    assert.isNull(homeRoom(store, null))
  })

  it("the demo workspace has one Group and only its people", () => {
    const { db, store } = demo()
    assert.deepStrictEqual(
      store.home.flatMap((r) => (r.type === "group" ? [r.group.id as string] : [])),
      ["g_team"],
    )
    assert.strictEqual(homeGroup(store)?.group.id, "g_team")
    assert.deepStrictEqual(
      db.search("mama", 20).map((p) => p.person.id),
      [],
    )
    assert.isAbove(demo(false).db.search("mama", 20).length, 0)
  })

  it("the company tab opens the last Room, or the first when it is gone", () => {
    const { store } = demo()
    const bugs = homeGroup(store)!.rooms.find((r) => r.room.name === "bugs")!.room.id
    assert.strictEqual(homeRoom(store, bugs)?.room.name, "bugs")
    assert.strictEqual(homeRoom(store, "r_gone")?.room.name, "general")
    assert.strictEqual(homeRoom(store, null)?.room.name, "general")
  })
})

const homeRow = (store: Store, f: (r: Extract<HomeRow, { type: "group" }>) => HomeRow) =>
  withChats(store, (r) => (r.type === "group" && r.group.id === "g_team" ? f(r) : r))
const roomsOf = (store: Store, f: (r: GroupView["rooms"][number]) => object): Store => {
  const view = store.groups["g_team"]!
  return { ...store, groups: { g_team: { ...view, rooms: view.rooms.map((r) => ({ ...r, ...f(r) })) } } }
}

describe("the company tab's mark", () => {
  const none = roomsOf(demo().store, () => ({ unread: false, mentioned: false, level: null, mutedUntil: null }))
  const bugs = (over: object) => roomsOf(none, (r) => (r.room.name === "bugs" ? { unread: true, ...over } : {}))

  it("is @ for a mention, else a dot for an unread Room", () => {
    assert.isNull(companyMark(none, NOW))
    assert.strictEqual(companyMark(bugs({}), NOW), "unread")
    assert.strictEqual(companyMark(bugs({ mentioned: true }), NOW), "mention")
  })

  it("says nothing for a muted Room or Group", () => {
    assert.isNull(companyMark(bugs({ mutedUntil: MUTE_FOREVER }), NOW))
    assert.isNull(companyMark(bugs({ mentioned: true, mutedUntil: MUTE_FOREVER }), NOW))
    const muted = homeRow(bugs({ mentioned: true }), (r) => ({ ...r, mutedUntil: MUTE_FOREVER }))
    assert.isNull(companyMark(muted, NOW))
  })

  it("goes by the Group's own counts until its Rooms are loaded", () => {
    const row = (over: object) =>
      homeRow({ ...none, groups: {} }, (r) => ({ ...r, mentioned: false, unreadRooms: 0, badgeRooms: 0, ...over }))
    assert.isNull(companyMark(row({}), NOW))
    assert.strictEqual(companyMark(row({ unreadRooms: 2, badgeRooms: 2 }), NOW), "unread")
    assert.strictEqual(companyMark(row({ unreadRooms: 2, badgeRooms: 2, mentioned: true }), NOW), "mention")
  })

  it("is nothing on an open server", () => assert.isNull(companyMark(demo(false).store, NOW)))
})

describe("the Chats tab", () => {
  it("has people, Bots and other Groups, never the main one, and its badge leaves that out", () => {
    const { store } = demo(true, { createGroups: "everyone" })
    const groups = folderRows(chatsOf(store), null, NOW).flatMap(({ row }) =>
      row.type === "group" ? [row.group.id as string] : [],
    )
    assert.isAbove(groups.length, 0)
    assert.notInclude(groups, "g_team")
    const loud = homeRow(quiet({ ...store, groups: {} }), (r) => ({ ...r, unreadRooms: 4, badgeRooms: 4 }))
    assert.isAbove(chatsUnread(loud, NOW), 0)
    assert.strictEqual(chatsUnread(loud, NOW), unreadConversations(loud, NOW) - 1)
  })

  it("is an open server's as it is", () => {
    const { store } = demo(false)
    assert.strictEqual(chatsOf(store), store)
    assert.strictEqual(chatsUnread(store, NOW), unreadConversations(store, NOW))
  })

  it("only the main Group is the company's", () => {
    assert.isTrue(isHomeGroup(demo().store, "g_team"))
    assert.isFalse(isHomeGroup(demo().store, "g_product"))
    assert.isFalse(isHomeGroup(demo(false).store, "g_team"))
  })
})

describe("the company's people", () => {
  it("People has every member, me too, then the Bots", () => {
    const { db, store } = demo()
    const members = db.groupMembers("g_team")
    const all = workspacePeople(store, members, "")
    assert.sameMembers(ids([...all.online, ...all.rest]), ids(members.people))
    assert.strictEqual(all.bots.length, members.bots.length)
    const found = workspacePeople(store, members, " @HUSS")
    assert.deepStrictEqual(ids([...found.online, ...found.rest]), ["p_hussein"])
    assert.deepStrictEqual(found.bots, [])
  })

  it("search finds members I have no chat with yet, never me", () => {
    const { db, store } = demo()
    const members = db.groupMembers("g_team")
    assert.notInclude(ids(membersWithoutChat(store, members, "").people), "p_hussein")
    const none = membersWithoutChat({ ...store, home: [] }, members, "")
    assert.sameMembers(
      ids(none.people),
      ids(members.people).filter((id) => id !== db.meId),
    )
    assert.strictEqual(none.bots.length, members.bots.length)
  })

  it("the Feed tab needs Channels on, even when I asked for it", () => {
    const { store } = demo()
    const shown: Store = { ...store, feedPrefs: { ...store.feedPrefs, tab: "shown" } }
    assert.isFalse(feedTabShown(shown))
    assert.isTrue(feedTabShown({ ...shown, server: emptyStore.server }))
  })
})
