import { expect, test } from "one/test"
import { foldedAtFirst, MANY_ROOMS, roomItems } from "../src/features/shell/roomItems.ts"

const room = (id: string, sectionId: string | null, position: number, unread = false) => ({
  room: { id, name: id, sectionId, position, kind: "chat" },
  unread,
  mentioned: false,
})
const group = (rooms: ReadonlyArray<ReturnType<typeof room>>) =>
  ({
    rooms,
    sections: [
      { id: "s1", name: "One", position: 0 },
      { id: "s2", name: "Two", position: 1 },
    ],
    channelLinks: [{ channelId: "c1", sectionId: "s2", channel: { name: "news" } }],
  }) as never
const none = { folded: new Set<string>(), find: "", channels: true }
const keys = (g: never, o: Partial<typeof none> = {}) => roomItems(g, { ...none, ...o }).map((x) => x.key)

const small = group([room("a", null, 0), room("b", "s1", 0, true), room("c", "s2", 0)])

test("Rooms without a Section come first, a Channel after the Rooms of its Section", () => {
  expect(keys(small)).toEqual(["a", "s-s1", "b", "s-s2", "c", "ch-c1"])
  expect(keys(small, { channels: false })).toEqual(["a", "s-s1", "b", "s-s2", "c"])
})

test("a folded Section hides its Rooms, and says when one of them is unread", () => {
  const items = roomItems(small, { ...none, folded: new Set(["s1", "s2"]) })
  expect(items.map((x) => x.key)).toEqual(["a", "s-s1", "s-s2"])
  expect(items.flatMap((x) => (x.kind === "head" ? [x.unread] : []))).toEqual([true, false])
})

test("a search opens what is folded and leaves out Sections without a match", () => {
  expect(keys(small, { find: "B", folded: new Set(["s1"]) })).toEqual(["s-s1", "b"])
  expect(keys(small, { find: "zz" })).toEqual([])
})

test("with many Rooms the unread ones stand together, and only the first Section is open", () => {
  const big = group(Array.from({ length: MANY_ROOMS }, (_, i) => room(`r${i}`, i % 2 ? "s1" : "s2", i, i === 3)))
  expect(keys(big).slice(0, 3)).toEqual(["unread", "unread:r3", "s-s1"])
  expect([...foldedAtFirst(big)]).toEqual(["s2"])
  expect([...foldedAtFirst(small)]).toEqual([])
})
