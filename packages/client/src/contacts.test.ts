import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import {
  OPEN_MY_SERVER,
  DEFAULT_PRIVACY,
  type LiveEvent,
  type Message,
  type Person,
  type PersonId,
} from "@nawah/contracts"
import { mentionCandidates } from "./compose.ts"
import {
  addBlocked,
  blockedLine,
  covered,
  isCovered,
  shownInbox,
  shownReactions,
  shownText,
  typingIn,
  contactIds,
  contactsFirst,
  dropContact,
  isBlockedByMe,
  isContact,
  isFromBlocked,
  loadBlocked,
  loadContacts,
  removeBlocked,
  setContact,
  setPrivacy,
  shownName,
} from "./contacts.ts"
import { FakeDb, FakeError } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import { directory, homeRowPreview, unreadInbox, type Who } from "./select.ts"
import { forwardTargets } from "./selection.ts"
import { applyBootstrap, bootstrap, emptyStore, type Store } from "./store.ts"

const T0 = 1_760_000_000_000
const DAY = 86_400_000

const refuses = (f: () => unknown, tag: FakeError["tag"], message?: RegExp) => {
  try {
    f()
  } catch (e) {
    assert.instanceOf(e, FakeError)
    assert.strictEqual((e as FakeError).tag, tag)
    if (message) assert.match((e as FakeError).message, message)
    return
  }
  assert.fail(`expected ${tag}`)
}

/** A new person in the simulated world: no Chat with me, nothing hidden. */
const newcomer = (db: FakeDb, key: string): Person => {
  const person: Person = {
    id: `p_${key}` as PersonId,
    handle: key,
    displayName: key[0]!.toUpperCase() + key.slice(1),
    avatarColor: "#1a8478",
    photoUpdatedAt: null,
    createdAt: T0 - DAY,
    contact: null,
    deleted: false,
  }
  db.people.set(person.id, person)
  db.status.set(person.id, {
    personId: person.id,
    presence: "online",
    dnd: false,
    dndUntil: null,
    custom: null,
    lastSeen: null,
  })
  return person
}

const storeOf = (db: FakeDb): Store => ({
  ...emptyStore,
  me: { person: db.people.get("p_ali")!, status: db.status.get("p_ali")! },
  home: db.homeRows(),
})

