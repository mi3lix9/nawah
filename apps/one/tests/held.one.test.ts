import { emptyStore, setContact, type Store } from "@nawah/client"
import type { Person, PersonWithStatus, StorySettings } from "@nawah/contracts"
import { expect, test } from "one/test"
import { setCloseFriend } from "../src/features/stories/closeFriends.ts"
import {
  closeComposer,
  discard,
  type NewStory,
  postStory,
  retryStory,
  unsentNow,
} from "../src/features/stories/unsent.ts"
import { addContact, takeOut } from "../src/features/privacy/actions.ts"
import { settled } from "../src/session/inOrder.ts"
import { toasts } from "../src/ui/toasts.ts"

/** A session over `store` whose calls answer when the test says. */
const fake = (store: Store) => {
  const calls: Array<{ tag: string; payload: any; ok: (x: unknown) => void; no: () => void }> = []
  const listeners = new Set<() => void>()
  const session = {
    getState: () => ({ store, connection: "online" }),
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    update: (f: (s: Store) => Store) => {
      store = f(store)
      listeners.forEach((l) => l())
    },
    call: (tag: string, payload: unknown) =>
      new Promise((ok, no) => calls.push({ tag, payload, ok, no: () => no(new Error("no")) })),
    upload: () => Promise.reject(new Error("none")),
  }
  return { session: session as never, calls, store: () => store, update: session.update }
}
const tick = () => new Promise((done) => setTimeout(done, 0))
const person = (id: string) =>
  ({ person: { id, displayName: id, handle: id, contact: { name: null } } }) as unknown as PersonWithStatus

test("someone taken out stays out when the list loads again, and signing out waits for the server's answer", async () => {
  const f = fake(setContact(emptyStore, person("omar")))
  takeOut(f.session, person("omar").person as Person)
  expect(f.store().contacts.length).toBe(0)
  f.update((s) => setContact(s, person("omar")))
  expect(f.store().contacts.length).toBe(0)
  let ended = false
  const flushed = toasts.flush().then(() => (ended = true))
  await tick()
  expect(f.calls.map((c) => c.tag)).toEqual(["contacts.remove"])
  expect(ended).toBe(false)
  f.calls[0]!.ok(undefined)
  await flushed
  // Nothing watches them any more: another device may add them.
  f.update((s) => setContact(s, person("omar")))
  expect(f.store().contacts.length).toBe(1)
})

test("adding them back calls the removal off, or waits for one that is on its way", async () => {
  const f = fake(setContact(emptyStore, person("omar")))
  takeOut(f.session, person("omar").person as Person)
  void addContact(f.session, "omar")
  await tick()
  expect(f.calls.map((c) => c.tag)).toEqual(["contacts.add"])
  expect(toasts.shown().length).toBe(0)
  takeOut(f.session, person("omar").person as Person)
  const flushed = toasts.flush()
  void addContact(f.session, "omar")
  await tick()
  expect(f.calls.map((c) => c.tag)).toEqual(["contacts.add", "contacts.remove"])
  f.calls[1]!.ok(undefined)
  await flushed
  await tick()
  expect(f.calls.at(-1)!.tag).toBe("contacts.add")
})

test("one that fails puts them back and says so", async () => {
  const f = fake(setContact(emptyStore, person("omar")))
  takeOut(f.session, person("omar").person as Person)
  const flushed = toasts.flush()
  await tick()
  f.calls[0]!.no()
  await flushed
  expect(f.store().contacts.length).toBe(1)
  expect(toasts.shown().map((x) => x.text)).toEqual(["no"])
})

const settings = (...closeFriends: ReadonlyArray<string>) =>
  ({ enabled: true, closeFriends, hidden: [] }) as unknown as StorySettings
const withStories = (...ids: ReadonlyArray<string>): Store =>
  ({ ...emptyStore, stories: { rings: [], hidden: [], mine: null, settings: settings(...ids) } }) as never
const friends = (s: Store) => s.stories!.settings.closeFriends as ReadonlyArray<string>

test("Close friends: quick ticks all count, go one after another, and an early answer brings nobody back", async () => {
  const f = fake(withStories("a", "b", "c"))
  void setCloseFriend(f.session, "a", false)
  void setCloseFriend(f.session, "b", false)
  expect(friends(f.store())).toEqual(["c"])
  await tick()
  expect(f.calls.length).toBe(1)
  f.calls[0]!.ok(settings("b", "c"))
  await tick()
  expect(friends(f.store())).toEqual(["c"])
  expect(f.calls[1]!.payload.personIds).toEqual(["c"])
  f.calls[1]!.ok(settings("c"))
  await settled("closeFriends")
  expect(friends(f.store())).toEqual(["c"])
})

const story = (text: string, o: Partial<NewStory> = {}): NewStory => ({
  draft: { _tag: "text", text, background: 0 },
  caption: "",
  groupId: null,
  audience: { _tag: "contacts", except: [] },
  hours: 24,
  keep: false,
  saving: true,
  ...o,
})

test("a Story for Close friends waits until the list is saved", async () => {
  const f = fake(withStories("a", "b"))
  void setCloseFriend(f.session, "a", false)
  void postStory(f.session, story("hi", { audience: { _tag: "closeFriends" } })).catch(() => {})
  await tick()
  expect(f.calls.map((c) => c.tag)).toEqual(["stories.setCloseFriends"])
  f.calls[0]!.ok(settings("b"))
  await tick()
  expect(f.calls.map((c) => c.tag)).toEqual(["stories.setCloseFriends", "stories.post"])
})

test("Stories that failed wait side by side; Try again sends one once and takes only that one away", async () => {
  const f = fake(emptyStore)
  for (const s of [story("one"), story("two", { groupId: "g_1", audience: null })]) {
    const posting = postStory(f.session, s).catch(() => {})
    await tick()
    f.calls.at(-1)!.no()
    await posting
  }
  expect(unsentNow().map((x) => x.groupId)).toEqual([null, "g_1"])
  const [one] = unsentNow()
  const first = retryStory(f.session, one!.id)
  const again = retryStory(f.session, one!.id)
  await tick()
  expect(f.calls.length).toBe(3)
  expect(await again).toBe(false)
  f.calls[2]!.no()
  await first.catch(() => {})
  expect(unsentNow().map((x) => x.sending)).toEqual([false, false])
  unsentNow().forEach((x) => discard(x.id))
})
