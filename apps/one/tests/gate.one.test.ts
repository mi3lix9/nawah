// A row is drawn again only for what it can show: one reaction draws one message, not the whole screen.
import type { Message } from "@nawah/contracts"
import { emptyStore, type Store } from "@nawah/client"
import { expect, test } from "one/test"
import { makeGate, makeLatch, OPEN } from "../src/session/gate.tsx"
import { sameForChat, sameForMessage } from "../src/session/rowParts.ts"
import type { Session, SessionState } from "../src/session/session.ts"

const say = (id: string, more: object = {}) =>
  ({
    ...{ id, seq: Number(id.slice(1)), conversationId: "c", authorId: "p_a", body: id, kind: "text" },
    ...{
      threadRootId: null,
      deletedAt: null,
      replyTo: null,
      alsoSentToRoom: false,
      reactions: [],
      createdAt: 1,
      pinnedAt: null,
    },
    ...more,
  }) as unknown as Message
const members = { people: [], bots: [], guests: [], former: [] }
const view = (receipts: ReadonlyArray<object> = [], lastReadSeq = 0) => ({
  conversation,
  members,
  lastReadSeq,
  receipts,
})
const conversation = { id: "c", kind: "chat", groupId: null }
const me = {
  person: { id: "p_me", displayName: "Me", handle: "me", avatarColor: "", photoUpdatedAt: null, contact: null },
}
const store = (more: object = {}) =>
  ({
    ...emptyStore,
    me,
    messages: { c: [say("m1"), say("m2")] },
    conversations: { c: view() },
    ...more,
  }) as unknown as Store
const base = store()
const but = (more: object) => ({ ...base, ...more }) as unknown as Store

test("a message's row keeps still while others change", () => {
  const m = say("m1")
  const reacted = but({ messages: { c: [m, say("m2", { reactions: [1] })] }, home: [], typing: { c: { p_a: 1 } } })
  expect(sameForMessage(base, reacted, m)).toBe(true)
  // I read on, and somebody else read theirs.
  expect(sameForMessage(base, but({ conversations: { c: view([], 5) } }), m)).toBe(true)
  // Its Group loaded again, saying the same; and what only other screens show.
  const group = (name: string) => ({
    g: {
      group: { id: "g", name },
      rooms: [{ room: { id: "r" }, unread: false, myPermissions: ["React"] }],
      channelLinks: [],
    },
  })
  expect(sameForMessage(but({ groups: group("Team") }), but({ groups: group("Team"), statusRules: {} }), m)).toBe(true)
  expect(sameForMessage(but({ groups: group("Team") }), but({ groups: group("Club") }), m)).toBe(false)
  expect(sameForMessage(base, but({ pins: { c: { pins: [{ message: { id: "m2" } }] } } }), m)).toBe(true)
  expect(sameForMessage(base, but({ pins: { c: { pins: [{ message: { id: "m1" } }] } } }), m)).toBe(false)
  // A part of the store the row may read.
  expect(sameForMessage(base, but({ savedPosts: ["m1"] }), m)).toBe(false)
  // Who asks to use a Bot: only the notice about it shows that, and it may be there before the request is.
  const asked = but({ botRequests: [{ id: "q1", state: "open" }] })
  expect(sameForMessage(base, asked, m)).toBe(true)
  expect(sameForMessage(base, asked, say("m1", { kind: "bot-request", ref: "q1" }))).toBe(false)
  // Somebody has another name, or is in my Contacts now.
  const people = (name: string, contact: object | null) => ({
    p_a: { person: { ...me.person, id: "p_a", displayName: name, contact } },
  })
  const named = but({ people: people("Zahraa", null) })
  expect(sameForMessage(named, but({ people: named.people }), m)).toBe(true)
  expect(
    sameForMessage(
      named,
      { ...named, home: [], conversations: { c: { ...view(), members: { ...members } } } } as never,
      m,
    ),
  ).toBe(false)
})

