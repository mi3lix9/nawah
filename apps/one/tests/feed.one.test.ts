import type { ChannelTopic, Message, PersonWithStatus, StoryRing } from "@nawah/contracts"
import { expect, test } from "one/test"
import { added, badTopics, moved } from "../src/features/channels/topicList.ts"
import { contactRows, contactsNamed } from "../src/features/contacts/rows.ts"
import { sharedRows } from "../src/features/media/shared.ts"
import { passes } from "../src/features/stories/passes.ts"
import { step, tapped, thrown, toOwner } from "../src/features/stories/play.ts"

// ---- Stories ----------------------------------------------------------------------------------------------

const ring = (...viewed: ReadonlyArray<boolean>) =>
  ({ stories: viewed.map((v, i) => ({ id: String(i), viewed: v })) }) as unknown as StoryRing
const queue = [ring(true, true), ring(true, false, false), ring(true)]

test("the next person's Story comes though the first frame hadn't moved yet, and not when a finger caught it", async () => {
  // A slow phone: the spring's own first frame comes after ours, so nothing has moved and its speed is still 0.
  const frame = (look: () => void) => setTimeout(look, 1)
  let looks = 0
  const slow = { get: () => (++looks < 4 ? 0 : -400), velocity: () => 0 }
  expect(await passes(slow, -360, new Promise(() => {}), frame)).toBe(true)
  expect(await passes({ get: () => -120 }, -360, Promise.resolve(false), frame)).toBe(false)
  // At rest at its end before a frame was drawn.
  expect(await passes({ get: () => 0 }, -360, Promise.resolve(true), frame)).toBe(true)
})

test("a Story leads to the next one, then to the next person from the first I haven't seen", () => {
  expect(step(queue, { owner: 0, story: 0 }, 1)).toEqual({ owner: 0, story: 1 })
  expect(step(queue, { owner: 0, story: 1 }, 1)).toEqual({ owner: 1, story: 1 })
  expect(step(queue, { owner: 2, story: 0 }, 1)).toBe(null)
})

test("back from a person's first Story is the last of the one before; before the first there is nothing", () => {
  expect(step(queue, { owner: 1, story: 0 }, -1)).toEqual({ owner: 0, story: 1 })
  expect(step(queue, { owner: 0, story: 0 }, -1)).toBe(null)
  expect(toOwner(queue, { owner: 0, story: 0 }, -1)).toBe(null)
})

test("the start third goes back, in both directions of reading", () => {
  expect(tapped(0.2, false)).toBe(-1)
  expect(tapped(0.5, false)).toBe(1)
  expect(tapped(0.9, true)).toBe(-1)
  expect(tapped(0.2, true)).toBe(1)
})

test("a drag counts when it went far, or fast the same way; not when it came back", () => {
  expect(thrown(130, 0, 120)).toBe(true)
  expect(thrown(40, 900, 120)).toBe(true)
  expect(thrown(40, -900, 120)).toBe(false)
  expect(thrown(20, 900, 120)).toBe(false)
})

// ---- Contacts ---------------------------------------------------------------------------------------------

const person = (id: string, displayName: string, own: string | null = null) =>
  ({ person: { id, displayName, handle: id, contact: { name: own } } }) as unknown as PersonWithStatus
const people = [person("ana", "Ana"), person("omar", "Omar Haddad", "Boss"), person("sara", "Sara")]

test("Contacts: those online first under their own heading, all of them under one without a connection", () => {
  const keys = (rows: ReturnType<typeof contactRows>) => rows.map((r) => r.key)
  expect(keys(contactRows(people, (p) => p.person.id === ("sara" as string)))).toEqual([
    "online",
    "sara",
    "others",
    "ana",
    "omar",
  ])
  expect(keys(contactRows(people, null))).toEqual(["all", "ana", "omar", "sara"])
  expect(contactRows([], null)).toEqual([])
})

test("a contact is found by my name for them, by their own and by their @handle", () => {
  const ids = (q: string) => contactsNamed(people, q).map((p) => p.person.id as string)
  expect(ids("boss")).toEqual(["omar"])
  expect(ids("hadd")).toEqual(["omar"])
  expect(ids("@sar")).toEqual(["sara"])
  expect(ids(" ").length).toBe(3)
})

// ---- Topics -----------------------------------------------------------------------------------------------

const topic = (id: string, name: string): ChannelTopic => ({ id, name, emoji: null })
const topics = [topic("a", "Releases"), topic("b", "Tips")]

test("Topics: moving stays in the list, a new one gets a name of its own, a double or empty name is refused", () => {
  expect(moved(topics, 0, 1).map((x) => x.id)).toEqual(["b", "a"])
  expect(moved(topics, 0, -1)).toEqual(topics)
  expect(added(added(topics, "New", "c"), "New", "d").map((x) => x.name)).toEqual(["Releases", "Tips", "New", "New 2"])
  expect([...badTopics([...topics, topic("c", " tips "), topic("d", " ")])]).toEqual(["c", "d"])
})

// ---- what a chat holds ------------------------------------------------------------------------------------

const NOW = new Date(2026, 11, 27, 12).getTime()
const DAY = 86_400_000
const message = (id: string, ago: number, o: Partial<Message>) =>
  ({ id, createdAt: NOW - ago * DAY, body: "", content: null, ...o }) as unknown as Message
const album = (...ids: ReadonlyArray<string>) =>
  ({ content: { _tag: "media", items: ids.map((id) => ({ id })) } }) as unknown as Partial<Message>

test("photos stand in lines across messages, under this week and then their month", () => {
  const rows = sharedRows(
    "photos",
    [message("m1", 1, album("a", "b")), message("m2", 2, album("c", "d")), message("m3", 40, album("e"))],
    3,
    NOW,
  )
  expect(rows.map((r) => (r._tag === "photos" ? r.photos.map((p) => p.media.id as string).join("") : r._tag))).toEqual([
    "heading",
    "abc",
    "d",
    "heading",
    "e",
  ])
  expect(rows[0]).toEqual({ _tag: "heading", key: "h:null", at: null })
})

test("every link of a message has a row", () => {
  const rows = sharedRows("links", [message("m1", 1, { body: "https://a.example and https://b.example" })], 3, NOW)
  expect(rows.flatMap((r) => (r._tag === "link" ? [r.url] : []))).toEqual(["https://a.example", "https://b.example"])
})
