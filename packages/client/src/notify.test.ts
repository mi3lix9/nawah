import { assert, describe, it } from "@effect/vitest"
import type { HomeRow } from "@nawah/contracts"
import { mutedNow, ownLevels } from "./notify.ts"
import { emptyStore, type Store } from "./store.ts"

const chat = (id: string, patch: object = {}) =>
  ({ type: "conversation", conversation: { id }, level: "all", mutedUntil: null, ...patch }) as unknown as HomeRow
const group = (id: string, patch: object = {}) =>
  ({ type: "group", group: { id }, level: "all", mutedUntil: null, roomNotify: [], ...patch }) as unknown as HomeRow
const room = (conversationId: string, patch: object) => ({ conversationId, level: null, mutedUntil: null, ...patch })

const store = {
  ...emptyStore,
  home: [
    chat("c_plain"),
    chat("c_quiet", { level: "nothing" }),
    group("g_1", {
      level: "mentions",
      mutedUntil: 200,
      roomNotify: [
        room("c_design", { level: "all" }),
        room("c_ops", { mutedUntil: 300 }),
        room("c_old", { mutedUntil: 50 }),
      ],
    }),
  ],
  groups: { g_1: { rooms: [{ room: { name: "design", conversationId: "c_design" } }] } },
} as unknown as Store

describe("chats with an answer of their own", () => {
  it("levels: chats and Groups that aren't at all messages, and Rooms that don't follow their Group", () => {
    assert.deepStrictEqual(
      ownLevels(store).map((x) => [x.ref._tag, x.ref.id as string, x.room, x.value]),
      [
        ["Conversation", "c_quiet", null, "nothing"],
        ["Group", "g_1", null, "mentions"],
        ["Conversation", "c_design", { name: "design" }, "all"],
      ],
    )
  })

  it("mutes that still run; a Room's name is unknown until its Group is loaded", () => {
    assert.deepStrictEqual(
      mutedNow(store, 100).map((x) => [x.ref.id as string, x.room, x.value]),
      [
        ["g_1", null, 200],
        ["c_ops", { name: null }, 300],
      ],
    )
  })
})
