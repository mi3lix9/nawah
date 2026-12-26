import { it } from "@effect/vitest"
import type { LiveEvent, Person, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { GroupPeople } from "../groups/GroupPeople.ts"
import { GroupService } from "../groups/GroupService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { ChatRequests } from "./ChatRequests.ts"
import { ConversationService } from "./ConversationService.ts"

const online = (p: Person) =>
  Effect.flatMap(
    SqlClient.SqlClient,
    (sql) => sql`INSERT INTO person_status (person_id, presence, dnd) VALUES (${p.id}, 'online', false)
                 ON CONFLICT (person_id) DO UPDATE SET presence = 'online'`,
  )
const presenceOf = (target: Person, viewer: Person) =>
  Effect.flatMap(PeopleService, (p) => p.withStatus([target.id], viewer.id)).pipe(Effect.map((r) => r[0]!.status))
const inHome = (me: PersonId, cid: string) =>
  Effect.flatMap(ConversationService, (c) => c.home(me)).pipe(
    Effect.map((rows) => rows.some((r) => r.type === "conversation" && r.conversation.id === cid)),
  )
const receipts = (seen: ReadonlyArray<LiveEvent>) => seen.filter((e) => e._tag === "ReceiptChanged")

/** ann, a stranger to ben, opened a Chat with him. */
const opened = Effect.gen(function* () {
  const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
  const conversations = yield* ConversationService
  const chat = yield* conversations.openChat(ann.id, ben.id)
  return { ann, ben, chat, cid: chat.id, conversations }
})

it.layer(TestApp, { timeout: 120_000 })("Chat requests", (it) => {
  it.effect("a stranger's Chat is a request: I see it with the first message, and they can't send a second", () =>
    Effect.gen(function* () {
      const { ann, ben, chat, cid } = yield* opened
      expect(chat.request).toEqual({ from: ann.id, to: ben.id })
      expect(yield* inHome(ben.id, cid)).toBe(false)
      expect(yield* inHome(ann.id, cid)).toBe(true)
      const benSees = yield* listen(ben.id)
      const first = yield* send(ann.id, cid, "hello", { clientId: "client-1" })
      yield* flush
      expect(benSees.map((e) => e._tag).slice(0, 2)).toEqual(["HomeRowUpserted", "MessageUpserted"])
      expect(yield* inHome(ben.id, cid)).toBe(true)
      expect(yield* Effect.flip(send(ann.id, cid, "again"))).toMatchObject({
        _tag: "Forbidden",
        code: "chat-request-waiting",
      })
      // A resend is the same message; I can read it.
      expect((yield* send(ann.id, cid, "hello", { clientId: "client-1" })).id).toBe(first.id)
      const messages = yield* MessageService
      expect((yield* messages.list(ben.id, cid, null, 10)).map((m) => m.body)).toEqual(["hello"])
    }),
  )

  it.effect("no other way to say more, or to answer without accepting", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const pins = yield* PinService
      const { ann, ben, cid } = yield* opened
      const m = yield* send(ann.id, cid, "hello")
      const codes = (who: PersonId) =>
        Effect.all([
          Effect.flip(messages.react(who, m.id, "👍", true)),
          Effect.flip(messages.rename(who, m.id, "title")),
          Effect.flip(pins.pin(who, m.id, true, true, false)),
        ]).pipe(Effect.map((all) => all.map((e) => ("code" in e ? e.code : e._tag))))
      expect(yield* codes(ann.id)).toEqual(Array(3).fill("chat-request-waiting"))
      expect(yield* codes(ben.id)).toEqual(Array(3).fill("chat-request-open"))
      expect(yield* Effect.flip(messages.edit(ann.id, m.id, "more"))).toMatchObject({ code: "chat-request-waiting" })
      const other = yield* person("dee")
      yield* (yield* ContactsService).add(other.id, ann.id, null)
      const own = yield* (yield* ConversationService).openChat(ann.id, other.id)
      const [x, y] = [yield* send(ann.id, own.id, "x"), yield* send(ann.id, own.id, "y")]
      const fresh = yield* opened
      const third = yield* (yield* ConversationService).openChat(ann.id, fresh.ben.id)
      expect((yield* Effect.flip(messages.forward(ann.id, [x.id, y.id], third.id, false, "forward-1")))._tag).toBe(
        "Forbidden",
      )
      expect(yield* messages.list(ann.id, third.id, null, 10)).toEqual([])
    }),
  )

  it.effect("two sends at once: one message", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, cid } = yield* opened
      const one = (body: string) =>
        Effect.exit(
          messages.send({
            conversationId: cid,
            authorId: ann.id,
            body,
            clientId: null,
            threadRootId: null,
            alsoSentToRoom: false,
          }),
        )
      const done = yield* Effect.all([one("a"), one("b"), one("c")], { concurrency: 3 })
      expect(done.filter((e) => e._tag === "Success")).toHaveLength(1)
    }),
  )

  it.effect("until I accept they see no receipt and no presence of mine; afterwards both", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, cid, conversations } = yield* opened
      const m = yield* send(ann.id, cid, "hello")
      yield* online(ben)
      const annSees = yield* listen(ann.id)
      yield* conversations.markRead(ben.id, cid, 1)
      yield* conversations.markAllDelivered(ben.id)
      yield* flush
      expect(receipts(annSees)).toEqual([])
      expect((yield* conversations.get(ann.id, cid)).receipts).toEqual([
        { memberId: ben.id, deliveredSeq: 0, readSeq: 0 },
      ])
      expect(yield* messages.receipts(ann.id, m.id)).toEqual([
        { memberId: ben.id, state: "sent", deliveredAt: null, readAt: null },
      ])
      expect(yield* presenceOf(ben, ann)).toMatchObject({ presence: "offline" })
      expect((yield* (yield* PeopleService).audience(ben.id)).full).not.toContain(ann.id)
      // I do see theirs.
      yield* online(ann)
      expect(yield* presenceOf(ann, ben)).toMatchObject({ presence: "online" })

      const benSees = yield* listen(ben.id)
      expect((yield* conversations.acceptRequest(ben.id, cid)).request).toBeNull()
      yield* conversations.acceptRequest(ben.id, cid) // again is fine
      yield* flush
      expect(receipts(annSees)).toMatchObject([{ receipt: { memberId: ben.id, readSeq: 1 } }])
      expect(annSees.some((e) => e._tag === "PresenceChanged" && e.presence === "online")).toBe(true)
      for (const seen of [annSees, benSees])
        expect(
          seen.some(
            (e) => e._tag === "HomeRowUpserted" && e.row.type === "conversation" && e.row.conversation.request === null,
          ),
        ).toBe(true)
      expect(yield* presenceOf(ben, ann)).toMatchObject({ presence: "online" })
      yield* send(ann.id, cid, "second")
    }),
  )

  it.effect("answering accepts (an older app's way), and so does adding them to my Contacts; only I can accept", () =>
    Effect.gen(function* () {
      const a = yield* opened
      yield* send(a.ann.id, a.cid, "hello")
      expect((yield* Effect.flip(a.conversations.acceptRequest(a.ann.id, a.cid)))._tag).toBe("Forbidden")
      const cy = yield* person("cy")
      expect((yield* Effect.flip(a.conversations.acceptRequest(cy.id, a.cid)))._tag).toBe("Forbidden")
      yield* send(a.ben.id, a.cid, "hi there")
      expect((yield* a.conversations.get(a.ann.id, a.cid)).conversation.request).toBeNull()
      yield* send(a.ann.id, a.cid, "great")

      const b = yield* opened
      yield* b.conversations.acceptFrom(b.ben.id, b.ann.id)
      expect((yield* b.conversations.get(b.ben.id, b.cid)).conversation.request).toBeNull()
    }),
  )

  it.effect("deleting it takes it off my list without a word to them; blocking does the same", () =>
    Effect.gen(function* () {
      const requests = yield* ChatRequests
      const messages = yield* MessageService
      const { ann, ben, cid, conversations } = yield* opened
      yield* send(ann.id, cid, `hey @${ben.handle}`)
      const [annSees, benSees] = [yield* listen(ann.id), yield* listen(ben.id)]
      expect((yield* Effect.flip(requests.delete(ann.id, cid)))._tag).toBe("Forbidden")
      yield* requests.delete(ben.id, cid)
      yield* flush
      expect(annSees).toEqual([])
      expect(benSees.some((e) => e._tag === "HomeRowRemoved" && e.conversationId === cid)).toBe(true)
      expect(yield* inHome(ben.id, cid)).toBe(false)
      expect(yield* (yield* InboxService).list(ben.id, null, 10)).toEqual([])
      expect((yield* conversations.get(ann.id, cid)).conversation.request).toEqual({ from: ann.id, to: ben.id })
      expect((yield* Effect.flip(send(ann.id, cid, "psst")))._tag).toBe("Forbidden")
      // I may still write to them: that accepts, without what I deleted.
      const mine = yield* conversations.openChat(ben.id, ann.id)
      expect(mine).toMatchObject({ id: cid, request: null })
      yield* send(ben.id, cid, "changed my mind")
      expect((yield* messages.list(ben.id, cid, null, 10)).map((m) => m.body)).toEqual(["changed my mind"])
      expect(yield* inHome(ben.id, cid)).toBe(true)

      const b = yield* opened
      yield* send(b.ann.id, b.cid, "hello")
      yield* requests.deleteFrom(b.ben.id, b.ann.id)
      expect(yield* inHome(b.ben.id, b.cid)).toBe(false)
      const ok = yield* opened
      yield* ok.conversations.acceptFrom(ok.ben.id, ok.ann.id)
      expect((yield* Effect.flip(requests.delete(ok.ben.id, ok.cid)))._tag).toBe("Invalid")
    }),
  )

  it.effect("adding me to a Group of theirs doesn't get a request through, not even one I deleted", () =>
    Effect.gen(function* () {
      const { ann, ben, cid, conversations } = yield* opened
      yield* send(ann.id, cid, "hello")
      yield* (yield* ChatRequests).delete(ben.id, cid)
      yield* (yield* GroupService).create(ann.id, "Trap", "general", [ben.id])
      expect((yield* conversations.openChat(ann.id, ben.id)).request).toEqual({ from: ann.id, to: ben.id })
      expect((yield* Effect.flip(send(ann.id, cid, "got you")))._tag).toBe("Forbidden")
    }),
  )

  it.effect("a Group I was put into makes nobody known to me; one I made or joined myself does", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const groups = yield* GroupService
      const people = yield* GroupPeople
      const sql = yield* SqlClient.SqlClient
      const [ann, second] = yield* Effect.all([person("ann"), person("second")])
      const asks = (from: Person, to: Person) =>
        conversations.openChat(from.id, to.id).pipe(Effect.map((c) => c.request !== null))

      // They make a Group with me in it, then open the Chat.
      const [ben, cy, dan, eli, old] = yield* Effect.all(["ben", "cy", "dan", "eli", "old"].map(person))
      const { group } = yield* groups.create(ann.id, "Trap", "general", [ben!.id])
      expect(yield* asks(ann, ben!)).toBe(true)
      // They add me to one that exists, or have another account do it.
      yield* people.add(ann.id, group.id, [cy!.id, second.id])
      yield* people.add(second.id, group.id, [dan!.id, old!.id])
      expect(yield* asks(ann, cy!)).toBe(true)
      expect(yield* asks(ann, dan!)).toBe(true)
      // I join by a link.
      yield* groups.join(eli!.id, (yield* groups.createInvite(ann.id, group.id, 3_600_000, null)).code)
      expect(yield* asks(ann, eli!)).toBe(false)
      // Whoever made the Group knows who they put into it.
      const zoe = yield* person("zoe")
      yield* people.add(ann.id, group.id, [zoe.id])
      expect(yield* asks(zoe, ann)).toBe(false)
      // From before it was kept who added me.
      yield* sql`UPDATE group_members SET added_by = NULL WHERE group_id = ${group.id} AND member_id = ${old!.id}`
      expect(yield* asks(ann, old!)).toBe(false)
    }),
  )

  it.effect("they take their message back: the request goes from my list", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* opened
      const m = yield* send(ann.id, cid, "oops")
      yield* messages.delete(ann.id, m.id)
      expect(yield* inHome(ben.id, cid)).toBe(false)
      expect((yield* Effect.flip(send(ann.id, cid, "another")))._tag).toBe("Forbidden")
    }),
  )

  it.effect("no request for my Contact, someone in a Group of mine, or whoever I invited by link", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const contacts = yield* ContactsService
      const [ann, ben, cy] = yield* Effect.all([person("ann"), person("ben"), person("cy")])
      yield* contacts.add(ben.id, ann.id, null)
      expect((yield* conversations.openChat(ann.id, ben.id)).request).toBeNull()
      // Having them in my own Contacts says nothing about what they want.
      yield* contacts.add(ann.id, cy.id, null)
      expect((yield* conversations.openChat(ann.id, cy.id)).request).not.toBeNull()
      const g = yield* groupWith(["dee", "eli"])
      expect((yield* conversations.openChat(g.people[0]!.id, g.people[1]!.id)).request).toBeNull()
      const [guest, host] = yield* Effect.all([person("guest"), person("host")])
      expect((yield* conversations.openInvitedChat(guest.id, host.id)).request).toBeNull()
      // A link opened after the request was made accepts it.
      const late = yield* opened
      yield* send(late.ann.id, late.cid, "hello")
      expect((yield* conversations.openInvitedChat(late.ann.id, late.ben.id)).request).toBeNull()
      yield* send(late.ann.id, late.cid, "second")
    }),
  )

  it.effect('"Who can message me" refuses outright, but not whoever came by my link; also when it changed later', () =>
    Effect.gen(function* () {
      const settings = yield* PrivacySettingsService
      const conversations = yield* ConversationService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      for (const base of ["nobody", "contacts"] as const) {
        yield* settings.set(ben.id, "messages", { base, allow: [], deny: [] })
        expect((yield* Effect.flip(conversations.openChat(ann.id, ben.id)))._tag).toBe("Forbidden")
      }
      expect((yield* conversations.openInvitedChat(ann.id, ben.id)).request).toBeNull()
      const o = yield* opened
      yield* settings.set(o.ben.id, "messages", { base: "nobody", allow: [], deny: [] })
      expect((yield* Effect.flip(send(o.ann.id, o.cid, "hello")))._tag).toBe("Forbidden")
      expect(yield* (yield* Privacy).canSee(o.ann.id, o.ben.id, "lastSeen")).toBe(false)
    }),
  )
})