describe("FakeDb contacts", () => {
  it("adds, lists by the name I see them under, renames and removes, one-way", () => {
    const d = new FakeDb(() => T0)
    assert.deepStrictEqual(d.addContact("p_hassan", "Zed").person.contact, { name: "Zed" })
    d.addContact("p_omar", undefined)
    d.addContact("p_zahraa", "Amy")
    // Amy, Omar Haddad (no name of mine), Zed.
    assert.deepStrictEqual(
      d.contactsList(undefined, 0, 10).map((p) => p.person.id),
      ["p_zahraa", "p_omar", "p_hassan"],
    )
    assert.deepStrictEqual(
      d.contactsList("ze", 0, 10).map((p) => p.person.id),
      ["p_hassan"],
    )
    assert.deepStrictEqual(
      d.contactsList(undefined, 1, 1).map((p) => p.person.id),
      ["p_omar"],
    )
    assert.deepStrictEqual(d.addContact("p_hassan", undefined).person.contact, { name: "Zed" })
    assert.deepStrictEqual(d.addContact("p_hassan", null).person.contact, { name: null })
    assert.deepStrictEqual(d.renameContact("p_hassan", "Hass").person.contact, { name: "Hass" })
    d.removeContact("p_hassan")
    d.removeContact("p_hassan")
    assert.isNull(
      d.conversationInfo(d.openChat("p_hussein").id).members.people.find((p) => p.person.id === "p_hussein")!.person
        .contact,
    )
    refuses(() => d.renameContact("p_hassan", "x"), "NotFound")
    refuses(() => d.addContact("p_ali", undefined), "Invalid")
    refuses(() => d.addContact("p_nobody", undefined), "NotFound")
  })

  it("shows my name for a contact in the people of a conversation, and finds them by it", () => {
    const d = new FakeDb(() => T0)
    d.addContact("p_hussein", "Boss")
    const chat = d.openChat("p_hussein")
    const hussein = d.conversationInfo(chat.id).members.people.find((p) => p.person.id === "p_hussein")!
    assert.strictEqual(shownName(hussein.person), "Boss")
    assert.strictEqual(directory({ ...storeOf(d), home: d.homeRows() }).get("p_hussein")?.name, "Boss")
    assert.deepStrictEqual(
      d.search("boss", 5).map((p) => p.person.id),
      ["p_hussein"],
    )
  })

  it("people.search puts contacts first, drops who hid from search, finds an exact handle by their contact", () => {
    const d = new FakeDb(() => T0)
    const [a, b, c, e] = ["zqa", "zqb", "zqc", "zqe"].map((k) => newcomer(d, k)) as [Person, Person, Person, Person]
    assert.deepStrictEqual(
      d.search("zq", 10).map((p) => p.person.id),
      [a.id, b.id, c.id, e.id],
    )
    d.addContact(e.id, undefined)
    assert.strictEqual(d.search("zq", 10)[0]!.person.id, e.id)
    d.theirPrivacy.set(a.id, { search: { base: "nobody", allow: [], deny: [] } })
    d.theirPrivacy.set(b.id, { search: { base: "contacts", allow: [], deny: [] } })
    assert.deepStrictEqual(new Set(d.search("zq", 10).map((p) => p.person.id)), new Set([c.id, e.id]))
    // Only an exact handle, and only from someone they have in their Contacts.
    assert.deepStrictEqual(d.search("zqa", 10), [])
    d.theyHaveMe.add(a.id)
    assert.deepStrictEqual(
      d.search("zqa", 10).map((p) => p.person.id),
      [a.id],
    )
    assert.deepStrictEqual(
      d
        .search("zq", 10)
        .map((p) => p.person.id)
        .includes(a.id),
      false,
    )
  })
})

