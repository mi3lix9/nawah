// While a Bot's reply grows, the screens keep the store they have, and only that message follows its words.
import type { Message } from "@nawah/contracts"
import { expect, test } from "one/test"
import { calmState, liveMessage, onlyGrew } from "../src/session/calm.ts"
import type { Session, SessionState } from "../src/session/session.ts"

const say = (id: string, body: string, streaming = false) =>
  ({ id, body, streaming, conversationId: "c", threadRootId: null }) as unknown as Message
const old = say("m1", "Hi")
const state = (last: Message, more: object = {}) =>
  ({
    connection: "online",
    store: { messages: { c: [old, last] }, threads: {}, home: [{ id: "c", lastMessage: last }], typing: {}, ...more },
  }) as unknown as SessionState

test("only a message still being written may change", () => {
  const a = state(say("m2", "One", true))
  expect(onlyGrew(a, state(say("m2", "One two", true)))).toBe(true)
  // Finished, another message, one more message, or anything else.
  expect(onlyGrew(a, state(say("m2", "One two")))).toBe(false)
  expect(onlyGrew(a, state(say("m3", "One", true)))).toBe(false)
  expect(onlyGrew(a, state(say("m2", "One", true), { typing: { c: 1 } }))).toBe(false)
  expect(onlyGrew([1], [1, 2])).toBe(false)
  expect(onlyGrew({ a: undefined }, { b: undefined })).toBe(false)
  // The same Group, loaded again.
  const group = () => ({ groups: { g: { group: { id: "g" }, rooms: [] } } })
  expect(onlyGrew(state(say("m2", "One", true), group()), state(say("m2", "One", true), group()))).toBe(false)
  expect(onlyGrew({ may: new Set(["React"]) }, { may: new Set() })).toBe(false)
})

test("screens keep their state as a reply grows, and get the whole reply when it ends", () => {
  let now = state(say("m2", "One", true))
  const session = { getState: () => now } as unknown as Session
  const first = calmState(session)
  const shown = first.store.messages["c"]![1]!
  now = state(say("m2", "One two", true))
  expect(calmState(session)).toBe(first)
  expect(liveMessage(session, shown).body).toBe("One two")
  expect(liveMessage(session, old)).toBe(old)
  now = state(say("m2", "One two three", true))
  expect(calmState(session)).toBe(first)
  now = state(say("m2", "One two three four"))
  expect(calmState(session)).toBe(now)
  expect(calmState(session).store.messages["c"]![1]!.body).toBe("One two three four")
})
