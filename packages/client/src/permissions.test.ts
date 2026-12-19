import { EVERYONE_DEFAULT, PERMISSIONS } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import { allowedAttachTabs, can, canIn, myGroupPermissions, myRoomPermissions } from "./permissions.ts"
import { emptyStore, type Store } from "./store.ts"

const T0 = 1_760_000_000_000

/** A store holding one Group as the fake server answers `groups.get` for me (Ali, a member of Nawah Team). */
const storeOf = (groupId: string): { db: FakeDb; store: Store } => {
  const db = new FakeDb(() => T0)
  return { db, store: { ...emptyStore, groups: { [groupId]: db.groupInfo(groupId) } } }
}

describe("can", () => {
  it("is whether the set holds the flag", () => {
    assert.isTrue(can(["SendMessages", "ViewRoom"], "SendMessages"))
    assert.isFalse(can(["SendMessages"], "ManageRooms"))
    assert.isFalse(can([], "ViewRoom"))
  })

  it("never trips on a flag name it doesn't know", () => {
    assert.isTrue(can(["FlyToTheMoon", "ViewRoom"], "ViewRoom"))
    assert.isFalse(can(["FlyToTheMoon"], "ViewRoom"))
  })
})

describe("myGroupPermissions and myRoomPermissions", () => {
  it.effect("answer what the server said for the Group and for each room", () =>
    Effect.sync(() => {
      const { db, store } = storeOf("g_team")
      const view = db.groupInfo("g_team")
      assert.deepStrictEqual(myGroupPermissions(store, "g_team"), view.myPermissions)
      for (const { room, myPermissions } of view.rooms)
        assert.deepStrictEqual(myRoomPermissions(store, room.id), myPermissions)
    }),
  )

  it.effect("are empty for a Group or room that isn't loaded", () =>
    Effect.sync(() => {
      const { store } = storeOf("g_team")
      assert.deepStrictEqual(myGroupPermissions(store, "g_nope"), [])
      assert.deepStrictEqual(myRoomPermissions(store, "r_nope"), [])
      assert.deepStrictEqual(myGroupPermissions(emptyStore, "g_team"), [])
    }),
  )

  it.effect("tell a member from an owner: the fake answers the member rights, and everything for an owner", () =>
    Effect.sync(() => {
      const { store: team } = storeOf("g_team")
      const { store: family } = storeOf("g_family")
      const role = (s: Store, id: string) => s.groups[id]!.me.role
      for (const [store, id] of [
        [team, "g_team"],
        [family, "g_family"],
      ] as const) {
        const mine = myGroupPermissions(store, id)
        if (role(store, id) === "member") assert.deepStrictEqual([...mine].sort(), [...EVERYONE_DEFAULT].sort())
        else assert.deepStrictEqual([...mine].sort(), [...PERMISSIONS].sort())
        assert.isTrue(can(mine, "ViewRoom"))
      }
    }),
  )
})

describe("applyLive", () => {
  it.effect("a room that GroupChanged brings in has the Group's permissions until groups.get is asked again", () =>
    Effect.sync(() => {
      const { store } = storeOf("g_team")
      const view = store.groups["g_team"]!
      const room = { ...view.rooms[0]!.room, id: "r_new" as never, conversationId: "c_new" as never }
      const next = applyLive(
        store,
        {
          _tag: "GroupChanged",
          group: view.group,
          sections: view.sections,
          rooms: [...view.rooms.map((r) => r.room), room],
          channelLinks: [],
        },
        { openConversationId: null },
      )
      assert.deepStrictEqual(myRoomPermissions(next, "r_new"), view.myPermissions)
      // The ones it already had keep theirs.
      assert.deepStrictEqual(myRoomPermissions(next, view.rooms[0]!.room.id), view.rooms[0]!.myPermissions)
    }),
  )
})

describe("canIn", () => {
  it.effect("reads the room's set for its conversation, and allows everything in a Chat", () =>
    Effect.sync(() => {
      const { store } = storeOf("g_team")
      const room = store.groups["g_team"]!.rooms[0]!
      const denied: Store = {
        ...store,
        groups: {
          g_team: {
            ...store.groups["g_team"]!,
            rooms: [{ ...room, myPermissions: ["ViewRoom"] }, ...store.groups["g_team"]!.rooms.slice(1)],
          },
        },
      }
      assert.isTrue(canIn(denied, room.room.conversationId, "ViewRoom"))
      assert.isFalse(canIn(denied, room.room.conversationId, "SendMessages"))
      assert.isTrue(canIn(denied, "c_some_chat", "SendMessages"))
    }),
  )
})

describe("allowedAttachTabs", () => {
  it.effect("drops media without AttachMedia and polls without CreatePolls", () =>
    Effect.sync(() => {
      const { store } = storeOf("g_team")
      const room = store.groups["g_team"]!.rooms[0]!
      const only = (perms: ReadonlyArray<string>): Store => ({
        ...store,
        groups: { g_team: { ...store.groups["g_team"]!, rooms: [{ ...room, myPermissions: perms }] } },
      })
      assert.deepStrictEqual(allowedAttachTabs(only(["ViewRoom"]), room.room.conversationId), ["location", "contact"])
      assert.deepStrictEqual(allowedAttachTabs(only(["CreatePolls"]), room.room.conversationId), [
        "location",
        "poll",
        "todo",
        "contact",
      ])
    }),
  )
})