describe("FakeDb privacy", () => {
  it("presence and last seen: exact for who is let in, rounded for the rest, both ways", () => {
    const d = new FakeDb(() => T0)
    const x = newcomer(d, "zqx")
    d.status.set(x.id, { ...d.status.get(x.id)!, presence: "offline" })
    d.lastSeenAt.set(x.id, T0 - 5 * DAY)
    assert.deepStrictEqual(d.search("zqx", 1)[0]!.status.lastSeen, { at: T0 - 5 * DAY })
    d.theirPrivacy.set(x.id, { lastSeen: { base: "contacts", allow: [], deny: [] } })
    assert.deepStrictEqual(d.search("zqx", 1)[0]!.status.lastSeen, { approx: "week" })
    d.status.set(x.id, { ...d.status.get(x.id)!, presence: "online" })
    assert.include(d.search("zqx", 1)[0]!.status, { presence: "offline", dnd: false })
    d.addContact(x.id, undefined)
    d.theyHaveMe.add(x.id)
    assert.strictEqual(d.search("zqx", 1)[0]!.status.presence, "online")
    // I hide mine from everybody: everyone is rounded for me.
    d.setPrivacy("lastSeen", { base: "nobody", allow: [], deny: [] })
    assert.strictEqual(d.search("zqx", 1)[0]!.status.presence, "offline")
    d.setPrivacy("lastSeen", { base: "everybody", allow: [], deny: [] })
    assert.strictEqual(d.search("zqx", 1)[0]!.status.presence, "online")
  })

  it("photo: the initials, and Forbidden for the image, when their rule shuts me out", () => {
    const d = new FakeDb(() => T0)
    const x = newcomer(d, "zqx")
    d.people.set(x.id, { ...x, photoUpdatedAt: T0 })
    d.photos.set(x.id, { contentType: "image/png", data: "AAAA" })
    assert.strictEqual(d.search("zqx", 1)[0]!.person.photoUpdatedAt, T0)
    d.theirPrivacy.set(x.id, { photo: { base: "nobody", allow: [], deny: [] } })
    assert.isNull(d.search("zqx", 1)[0]!.person.photoUpdatedAt)
    refuses(() => d.accountPhoto(x.id), "Forbidden")
    d.theirPrivacy.set(x.id, { photo: { base: "nobody", allow: ["p_ali" as PersonId], deny: [] } })
    assert.strictEqual(d.accountPhoto(x.id).contentType, "image/png")
  })

  it("chats.open: refused for who the rule shuts out, a Chat that exists stays open", () => {
    const d = new FakeDb(() => T0)
    const x = newcomer(d, "zqx")
    d.theirPrivacy.set(x.id, { messages: { base: "nobody", allow: [], deny: [] } })
    refuses(() => d.openChat(x.id), "Forbidden", /Zqx doesn't accept new Chats/)
    d.theirPrivacy.set(x.id, { messages: { base: "everybody", allow: [], deny: [] } })
    const chat = d.openChat(x.id)
    d.theirPrivacy.set(x.id, { messages: { base: "nobody", allow: [], deny: [] } })
    assert.strictEqual(d.openChat(x.id).id, chat.id)
  })

  it("groups.create skips people whose rule shuts me out and says who", () => {
    const d = new FakeDb(() => T0)
    const [a, b] = [newcomer(d, "zqa"), newcomer(d, "zqb")] as [Person, Person]
    d.theirPrivacy.set(a.id, { groupAdds: { base: "nobody", allow: [], deny: [] } })
    const made = d.createGroup("Crew", "general", [a.id, b.id])
    assert.deepStrictEqual(made.skipped, [a.id])
    assert.deepStrictEqual(
      d
        .groupMembers(made.group.id)
        .people.map((p) => p.person.id)
        .sort(),
      ["p_ali", b.id].sort(),
    )
  })

  it("forwards: a copy of someone who hides from forwards names them, without a link", () => {
    const d = new FakeDb(() => T0)
    const x = newcomer(d, "zqx")
    const theirs = d.openChat(x.id)
    d.theirPrivacy.set(x.id, { forwards: { base: "nobody", allow: [], deny: [] } })
    // A message by them in our Chat.
    const m = d.insertMessage({
      conversationId: theirs.id,
      authorId: x.id as string,
      body: "hello",
      threadRootId: null,
    })
    const other = d.openChat("p_hussein")
    const [copy] = d.forward({
      messageIds: [m.id],
      toConversationId: other.id,
      hideSender: false,
      clientId: "forward-1",
    })
    assert.strictEqual(copy!.forwardedFrom, null)
    assert.strictEqual(copy!.forwardedFromName, "Zqx")
    d.theirPrivacy.delete(x.id)
    const [open] = d.forward({
      messageIds: [m.id],
      toConversationId: other.id,
      hideSender: false,
      clientId: "forward-2",
    })
    assert.strictEqual(open!.forwardedFrom as string, x.id as string)
    assert.isNull(open!.forwardedFromName)
  })

  it("read receipts work both ways", () => {
    const d = new FakeDb(() => T0)
    const x = newcomer(d, "zqx")
    d.theyHaveMe.add(x.id)
    const chat = d.openChat(x.id)
    const m = d.send({
      conversationId: chat.id,
      body: "hi",
      clientId: "c-1",
      threadRootId: null,
      alsoSentToRoom: false,
    })
    d.participants.get(chat.id)!.set(x.id, m.seq)
    assert.strictEqual(d.conversationInfo(chat.id).receipts[0]!.readSeq, m.seq)
    assert.strictEqual(d.messageReceipts(m.id)[0]!.state, "read")
    // Theirs off: delivered.
    d.theirPrivacy.set(x.id, { readReceipts: false })
    assert.strictEqual(d.conversationInfo(chat.id).receipts[0]!.readSeq, 0)
    assert.deepInclude(d.messageReceipts(m.id)[0]!, { state: "delivered", readAt: null })
    // Mine off: I see no one's.
    d.theirPrivacy.delete(x.id)
    d.setReadReceipts(false)
    assert.strictEqual(d.conversationInfo(chat.id).receipts[0]!.readSeq, 0)
    assert.strictEqual(d.messageReceipts(m.id)[0]!.state, "delivered")
    assert.strictEqual(d.myPrivacy.readReceipts, false)
  })

  it("privacy.set cleans the lists and refuses someone who doesn't exist", () => {
    const d = new FakeDb(() => T0)
    const id = (p: string) => p as PersonId
    const set = d.setPrivacy("search", {
      base: "nobody",
      allow: [id("p_omar"), id("p_omar"), id("p_ali"), id("p_hassan")],
      deny: [id("p_hassan")],
    })
    assert.deepStrictEqual(set.search as unknown, { base: "nobody", allow: ["p_omar"], deny: ["p_hassan"] })
    refuses(() => d.setPrivacy("search", { base: "nobody", allow: [id("p_nobody")], deny: [] }), "Invalid")
  })
})

describe("FakeDb blocking", () => {
  it("blocks.list is newest first, add is idempotent, never myself", () => {
    let t = T0
    const d = new FakeDb(() => t)
    d.addBlock("p_hassan")
    t += 1000
    d.addBlock("p_omar")
    d.addBlock("p_omar")
    t += 1000
    d.addBlock("p_zahraa")
    assert.deepStrictEqual(
      d.blocksList(0, 10).map((p) => p.person.id),
      ["p_zahraa", "p_omar", "p_hassan"],
    )
    assert.deepStrictEqual(
      d.blocksList(1, 1).map((p) => p.person.id),
      ["p_omar"],
    )
    d.removeBlock("p_omar")
    d.removeBlock("p_omar")
    assert.deepStrictEqual(
      d.blocksList(0, 10).map((p) => p.person.id),
      ["p_zahraa", "p_hassan"],
    )
    refuses(() => d.addBlock("p_ali"), "Invalid")
    refuses(() => d.addBlock("p_nobody"), "NotFound")
  })

  it("a block ends Chats and sends, adds to Groups, and hides a person who blocked me from search and presence", () => {
    const d = new FakeDb(() => T0)
    const x = newcomer(d, "zqx")
    d.theyHaveMe.add(x.id)
    const chat = d.openChat(x.id)
    d.send({ conversationId: chat.id, body: "hi", clientId: "c-1", threadRootId: null, alsoSentToRoom: false })
    // The simulated person blocked me.
    d.blockedMe.add(x.id)
    refuses(() => d.openChat(x.id), "Forbidden", /can't message/)
    refuses(
      () =>
        d.send({ conversationId: chat.id, body: "again", clientId: "c-2", threadRootId: null, alsoSentToRoom: false }),
      "Forbidden",
    )
    assert.deepStrictEqual(d.createGroup("Crew", "general", [x.id]).skipped, [x.id])
    assert.deepStrictEqual(d.search("zqx", 5), [])
    refuses(() => d.accountPhoto(x.id), "Forbidden")
    // I blocked them: the Chat ends the same way, and they stay visible to me.
    d.blockedMe.delete(x.id)
    d.addBlock(x.id)
    refuses(() => d.openChat(x.id), "Forbidden")
    refuses(
      () =>
        d.send({ conversationId: chat.id, body: "again", clientId: "c-3", threadRootId: null, alsoSentToRoom: false }),
      "Forbidden",
      /can't message/,
    )
    assert.strictEqual(d.search("zqx", 5)[0]!.person.id, x.id)
    d.removeBlock(x.id)
    assert.strictEqual(
      d.send({ conversationId: chat.id, body: "back", clientId: "c-4", threadRootId: null, alsoSentToRoom: false })
        .body,
      "back",
    )
  })
})

describe("contacts store", () => {
  const people = () => {
    const d = new FakeDb(() => T0)
    return { d, store: storeOf(d) }
  }

  it("keeps the list by name and sets and clears `contact` everywhere the person shows", () => {
    const { d, store } = people()
    const chat = d.openChat("p_hussein")
    const withChat: Store = {
      ...store,
      home: d.homeRows(),
      conversations: { [chat.id]: { ...d.conversationInfo(chat.id) } },
    }
    const added = setContact(withChat, d.addContact("p_hussein", "Boss"))
    assert.deepStrictEqual(
      added.contacts.map((p) => p.person.id),
      ["p_hussein"],
    )
    const inRow = added.home.flatMap((r) => (r.type === "conversation" ? r.members.people : []))
    assert.deepStrictEqual(inRow.find((p) => p.person.id === "p_hussein")!.person.contact, { name: "Boss" })
    assert.deepStrictEqual(
      added.conversations[chat.id]!.members.people.find((p) => p.person.id === "p_hussein")!.person.contact,
      { name: "Boss" },
    )
    assert.isTrue(isContact(added, "p_hussein"))
    assert.isTrue(contactIds(added).has("p_hussein"))
    const renamed = setContact(added, d.renameContact("p_hussein", "Chief"))
    assert.strictEqual(renamed.contacts.length, 1)
    assert.strictEqual(shownName(renamed.contacts[0]!.person), "Chief")
    const dropped = dropContact(renamed, "p_hussein")
    assert.deepStrictEqual(dropped.contacts, [])
    assert.isFalse(isContact(dropped, "p_hussein"))
    assert.isNull(
      dropped.conversations[chat.id]!.members.people.find((p) => p.person.id === "p_hussein")!.person.contact,
    )
  })

  it("loads pages: the first replaces, the next joins, a person appears once", () => {
    const { d, store } = people()
    for (const p of ["p_omar", "p_hassan", "p_zahraa"]) d.addContact(p, undefined)
    const first = loadContacts(store, d.contactsList(undefined, 0, 2), true)
    assert.strictEqual(first.contacts.length, 2)
    const all = loadContacts(first, d.contactsList(undefined, 1, 5), false)
    assert.strictEqual(all.contacts.length, 3)
    assert.strictEqual(loadContacts(all, [], true).contacts.length, 0)
  })

  it("a PersonChanged keeps my own name for them, and the lists follow the new display name", () => {
    const { d, store } = people()
    const base = setContact(store, d.addContact("p_hassan", "Hass"))
    const person = { ...d.people.get("p_hassan")!, displayName: "Hassan K." }
    const event: LiveEvent = { _tag: "PersonChanged", person }
    const next = applyLive(base, event, { openConversationId: null })
    assert.strictEqual(next.contacts[0]!.person.displayName, "Hassan K.")
    assert.deepStrictEqual(next.contacts[0]!.person.contact, { name: "Hass" })
  })

  it("a PresenceChanged carries last seen into the presence row", () => {
    const { store } = people()
    const next = applyLive(
      store,
      {
        _tag: "PresenceChanged",
        memberId: "p_omar" as never,
        presence: "offline",
        dnd: false,
        dndUntil: null,
        custom: null,
        lastSeen: { approx: "recently" },
      },
      { openConversationId: null },
    )
    assert.deepStrictEqual(next.presence["p_omar"]!.lastSeen, { approx: "recently" })
  })

  it("contacts first in the @mention picker and the Forward picker", () => {
    const { d, store } = people()
    const who = (id: string, handle: string, name: string): Who => ({
      id,
      name,
      handle,
      color: "#000",
      bot: false,
      photoUpdatedAt: null,
    })
    const members = [who("p_a", "alpha", "Alpha"), who("p_b", "alpine", "Alpine"), who("p_c", "alto", "Alto")]
    assert.deepStrictEqual(
      mentionCandidates(members, "al", "p_x", [], new Set(["p_c"])).map((w) => w.id),
      ["p_c", "p_a", "p_b"],
    )
    assert.deepStrictEqual(
      mentionCandidates(members, "al", "p_x").map((w) => w.id),
      ["p_a", "p_b", "p_c"],
    )
    // Forward: my Chat with a contact moves up, the rest keep Home order.
    const chats = d.homeRows().flatMap((r) => (r.type === "conversation" && r.members.people.length > 0 ? [r] : []))
    assert.isAbove(chats.length, 1)
    const last = chats.at(-1)!.members.people[0]!.person.id
    const marked = setContact(store, d.addContact(last, undefined))
    const targets = forwardTargets({ ...marked, home: d.homeRows() }, "")
    assert.strictEqual(targets[0]!.memberId, last)
    assert.deepStrictEqual(
      contactsFirst(marked, ["x", last, "y"], (i) => (i === "x" || i === "y" ? null : i)),
      [last, "x", "y"],
    )
  })

  it("folds a message from someone I blocked, and unfolds it when I unblock", () => {
    const { d, store } = people()
    const message = { authorId: "p_omar" } as Message
    assert.isFalse(isFromBlocked(store, message))
    const blocked = addBlocked(store, d.personWithStatus("p_omar"))
    assert.isTrue(isBlockedByMe(blocked, "p_omar"))
    assert.isTrue(isFromBlocked(blocked, message))
    assert.isFalse(isBlockedByMe(blocked, "b_bot"))
    assert.isFalse(isFromBlocked(removeBlocked(blocked, "p_omar"), message))
    assert.strictEqual(loadBlocked(blocked, [], true).blocked.length, 0)
    assert.strictEqual(loadBlocked(blocked, d.blocksList(0, 5), false).blocked.length, 1)
  })

  it("someone I blocked: no words, reaction, typing, Inbox item or @ of theirs reaches a screen", () => {
    const { d, store: plain } = people()
    const store = addBlocked(plain, d.personWithStatus("p_omar"))
    const said = (authorId: string, over: Partial<Message> = {}) =>
      ({
        ...d.insertMessage({ conversationId: d.openChat("p_hussein").id, authorId, body: "hello" }),
        ...over,
      }) as Message
    const theirs = said("p_omar")
    assert.strictEqual(shownText(store, theirs), blockedLine())
    assert.strictEqual(shownText(plain, theirs), "hello")

    const reactions = [
      { emoji: "👍", memberIds: ["p_omar", "p_hussein"], sticker: null },
      { emoji: "👎", memberIds: ["p_omar"], sticker: null },
    ] as unknown as Message["reactions"]
    const m = said("p_hussein", { reactions })
    assert.deepStrictEqual(shownReactions(store, m), [{ ...reactions[0]!, memberIds: ["p_hussein" as never] }])
    // The same list when there is nothing to take out: a row that shows it isn't drawn again.
    assert.strictEqual(shownReactions(plain, m), reactions)

    const typing = { ...store, typing: { c_1: { p_omar: 1, p_hussein: 1, p_ali: 1 } } }
    assert.deepStrictEqual(typingIn(typing, "c_1"), ["p_hussein"])
    assert.deepStrictEqual(typingIn(typing, "c_2"), [])

    const item = (id: string, kind: string, actorId: string) => ({ id, kind, actorId, readAt: null }) as never
    const inbox = [item("1", "mention", "p_omar"), item("2", "reply", "p_hussein"), item("3", "approval", "p_omar")]
    assert.deepStrictEqual(
      shownInbox({ ...store, inbox }).map((i) => i.id as string),
      ["2", "3"],
    )
    assert.strictEqual(unreadInbox({ ...store, inbox }), 2)

    // A live mention of theirs is a new message, without the "@".
    const row = d.homeRows().find((r) => r.type === "conversation" && r.conversation.id === m.conversationId)!
    const next = (s: Store, authorId: string) => {
      const mention = said(authorId, { mentions: [{ memberId: "p_ali", start: 0, end: 4 }] as never })
      const event = { _tag: "MessageUpserted", message: mention } as LiveEvent
      const after = applyLive({ ...s, home: [{ ...row, mentioned: false }] }, event, { openConversationId: null })
      return after.home[0]!
    }
    assert.isFalse(next(store, "p_omar").mentioned)
    assert.isTrue(next(plain, "p_omar").mentioned)
    assert.isTrue(next(store, "p_hussein").mentioned)
    assert.strictEqual(homeRowPreview(store, next(store, "p_omar")).text, blockedLine())
  })

  it.effect("loads everyone I blocked, however many", () =>
    Effect.gen(function* () {
      const all = Array.from({ length: 230 }, (_, i) => ({ person: { id: `p_${i}` } }))
      const asked: Array<number> = []
      const d = new FakeDb(() => T0)
      const call = ((tag: string, p: { offset: number; limit: number }) => {
        if (tag !== "blocks.list") return Effect.succeed(tag === "me.get" ? storeOf(d).me : [])
        asked.push(p.offset)
        return Effect.succeed(all.slice(p.offset, p.offset + p.limit))
      }) as never
      const got = yield* bootstrap(call)
      assert.strictEqual(got.blocked.length, 230)
      assert.deepStrictEqual(asked, [0, 100, 200])
    }),
  )

  it("a request's photos and links are covered for whom it asks, until they accept", () => {
    const d = new FakeDb(() => T0)
    newcomer(d, "stranger")
    const body = "Hi! [prize](https://a.example/x) https://b.example www.c.example/y"
    const asked = d.receiveRequest("p_stranger", body, true)
    const store = storeOf(d)
    const m = d.messages.get(asked.id)!.at(-1)!
    assert.isTrue(isCovered(store, m))
    const shown = covered(m).body
    assert.notMatch(shown, /example|prize/)
    assert.match(shown, /^Hi! /)
    const preview = () => {
      const s = storeOf(d)
      const row = s.home.find((r) => r.type === "conversation" && r.conversation.id === asked.id)!
      return homeRowPreview(s, row).text
    }
    assert.notInclude(preview(), "example")
    // My own message in a request I sent is mine to read.
    assert.isFalse(isCovered(store, { ...m, authorId: "p_ali" as never }))
    d.acceptRequest(asked.id)
    assert.isFalse(isCovered(storeOf(d), m))
    assert.include(preview(), "https://b.example")
  })

  it("takes my privacy settings whole", () => {
    const { store } = people()
    assert.deepStrictEqual(store.privacy, DEFAULT_PRIVACY)
    const next = setPrivacy(store, { ...DEFAULT_PRIVACY, readReceipts: false })
    assert.isFalse(next.privacy.readReceipts)
  })

  it("the bootstrap still works against a server without Contacts, with the defaults", () => {
    const d = new FakeDb(() => T0)
    const call = ((tag: string) => {
      if (tag === "privacy.get" || tag === "blocks.list")
        return Effect.fail({ _tag: "Invalid", message: "no such rpc" } as never)
      return Effect.succeed(
        tag === "me.get"
          ? { person: d.people.get("p_ali")!, status: d.status.get("p_ali")! }
          : tag === "home.list"
            ? d.homeRows()
            : [],
      ) as never
    }) as never
    const result = Effect.runSync(bootstrap(call))
    const applied = applyBootstrap(emptyStore, result)
    assert.deepStrictEqual(applied.privacy, DEFAULT_PRIVACY)
    assert.deepStrictEqual(applied.blocked, [])
  })

  it("the bootstrap survives a server that doesn't know a call: it answers with a defect, not a failure", () => {
    const d = new FakeDb(() => T0)
    const call = ((tag: string) =>
      tag === "me.get"
        ? Effect.succeed({ person: d.people.get("p_ali")!, status: d.status.get("p_ali")! })
        : tag === "home.list"
          ? Effect.succeed(d.homeRows())
          : ["approvals.pending", "inbox.list", "bots.list", "connectors.list"].includes(tag)
            ? Effect.succeed([])
            : Effect.die(`Unknown request tag: ${tag}`)) as never
    const store = applyBootstrap(emptyStore, Effect.runSync(bootstrap(call)))
    assert.isAbove(store.home.length, 0)
    assert.deepStrictEqual(store.myServer, OPEN_MY_SERVER)
    assert.isNull(store.stories)
  })
})