test("a message's row follows what it quotes, and who has read it", () => {
  const quote = say("m9", { replyTo: { id: "m2" } })
  const edited = but({ messages: { c: [base.messages["c"]![0]!, say("m2", { body: "other" })] } })
  expect(sameForMessage(base, edited, quote)).toBe(false)
  expect(sameForMessage(base, but({ messages: { c: [...base.messages["c"]!, say("m3")] } }), quote)).toBe(true)
  const mine = say("m2", { authorId: "p_me" })
  const at = (readSeq: number) => but({ conversations: { c: view([{ memberId: "p_a", deliveredSeq: 9, readSeq }]) } })
  expect(sameForMessage(at(1), at(2), mine)).toBe(false)
  expect(sameForMessage(at(2), at(3), mine)).toBe(true)
  expect(sameForMessage(at(1), at(2), say("m1"))).toBe(true)
})

test("a chat in the list keeps still while messages come elsewhere, and says who writes in it", () => {
  const row = { type: "conversation", conversation: { id: "c" }, members } as never
  expect(sameForChat(base, but({ messages: { c: [], d: [] }, conversations: { ...base.conversations } }), row)).toBe(
    true,
  )
  expect(sameForChat(base, but({ typing: { d: { p_a: 1 } } }), row)).toBe(true)
  expect(sameForChat(base, but({ typing: { c: { p_a: 1 } } }), row)).toBe(false)
  expect(sameForChat(base, but({ stories: {} }), row)).toBe(false)
  // A Group was opened: its Rooms, roles and pins came, and a Bot's settings there.
  const opened = { groups: { g: { rooms: [], channelLinks: [] } }, roles: { g: [] }, pins: { c: {} }, statusRules: {} }
  expect(sameForChat(base, but({ ...opened, summaries: { ...base.summaries, groupSettings: { b: [] } } }), row)).toBe(
    true,
  )
  expect(sameForChat(base, but({ summaries: { ...base.summaries, nowLines: { c: { text: "New" } } } }), row)).toBe(
    false,
  )
  const group = { type: "group", group: { id: "g" }, singleRoomConversationId: "c" } as never
  expect(sameForChat(base, but({ messages: { ...base.messages, d: [] } }), group)).toBe(true)
  expect(sameForChat(base, but({ messages: { c: [] } }), group)).toBe(false)
})

/** A session whose store the test sets. */
const live = () => {
  let state = { store: base, connection: "online", chats: "ready" } as SessionState
  const listeners = new Set<() => void>()
  const session = {
    getState: () => state,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  } as unknown as Session
  const set = (more: Partial<SessionState>) => {
    state = { ...state, ...more }
    listeners.forEach((l) => l())
  }
  return { session, set }
}

const typing = (where: string) => but({ typing: { [where]: { p_a: 1 } } })

test("a gate gives what it gave until its row changes, and the newest to another message", () => {
  const { session, set } = live()
  const { gate, about } = makeGate(sameForMessage)
  about(say("m1"))
  const first = gate.read(session)
  set({ store: typing("d") })
  expect(gate.read(session)).toBe(first)
  set({ connection: "offline" })
  expect(gate.read(session) === first).toBe(false)
  const now = gate.read(session)
  set({ store: typing("e") })
  expect(gate.read(session)).toBe(now)
  about(say("m1", { body: "changed" }))
  expect(gate.read(session)).toBe(session.getState())
})

test("a covered pane is drawn once things are quiet, and as soon as it opens", async () => {
  const { session, set } = live()
  const { gate, close } = makeLatch(OPEN, 30)
  let told = 0
  gate.subscribe(session, () => told++)
  const first = gate.read(session)
  close(true)
  set({ store: typing("d") })
  set({ store: typing("e") })
  expect(gate.read(session)).toBe(first)
  expect(told).toBe(0)
  await new Promise<void>((r) => void setTimeout(() => r(), 60))
  expect(told).toBe(1)
  expect(gate.read(session)).toBe(session.getState())
  set({ store: base })
  expect(gate.read(session) === session.getState()).toBe(false)
  close(false)
  expect(gate.read(session)).toBe(session.getState())
})
