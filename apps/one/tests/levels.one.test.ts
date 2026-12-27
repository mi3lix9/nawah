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
import { stillMuted, withLevel, withMute } from "../src/features/shell/levels.ts"
import {
  acceptedHere,
  asksMe,
  chatsBadge,
  requestsOf,
  withoutChat,
  withoutRequests,
} from "../src/features/shell/requests.ts"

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
  const room = s.groups["g_team"]!.rooms.find((r) => r.unread && !r.mentioned)!
  const ref = { _tag: "Conversation", id: room.room.conversationId } as const
  const count = (x: Store) => countedRooms(x, team(x) as Parameters<typeof countedRooms>[1], now)
  const quiet = withLevel(s, ref, "mentions")
  expect(count(quiet)).toBe(count(s) - 1)
  expect(count(withLevel(quiet, ref, null))).toBe(count(s))
  expect(count(withMute(s, ref, now + 60_000))).toBe(count(s) - 1)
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

test("who asks to chat counts on the Chats tab until I answer, also once I have read it", async () => {
  const db = new FakeDb()
  const before = chatsBadge(await load(db), now)
  const asked = db.receiveRequest("p_mahdi", "Hi!")
  expect(chatsBadge(await load(db), now)).toBe(before + 1)
  db.markRead(asked.id, 2_147_483_647)
  const read = await load(db)
  expect(chatsBadge(read, now)).toBe(before + 1)
  expect(chatsBadge(withoutChat(read, asked.id), now)).toBe(before)
  expect(withoutRequests(read).home.length).toBe(read.home.length - 1)
})

test("a mute that has run out isn't one to go back to", () => {
  expect([stillMuted(null, 10), stillMuted(5, 10), stillMuted(20, 10)]).toEqual([null, null, 20])
})
