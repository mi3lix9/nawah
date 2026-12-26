import { type HomeRow, MUTE_FOREVER, OPEN_MY_SERVER, WORKSPACE_RULES } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { feedTabShown } from "./channels.ts"
import { FakeDb } from "./fake/db.ts"
import { unreadConversations } from "./select.ts"
import { emptyStore, type GroupView, type Store } from "./store.ts"
import {
  chatMatches,
  homeGroup,
  homeGroupId,
  homeRoom,
  homeUnread,
  membersWithoutChat,
  workspaceChats,
  workspacePeople,
} from "./workspace.ts"

const NOW = 1_760_000_000_000
const ids = (list: ReadonlyArray<{ readonly person: { readonly id: string } }>) => list.map((p) => p.person.id)

/** The demo server's store, as a client has it after the bootstrap and `groups.get`. */
const demo = (workspace = true) => {
  const db = new FakeDb(() => NOW, workspace ? { rules: WORKSPACE_RULES } : {})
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

const withRooms = (store: Store, unread: (name: string) => boolean): Store => {
  const view = store.groups["g_team"]!
  const rooms: GroupView["rooms"] = view.rooms.map((r) => ({ ...r, unread: unread(r.room.name) }))
  return { ...store, groups: { g_team: { ...view, rooms } } }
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

  it("Home opens the last room, or the first when it is gone", () => {
    const { store } = demo()
    const bugs = homeGroup(store)!.rooms.find((r) => r.room.name === "bugs")!.room.id
    assert.strictEqual(homeRoom(store, bugs)?.room.name, "bugs")
    assert.strictEqual(homeRoom(store, "r_gone")?.room.name, "general")
    assert.strictEqual(homeRoom(store, null)?.room.name, "general")
  })
})

describe("homeUnread", () => {
  it("counts each unread room and each unread chat in a workspace", () => {
    const store = withRooms(quiet(demo().store), (n) => n === "general" || n === "bugs")
    assert.strictEqual(homeUnread(store, NOW), 2)
    const first = workspaceChats(store)[0]!.conversation.id
    const one = withChats(store, (r) =>
      r.type === "conversation" && r.conversation.id === first ? { ...r, unread: true } : r,
    )
    assert.strictEqual(homeUnread(one, NOW), 3)
    // Muted, it doesn't count.
    const muted = withChats(one, (r) => ({ ...r, mutedUntil: MUTE_FOREVER }))
    assert.strictEqual(homeUnread(muted, NOW), 0)
  })

  it("uses the Group's own count until its rooms are loaded", () => {
    const store = withChats({ ...quiet(demo().store), groups: {} }, (r) =>
      r.type === "group" ? { ...r, unreadRooms: 4, badgeRooms: 3 } : r,
    )
    assert.strictEqual(homeUnread(store, NOW), 3)
    // A server from before levels sends only `unreadRooms`.
    const older = withChats(store, (r) => (r.type === "group" ? { ...r, badgeRooms: null } : r))
    assert.strictEqual(homeUnread(older, NOW), 4)
  })

  it("is the old count on an open server", () => {
    const { store } = demo(false)
    assert.strictEqual(homeUnread(store, NOW), unreadConversations(store, NOW))
  })
})

describe("the workspace's lists", () => {
  it("chats leave the Group out, latest first", () => {
    const { store } = demo()
    const rows = workspaceChats({ ...store, home: [...store.home].reverse() })
    assert.isTrue(rows.every((r) => r.type === "conversation"))
    const at = rows.map((r) => r.lastMessage?.createdAt ?? r.conversation.createdAt)
    assert.deepStrictEqual(
      at,
      [...at].sort((a, b) => b - a),
    )
  })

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

  it("search finds chats by handle, and members I have no chat with yet, never me", () => {
    const { db, store } = demo()
    const members = db.groupMembers("g_team")
    const hussein = workspaceChats(store).find((r) => r.members.people[0]?.person.id === "p_hussein")!
    assert.isTrue(chatMatches(hussein, "@hussein"))
    assert.isFalse(chatMatches(hussein, "omar"))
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
