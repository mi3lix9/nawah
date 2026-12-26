import {
  applyBootstrap,
  applyGroupGet,
  bootstrap,
  type Call,
  countedRooms,
  emptyStore,
  NawahClient,
  rowCounts,
  type Store,
} from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import { Effect, ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { refOfRoom, roomCounts, withLevel, withMute } from "../src/features/shell/levels.ts"
import { acceptedHere, asksMe, requestsOf, withoutChat } from "../src/features/shell/requests.ts"

const load = async (db: FakeDb): Promise<Store> => {
  const rt = ManagedRuntime.make(layerFake(db))
  try {
    return await rt.runPromise(
      Effect.gen(function* () {
        const { call } = (yield* NawahClient) as { call: Call }
        const s = applyBootstrap(emptyStore, yield* bootstrap(call))
        return applyGroupGet(s, yield* call("groups.get", { groupId: "g_team" as never }))
      }) as never,
    )
  } finally {
    await rt.dispose()
  }
}
const store = load(new FakeDb())
const team = (s: Store) => s.home.find((r) => r.type === "group" && r.group.id === "g_team")!
const now = Date.now()

test("a Group on Nothing or muted keeps its unread, quietly: it doesn't count", async () => {
  const s = await store
  const ref = { _tag: "Group", id: "g_team" as never } as const
  expect(rowCounts(s, team(s), now)).toBe(true)
  const nothing = withLevel(s, ref, "nothing")
  expect(rowCounts(nothing, team(nothing), now)).toBe(false)
  expect((team(nothing) as { unreadRooms: number }).unreadRooms > 0).toBe(true)
  const muted = withMute(s, ref, now + 60_000)
  expect(rowCounts(muted, team(muted), now)).toBe(false)
})

test("a Room has a level of its own, and follows its Group again when that goes", async () => {
  const s = await store
  const rooms = (x: Store) => x.groups["g_team"]!.rooms
  const at = rooms(s).findIndex((r) => r.unread && !r.mentioned)
  const ref = refOfRoom(rooms(s)[at]!)
  const row = team(s) as Parameters<typeof countedRooms>[1]
  const before = countedRooms(s, row, now)
  const quiet = withLevel(s, ref, "mentions")
  expect(roomCounts(quiet, "g_team", rooms(quiet)[at]!, now)).toBe(false)
  expect(countedRooms(quiet, row, now)).toBe(before - 1)
  const back = withLevel(quiet, ref, null)
  expect(roomCounts(back, "g_team", rooms(back)[at]!, now)).toBe(true)
  expect(roomCounts(withMute(s, ref, now + 60_000), "g_team", rooms(withMute(s, ref, now + 60_000))[at]!, now)).toBe(
    false,
  )
})

test("who asks to chat waits apart from my chats, until I accept or delete", async () => {
  const db = new FakeDb()
  db.receiveRequest("p_mahdi", "Hi! Can I ask about the book club?")
  const s = await load(db)
  const [asks] = requestsOf(s)
  expect(requestsOf(s).length).toBe(1)
  const id = asks!.conversation.id
  expect(
    asksMe(
      acceptedHere(s, id),
      acceptedHere(s, id).home.find((r) => r.type === "conversation" && r.conversation.id === id)!,
    ),
  ).toBe(false)
  expect(requestsOf(withoutChat(s, id)).length).toBe(0)
})
