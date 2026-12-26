import { it } from "@effect/vitest"
import type { Person, PersonId, PrivacyKey, PrivacyRule } from "@nawah/contracts"
import { PRIVACY_KEYS } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient, Statement } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { flush, listen, person, send, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { asMember } from "../util.ts"
import { Privacy } from "./Privacy.ts"

/** Signs up people by name: a tuple, one `Person` per name. */
const folks = <const N extends ReadonlyArray<string>>(...names: N) =>
  Effect.map(Effect.all(names.map((n) => person(n))), (people) => people as unknown as { [K in keyof N]: Person })

const rule = (base: PrivacyRule["base"], allow: ReadonlyArray<PersonId> = [], deny: ReadonlyArray<PersonId> = []) =>
  ({ base, allow, deny }) satisfies PrivacyRule

const setRule = (who: Person, key: PrivacyKey, r: PrivacyRule) =>
  Effect.flatMap(Effect.service(PrivacySettingsService), (s) => s.set(who.id, key, r))

const addContact = (owner: Person, other: Person, name?: string) =>
  Effect.flatMap(Effect.service(ContactsService), (c) => c.add(owner.id, other.id, name))

const block = (blocker: Person, blocked: Person) =>
  Effect.flatMap(Effect.service(BlocksService), (b) => b.add(blocker.id, blocked.id))

/** The viewer's view of the target's status. */
const statusFor = (viewer: Person, target: Person) =>
  Effect.gen(function* () {
    const people = yield* PeopleService
    return (yield* people.withStatus([target.id], viewer.id))[0]!
  })

/** Makes the person online (or offline since `lastSeenAt`) without going through the Presence entity. */
const setPresence = (who: Person, presence: "online" | "offline", lastSeenAt: number | null = null) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO person_status (person_id, presence, dnd) VALUES (${who.id}, ${presence}, false)
               ON CONFLICT (person_id) DO UPDATE SET presence = EXCLUDED.presence`
    yield* sql`UPDATE people SET last_seen_at = ${lastSeenAt} WHERE id = ${who.id}`
  })

const png = {
  contentType: "image/png",
  data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64"),
} as const

const searchIds = (viewer: Person, query: string) =>
  Effect.gen(function* () {
    const people = yield* PeopleService
    return (yield* people.search(viewer.id, query, 20)).map((p) => p.person.id)
  })

it.layer(TestApp, { timeout: 120_000 })("Privacy", (it) => {
  it.effect("without any rule everyone sees everything and nobody is blocked", () =>
    Effect.gen(function* () {
      const privacy = yield* Privacy
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      for (const key of PRIVACY_KEYS) expect(yield* privacy.canSee(ben.id, ann.id, key)).toBe(true)
      expect(yield* privacy.isBlocked(ann.id, ben.id)).toBe(false)
      expect(yield* privacy.isBlocked(ben.id, ann.id)).toBe(false)
    }),
  )

  it.effect("a rule resolves deny first, then allow, then base; contacts are the people in my Contacts", () =>
    Effect.gen(function* () {
      const privacy = yield* Privacy
      const [ann, ben, cy, dee] = yield* Effect.all([person("ann"), person("ben"), person("cy"), person("dee")])
      yield* addContact(ann, ben)
      // Contacts: ben yes, cy and dee no. cy is let in by name, ben is shut out by name.
      yield* setRule(ann, "messages", rule("contacts", [cy.id], [ben.id]))
      expect(yield* privacy.canSee(ben.id, ann.id, "messages")).toBe(false) // deny beats contact
      expect(yield* privacy.canSee(cy.id, ann.id, "messages")).toBe(true) // allow beats base
      expect(yield* privacy.canSee(dee.id, ann.id, "messages")).toBe(false) // base contacts
      yield* setRule(ann, "messages", rule("contacts"))
      expect(yield* privacy.canSee(ben.id, ann.id, "messages")).toBe(true)
      yield* setRule(ann, "messages", rule("nobody", [dee.id]))
      expect(yield* privacy.canSee(ben.id, ann.id, "messages")).toBe(false)
      expect(yield* privacy.canSee(dee.id, ann.id, "messages")).toBe(true)
      yield* setRule(ann, "messages", rule("everybody", [], [dee.id]))
      expect(yield* privacy.canSee(dee.id, ann.id, "messages")).toBe(false)
      expect(yield* privacy.canSee(cy.id, ann.id, "messages")).toBe(true)
      // The person themself is never hidden from, and a rule is one key's only.
      expect(yield* privacy.canSee(ann.id, ann.id, "messages")).toBe(true)
      expect(yield* privacy.canSee(dee.id, ann.id, "photo")).toBe(true)
    }),
  )

  it.effect("isContact is one-way: only the people I added are my contacts", () =>
    Effect.gen(function* () {
      const privacy = yield* Privacy
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      expect(yield* privacy.isContact(ann.id, ben.id)).toBe(false)
      yield* addContact(ann, ben)
      expect(yield* privacy.isContact(ann.id, ben.id)).toBe(true)
      expect(yield* privacy.isContact(ben.id, ann.id)).toBe(false)
    }),
  )

  it.effect("setting a rule keeps the lists clean and a default rule is stored as no row", () =>
    Effect.gen(function* () {
      const settings = yield* PrivacySettingsService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      const set = yield* settings.set(ann.id, "search", rule("nobody", [ben.id, ben.id, ann.id], [ben.id]))
      // Deny wins over allow, myself never, duplicates once.
      expect(set.search).toEqual(rule("nobody", [], [ben.id]))
      expect((yield* settings.get(ann.id)).search).toEqual(rule("nobody", [], [ben.id]))
      expect((yield* settings.get(ann.id)).readReceipts).toBe(true)
      yield* settings.set(ann.id, "search", rule("everybody"))
      expect((yield* sql`SELECT 1 FROM privacy_rules WHERE person_id = ${ann.id}`).length).toBe(0)
      const err = yield* Effect.flip(settings.set(ann.id, "search", rule("nobody", ["p_nobody" as PersonId])))
      expect(err._tag).toBe("Invalid")
    }),
  )

  for (const base of ["everybody", "contacts", "nobody"] as const) {
    it.effect(
      `presence for "${base}": exact only for who the rule lets in, others see offline and a rounded time`,
      () =>
        Effect.gen(function* () {
          const [ann, friend, stranger, allowed, denied] = yield* folks(
            "ann",
            "friend",
            "stranger",
            "allowed",
            "denied",
          )
          yield* addContact(ann, friend)
          yield* addContact(ann, denied)
          yield* setRule(ann, "lastSeen", rule(base, [allowed.id], [denied.id]))
          yield* setPresence(ann, "online")
          const sees = (viewer: Person) => statusFor(viewer, ann).pipe(Effect.map((p) => p.status))

          const exactFor =
            base === "everybody" ? [friend, stranger, allowed] : base === "contacts" ? [friend, allowed] : [allowed]
          const roundedFor = [friend, stranger, allowed, denied].filter((p) => !exactFor.includes(p))
          for (const v of exactFor) expect(yield* sees(v)).toMatchObject({ presence: "online", lastSeen: null })
          for (const v of roundedFor)
            expect(yield* sees(v)).toMatchObject({ presence: "offline", dnd: false, lastSeen: { approx: "recently" } })
          // Mine is always exact.
          expect(yield* sees(ann)).toMatchObject({ presence: "online" })
        }),
    )
  }

  it.effect(
    "a hidden last seen is rounded to recently, week, month or long ago; an allowed viewer gets the exact time",
    () =>
      Effect.gen(function* () {
        const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
        yield* setRule(ann, "lastSeen", rule("nobody", [ben.id]))
        const day = 86_400_000
        // The test clock stands at 0, so the past is negative; a long jump would make the cluster's timers spin.
        const t = yield* Effect.clockWith((c) => c.currentTimeMillis)
        for (const [ago, approx] of [
          [day, "recently"],
          [5 * day, "week"],
          [20 * day, "month"],
          [90 * day, "long-ago"],
        ] as const) {
          yield* setPresence(ann, "offline", t - ago)
          expect((yield* statusFor(eve, ann)).status.lastSeen).toEqual({ approx })
          expect((yield* statusFor(ben, ann)).status.lastSeen).toEqual({ at: t - ago })
        }
        yield* setPresence(ann, "offline", null)
        expect((yield* statusFor(eve, ann)).status.lastSeen).toBeNull()
      }),
  )

  it.effect("last seen works both ways: someone who hides theirs from everybody sees only rounded times", () =>
    Effect.gen(function* () {
      const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
      yield* setPresence(ben, "online")
      yield* setPresence(eve, "online")
      expect((yield* statusFor(ann, ben)).status.presence).toBe("online")
      yield* setRule(ann, "lastSeen", rule("nobody"))
      expect(yield* statusFor(ann, ben).pipe(Effect.map((p) => p.status))).toMatchObject({
        presence: "offline",
        lastSeen: { approx: "recently" },
      })
      expect((yield* statusFor(ann, eve)).status.presence).toBe("offline")
      // Hiding from some people only (a deny list) doesn't switch it off.
      yield* setRule(ann, "lastSeen", rule("everybody", [], [eve.id]))
      expect((yield* statusFor(ann, ben)).status.presence).toBe("online")
      // Nobody except a few is still hiding from everybody who isn't one of them, but not from "everybody".
      yield* setRule(ann, "lastSeen", rule("nobody", [eve.id]))
      expect((yield* statusFor(ann, ben)).status.presence).toBe("online")
    }),
  )

  it.effect("unhiding my own last seen pushes other people's exact last seen to me", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const [ann, ben] = yield* folks("ann", "ben")
      yield* conversations.openChat(ann.id, ben.id)
      yield* setPresence(ann, "offline", 1000)
      yield* setRule(ben, "lastSeen", rule("nobody"))
      const seen = yield* listen(ben.id)
      yield* setRule(ben, "lastSeen", rule("everybody"))
      yield* flush
      const mine = seen.filter((e) => e._tag === "PresenceChanged" && e.memberId === asMember(ann.id))
      expect(mine.at(-1)).toMatchObject({ presence: "offline", lastSeen: { at: 1000 } })
    }),
  )

  it.effect("a presence change reaches each group once: the exact view and the rounded one", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const people = yield* PeopleService
      const [ann, ben, eve, fay] = yield* folks("ann", "ben", "eve", "fay")
      yield* Effect.forEach([ben, eve, fay], (p) => conversations.openChat(ann.id, p.id))
      yield* setRule(ann, "lastSeen", rule("everybody", [], [eve.id, fay.id]))
      const audience = yield* people.audience(ann.id)
      expect(new Set(audience.full)).toEqual(new Set([ann.id, ben.id]))
      expect(new Set(audience.rounded)).toEqual(new Set([eve.id, fay.id]))
      // The reciprocal case: ben hides his own last seen, so he is in the rounded group too.
      yield* setRule(ben, "lastSeen", rule("nobody"))
      const again = yield* people.audience(ann.id)
      expect(new Set(again.full)).toEqual(new Set([ann.id]))
    }),
  )

  it.effect("finding who may see a presence change costs at most 2 queries, for any size of audience", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const people = yield* PeopleService
      const ann = yield* person("ann")
      const others = yield* Effect.all(Array.from({ length: 12 }, (_, i) => person(`v${i}`)))
      yield* Effect.forEach(others, (p) => conversations.openChat(ann.id, p.id))
      yield* setRule(ann, "lastSeen", rule("contacts", [], [others[0]!.id]))
      yield* addContact(ann, others[1]!)
      let queries = 0
      yield* people.audience(ann.id).pipe(
        Effect.provideService(Statement.CurrentTransformer, (self) =>
          Effect.sync(() => {
            queries++
            return self
          }),
        ),
      )
      expect(queries).toBeLessThanOrEqual(2)
      expect(queries).toBeGreaterThan(0)
    }),
  )

  it.effect(
    "the Presence entity tells the full group and the rounded group once each, and the rounded one only when it changes",
    () =>
      Effect.gen(function* () {
        const { Presence } = yield* Effect.promise(() => import("../presence/Presence.ts"))
        const presence = yield* Presence.client
        const conversations = yield* ConversationService
        const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
        yield* conversations.openChat(ann.id, ben.id)
        yield* conversations.openChat(ann.id, eve.id)
        yield* setRule(ann, "lastSeen", rule("everybody", [], [eve.id]))
        const benSees = yield* listen(ben.id)
        const eveSees = yield* listen(eve.id)
        yield* presence(ann.id).Heartbeat({ clientId: "tab", idle: false })
        yield* flush
        expect(benSees).toEqual([
          {
            _tag: "PresenceChanged",
            memberId: ann.id,
            presence: "online",
            dnd: false,
            dndUntil: null,
            custom: null,
            lastSeen: null,
          },
        ])
        expect(eveSees).toEqual([
          {
            _tag: "PresenceChanged",
            memberId: ann.id,
            presence: "offline",
            dnd: false,
            dndUntil: null,
            custom: null,
            lastSeen: { approx: "recently" },
          },
        ])
        yield* presence(ann.id).Disconnect({ clientId: "tab" })
        yield* flush
        // Going offline: ben gets the exact time, eve's rounded view is the same as before, so she hears nothing.
        expect(benSees).toHaveLength(2)
        expect(benSees[1]).toMatchObject({ presence: "offline", lastSeen: { at: expect.any(Number) } })
        expect(eveSees).toHaveLength(1)
      }),
  )

  it.effect("photo: the rule decides who gets the image and who sees the initials", () =>
    Effect.gen(function* () {
      const photos = yield* AccountPhotos
      const conversations = yield* ConversationService
      const [ann, friend, stranger] = yield* Effect.all([person("ann"), person("friend"), person("stranger")])
      yield* conversations.openChat(ann.id, friend.id)
      yield* conversations.openChat(ann.id, stranger.id)
      yield* addContact(ann, friend)
      yield* setRule(ann, "photo", rule("contacts"))
      const friendSees = yield* listen(friend.id)
      const strangerSees = yield* listen(stranger.id)
      const set = yield* photos.setMine(ann.id, png)
      yield* flush

      expect((yield* photos.photo(friend.id, asMember(ann.id))).contentType).toBe("image/png")
      expect(yield* Effect.flip(photos.photo(stranger.id, asMember(ann.id)))).toMatchObject({ _tag: "Forbidden" })
      expect((yield* photos.photo(ann.id, asMember(ann.id))).contentType).toBe("image/png")
      expect((yield* statusFor(friend, ann)).person.photoUpdatedAt).toBe(set.photoUpdatedAt)
      expect((yield* statusFor(stranger, ann)).person.photoUpdatedAt).toBeNull()
      const changed = (seen: typeof friendSees) => seen.flatMap((e) => (e._tag === "PersonChanged" ? [e.person] : []))
      expect(changed(friendSees).map((p) => p.photoUpdatedAt)).toEqual([set.photoUpdatedAt])
      expect(changed(strangerSees).map((p) => p.photoUpdatedAt)).toEqual([null])

      // Letting the stranger in pushes the photo to them.
      yield* setRule(ann, "photo", rule("contacts", [stranger.id]))
      yield* flush
      expect(changed(strangerSees).at(-1)?.photoUpdatedAt).toBe(set.photoUpdatedAt)
      expect((yield* photos.photo(stranger.id, asMember(ann.id))).contentType).toBe("image/png")

      // The conversation's members carry the same per-viewer photo.
      yield* setRule(ann, "photo", rule("nobody"))
      const chat = yield* conversations.openChat(stranger.id, ann.id)
      const members = yield* conversations.get(stranger.id, chat.id)
      expect(members.members.people.find((p) => p.person.id === ann.id)!.person.photoUpdatedAt).toBeNull()
    }),
  )

  for (const base of ["everybody", "contacts", "nobody"] as const) {
    it.effect(`chats.open for "${base}": refused for who the rule shuts out, a Chat that exists stays open`, () =>
      Effect.gen(function* () {
        const conversations = yield* ConversationService
        const [ann, friend, stranger, allowed, denied] = yield* folks("ann", "friend", "stranger", "allowed", "denied")
        yield* addContact(ann, friend)
        yield* addContact(ann, denied)
        const existing = yield* conversations.openChat(stranger.id, ann.id)
        yield* setRule(ann, "messages", rule(base, [allowed.id], [denied.id]))
        const open = (p: Person) => Effect.result(conversations.openChat(p.id, ann.id))
        const can =
          base === "everybody" ? [friend, stranger, allowed] : base === "contacts" ? [friend, allowed] : [allowed]
        for (const p of can) expect((yield* open(p))._tag).toBe("Success")
        for (const p of [friend, allowed, denied].filter((x) => !can.includes(x))) {
          const failed = yield* open(p)
          expect(failed._tag).toBe("Failure")
          if (failed._tag === "Failure") {
            expect(failed.failure).toMatchObject({ _tag: "Forbidden", message: "ann doesn't accept new Chats" })
          }
        }
        // The stranger had a Chat before the rule: it stays open.
        expect((yield* conversations.openChat(stranger.id, ann.id)).id).toBe(existing.id)
      }),
    )
  }

  it.effect("groups.create skips people whose rule shuts me out and says who", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const [ann, ben, cy, dee] = yield* folks("ann", "ben", "cy", "dee")
      yield* setRule(ben, "groupAdds", rule("nobody"))
      yield* setRule(cy, "groupAdds", rule("contacts"))
      yield* addContact(cy, ann)
      const made = yield* groups.create(ann.id, "Team", "general", [ben.id, cy.id, dee.id])
      expect(made.skipped).toEqual([ben.id])
      const members = yield* groups.members(ann.id, made.group.id)
      expect(new Set(members.people.map((p) => p.person.id))).toEqual(new Set([ann.id, cy.id, dee.id]))
      const none = yield* groups.create(ann.id, "Solo", "general", [ben.id])
      expect(none.skipped).toEqual([ben.id])
    }),
  )

  it.effect("forwards: a copy of someone who hides from forwards shows their name and no link", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const [ann, ben, eve, fay] = yield* folks("ann", "ben", "eve", "fay")
      const annBen = yield* conversations.openInvitedChat(ann.id, ben.id)
      const benEve = yield* conversations.openInvitedChat(ben.id, eve.id)
      const benFay = yield* conversations.openInvitedChat(ben.id, fay.id)
      const original = yield* send(ann.id, annBen.id, "hello")

      const open = yield* messages.forward(ben.id, [original.id], benEve.id, false, "forward-open")
      expect(open[0]).toMatchObject({ forwardedFrom: ann.id, forwardedFromName: null })

      yield* setRule(ann, "forwards", rule("contacts"))
      const hidden = yield* messages.forward(ben.id, [original.id], benFay.id, false, "forward-hidden")
      expect(hidden[0]).toMatchObject({ forwardedFrom: null, forwardedFromName: "ann" })
      // Forwarded on by someone else: the original author's rule is asked of them too.
      const again = yield* messages.forward(
        eve.id,
        [open[0]!.id],
        (yield* conversations.openInvitedChat(eve.id, fay.id)).id,
        false,
        "forward-again",
      )
      expect(again[0]).toMatchObject({ forwardedFrom: null, forwardedFromName: "ann" })
      const twice = yield* messages.forward(
        fay.id,
        [hidden[0]!.id],
        (yield* conversations.openInvitedChat(fay.id, eve.id)).id,
        false,
        "forward-twice",
      )
      expect(twice[0]).toMatchObject({ forwardedFrom: null, forwardedFromName: "ann" })

      // A copy of that copy keeps the name only. A contact is let in, and hiding the sender is its own thing.
      yield* addContact(ann, ben)
      const linked = yield* messages.forward(ben.id, [original.id], benEve.id, false, "forward-linked")
      expect(linked[0]).toMatchObject({ forwardedFrom: ann.id, forwardedFromName: null })
      yield* setRule(ann, "forwards", rule("nobody"))
      const plain = yield* messages.forward(ben.id, [original.id], benEve.id, true, "forward-plain")
      expect(plain[0]).toMatchObject({ forwardedFrom: null, forwardedFromName: null })
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("Privacy: search", (it) => {
  it.effect(
    "people.search: contacts first, hides who hide from search, an exact handle by their contact still finds them",
    () =>
      Effect.gen(function* () {
        const [ann, ben, cy, dee, eve] = yield* folks("ann", "ben", "cy", "dee", "eve")
        const sql = yield* SqlClient.SqlClient
        // Make handles easy to search: a shared prefix.
        yield* sql`UPDATE accounts SET handle = ${"zq_" + "ben"} WHERE id = ${ben.id}`
        yield* sql`UPDATE accounts SET handle = ${"zq_" + "cy"} WHERE id = ${cy.id}`
        yield* sql`UPDATE accounts SET handle = ${"zq_" + "dee"} WHERE id = ${dee.id}`
        yield* sql`UPDATE accounts SET handle = ${"zq_" + "eve"} WHERE id = ${eve.id}`
        expect(new Set(yield* searchIds(ann, "zq_"))).toEqual(new Set([ben.id, cy.id, dee.id, eve.id]))

        // Contacts come first.
        yield* addContact(ann, eve)
        expect((yield* searchIds(ann, "zq_"))[0]).toBe(eve.id)

        // "nobody" hides ben, "contacts" hides cy unless I am in their Contacts, a deny hides dee.
        yield* setRule(ben, "search", rule("nobody"))
        yield* setRule(cy, "search", rule("contacts"))
        yield* setRule(dee, "search", rule("everybody", [], [ann.id]))
        expect(new Set(yield* searchIds(ann, "zq_"))).toEqual(new Set([eve.id]))
        yield* addContact(cy, ann)
        expect(new Set(yield* searchIds(ann, "zq_"))).toEqual(new Set([eve.id, cy.id]))

        // Ben is in my Contacts (I may know them), but only an exact handle by someone in *their* Contacts finds them.
        expect(yield* searchIds(ann, "zq_ben")).toEqual([])
        yield* addContact(ben, ann)
        expect(yield* searchIds(ann, "zq_ben")).toEqual([ben.id])
        expect(yield* searchIds(ann, "zq_be")).toEqual([])
        // Allow list: let a stranger find them.
        yield* setRule(dee, "search", rule("nobody", [ann.id]))
        expect(new Set(yield* searchIds(ann, "zq_"))).toEqual(new Set([eve.id, cy.id, dee.id]))
      }),
  )

  it.effect("people.search finds a contact by the name I gave them", () =>
    Effect.gen(function* () {
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      yield* addContact(ann, ben, "Mum")
      expect(yield* searchIds(ann, "mum")).toEqual([ben.id])
      const people = yield* PeopleService
      expect((yield* people.search(ann.id, "mum", 5))[0]!.person.contact).toEqual({ name: "Mum" })
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("Privacy: read receipts", (it) => {
  it.effect("read receipts work both ways: with either person's off, the reads don't show", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const settings = yield* PrivacySettingsService
      const [ann, ben, eve] = yield* folks("ann", "ben", "eve")
      const annBen = yield* conversations.openInvitedChat(ann.id, ben.id)
      const annEve = yield* conversations.openInvitedChat(ann.id, eve.id)
      const m1 = yield* send(ann.id, annBen.id, "to ben")
      const m2 = yield* send(ann.id, annEve.id, "to eve")
      const annSees = yield* listen(ann.id)

      // Both on: ben's read shows.
      yield* conversations.markRead(ben.id, annBen.id, m1.seq)
      yield* flush
      expect(annSees.filter((e) => e._tag === "ReceiptChanged").at(-1)).toMatchObject({
        receipt: { memberId: ben.id, readSeq: m1.seq, deliveredSeq: m1.seq },
      })
      expect((yield* messages.receipts(ann.id, m1.id))[0]).toMatchObject({ state: "read" })
      expect((yield* conversations.get(ann.id, annBen.id)).receipts[0]).toMatchObject({ readSeq: m1.seq })

      // Eve has hers off: her read counts as delivered only, live and in the list.
      yield* settings.setReadReceipts(eve.id, false)
      yield* conversations.markRead(eve.id, annEve.id, m2.seq)
      yield* flush
      expect(annSees.filter((e) => e._tag === "ReceiptChanged").at(-1)).toMatchObject({
        conversationId: annEve.id,
        receipt: { memberId: eve.id, readSeq: 0, deliveredSeq: m2.seq },
      })
      expect(yield* messages.receipts(ann.id, m2.id)).toEqual([
        expect.objectContaining({ state: "delivered", readAt: null }),
      ])
      expect((yield* conversations.get(ann.id, annEve.id)).receipts[0]).toMatchObject({
        readSeq: 0,
        deliveredSeq: m2.seq,
      })
      // Unread counts don't change: eve read it, it isn't unread for her.
      expect((yield* conversations.get(eve.id, annEve.id)).lastReadSeq).toBe(m2.seq)

      // In exchange, with ann's off she sees nobody's reads, though ben's are still the same ones.
      yield* settings.setReadReceipts(ann.id, false)
      expect((yield* conversations.get(ann.id, annBen.id)).receipts[0]).toMatchObject({ readSeq: 0 })
      expect(yield* messages.receipts(ann.id, m1.id)).toEqual([expect.objectContaining({ state: "delivered" })])
      const m3 = yield* send(ann.id, annBen.id, "again")
      yield* conversations.markRead(ben.id, annBen.id, m3.seq)
      yield* flush
      expect(annSees.filter((e) => e._tag === "ReceiptChanged").at(-1)).toMatchObject({ receipt: { readSeq: 0 } })

      // Ben still sees the reads of people who have it on: ann's own reads don't show to him.
      yield* send(ben.id, annBen.id, "reply")
      yield* conversations.markRead(ann.id, annBen.id, m3.seq + 1)
      const benSees = (yield* conversations.get(ben.id, annBen.id)).receipts[0]!
      expect(benSees.readSeq).toBe(0)
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("Privacy: blocking", (it) => {
  it.effect("blocking: Chats, sends, group adds, photo, presence and search all end for the blocked person", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const groups = yield* GroupService
      const photos = yield* AccountPhotos
      const privacy = yield* Privacy
      const sql = yield* SqlClient.SqlClient
      const [ann, ben, cy] = yield* folks("ann", "ben", "cy")
      yield* sql`UPDATE accounts SET handle = 'blockme_ann' WHERE id = ${ann.id}`
      yield* photos.setMine(ann.id, png)
      yield* setPresence(ann, "online")
      const chat = yield* conversations.openInvitedChat(ben.id, ann.id)
      yield* send(ben.id, chat.id, "hi")
      const benSees = yield* listen(ben.id)

      yield* block(ann, ben)
      yield* flush
      expect(yield* privacy.isBlocked(ann.id, ben.id)).toBe(true)
      expect(yield* privacy.isBlocked(ben.id, ann.id)).toBe(true)
      expect(yield* privacy.hasBlocked(ann.id, ben.id)).toBe(true)
      expect(yield* privacy.hasBlocked(ben.id, ann.id)).toBe(false)

      // Chats: no new ones, and the existing one takes no messages, either way, and says nothing about why.
      const cyChat = yield* conversations.openChat(cy.id, ann.id)
      expect((yield* Effect.flip(conversations.openChat(ben.id, ann.id)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(conversations.openChat(ann.id, ben.id)))._tag).toBe("Forbidden")
      for (const author of [ben, ann]) {
        const failed = yield* Effect.flip(send(author.id, chat.id, "still there?"))
        expect(failed).toMatchObject({ _tag: "Forbidden", message: "You can't message this person" })
      }
      expect((yield* send(cy.id, cyChat.id, "other chats are fine")).body).toBe("other chats are fine")

      // Group adds.
      const made = yield* groups.create(ben.id, "Team", "general", [ann.id, cy.id])
      expect(made.skipped).toEqual([ann.id])

      // Photo and presence, as "nobody", and the push that tells their app.
      expect(yield* Effect.flip(photos.photo(ben.id, asMember(ann.id)))).toMatchObject({ _tag: "Forbidden" })
      expect((yield* photos.photo(cy.id, asMember(ann.id))).contentType).toBe("image/png")
      const view = yield* statusFor(ben, ann)
      expect(view.person.photoUpdatedAt).toBeNull()
      expect(view.status).toMatchObject({ presence: "offline", lastSeen: { approx: "recently" } })
      const pushed = benSees.filter((e) => e._tag === "PersonChanged" || e._tag === "PresenceChanged")
      expect(pushed).toEqual([
        expect.objectContaining({ _tag: "PersonChanged", person: expect.objectContaining({ photoUpdatedAt: null }) }),
        expect.objectContaining({ _tag: "PresenceChanged", presence: "offline" }),
      ])
      // The blocker still sees the person they blocked as they are.
      expect((yield* statusFor(ann, ben)).status.presence).toBe("offline")
      const benPhoto = yield* photos.setMine(ben.id, png)
      expect((yield* statusFor(ann, ben)).person.photoUpdatedAt).toBe(benPhoto.photoUpdatedAt)

      // Search.
      expect(yield* searchIds(ben, "blockme_ann")).toEqual([])
      expect(yield* searchIds(cy, "blockme_ann")).toEqual([ann.id])
      expect(yield* searchIds(ann, "ben")).toContain(ben.id)
      // They can't put someone who blocked them in their Contacts either, and it looks like they aren't there.
      expect((yield* Effect.flip((yield* ContactsService).add(ben.id, ann.id, undefined)))._tag).toBe("NotFound")
      expect(new Set(yield* privacy.blockedAmong(ann.id, [ben.id, cy.id]))).toEqual(new Set([ben.id]))
      expect(yield* privacy.blockedInChat(chat.id, ben.id)).toBe(true)

      // Unblocking brings it all back.
      yield* (yield* BlocksService).remove(ann.id, ben.id)
      expect((yield* send(ben.id, chat.id, "back")).body).toBe("back")
      expect(yield* searchIds(ben, "blockme_ann")).toEqual([ann.id])
      expect((yield* statusFor(ben, ann)).status.presence).toBe("online")
    }),
  )

  it.effect("blocks.list, add and remove: newest first, paged, idempotent, never myself", () =>
    Effect.gen(function* () {
      const blocks = yield* BlocksService
      const [ann, ben, cy, dee] = yield* folks("ann", "ben", "cy", "dee")
      yield* blocks.add(ann.id, ben.id)
      yield* TestClock.adjust("1 second")
      yield* blocks.add(ann.id, cy.id)
      yield* blocks.add(ann.id, cy.id)
      yield* TestClock.adjust("1 second")
      yield* blocks.add(ann.id, dee.id)
      expect((yield* blocks.list(ann.id, 0, 10)).map((p) => p.person.id)).toEqual([dee.id, cy.id, ben.id])
      expect((yield* blocks.list(ann.id, 1, 1)).map((p) => p.person.id)).toEqual([cy.id])
      expect(yield* blocks.list(ben.id, 0, 10)).toEqual([])
      yield* blocks.remove(ann.id, cy.id)
      yield* blocks.remove(ann.id, cy.id)
      expect((yield* blocks.list(ann.id, 0, 10)).map((p) => p.person.id)).toEqual([dee.id, ben.id])
      expect((yield* Effect.flip(blocks.add(ann.id, ann.id)))._tag).toBe("Invalid")
      expect((yield* Effect.flip(blocks.add(ann.id, "p_nobody" as PersonId)))._tag).toBe("NotFound")
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("Privacy: contacts", (it) => {
  it.effect("contacts: add, list by name, rename, remove; one-way; the name shows in the person", () =>
    Effect.gen(function* () {
      const contacts = yield* ContactsService
      const [ann, ben, cy, dee] = yield* folks("ann", "ben", "cy", "dee")
      expect((yield* contacts.add(ann.id, ben.id, "Zed")).person.contact).toEqual({ name: "Zed" })
      expect((yield* contacts.add(ann.id, cy.id, undefined)).person.contact).toEqual({ name: null })
      yield* contacts.add(ann.id, dee.id, "Amy")
      // By the name I see them under: Amy, cy (display name), Zed.
      expect((yield* contacts.list(ann.id, undefined, 0, 10)).map((p) => p.person.id)).toEqual([dee.id, cy.id, ben.id])
      expect((yield* contacts.list(ann.id, "ze", 0, 10)).map((p) => p.person.id)).toEqual([ben.id])
      expect((yield* contacts.list(ann.id, undefined, 1, 1)).map((p) => p.person.id)).toEqual([cy.id])
      // Adding again without a name keeps it; with null clears it; with a name replaces it.
      expect((yield* contacts.add(ann.id, ben.id, undefined)).person.contact).toEqual({ name: "Zed" })
      expect((yield* contacts.add(ann.id, ben.id, null)).person.contact).toEqual({ name: null })
      expect((yield* contacts.rename(ann.id, ben.id, "Ben B")).person.contact).toEqual({ name: "Ben B" })
      // One-way: they don't have me, and I'm in nobody else's.
      expect(yield* contacts.list(ben.id, undefined, 0, 10)).toEqual([])
      expect((yield* statusFor(ben, ann)).person.contact).toBeNull()
      expect((yield* statusFor(ann, ben)).person.contact).toEqual({ name: "Ben B" })
      expect((yield* statusFor(cy, ben)).person.contact).toBeNull()
      yield* contacts.remove(ann.id, ben.id)
      yield* contacts.remove(ann.id, ben.id)
      expect((yield* statusFor(ann, ben)).person.contact).toBeNull()
      expect((yield* Effect.flip(contacts.rename(ann.id, ben.id, "x")))._tag).toBe("NotFound")
      expect((yield* Effect.flip(contacts.add(ann.id, ann.id, undefined)))._tag).toBe("Invalid")
      expect((yield* Effect.flip(contacts.add(ann.id, "p_nobody" as PersonId, undefined)))._tag).toBe("NotFound")
    }),
  )

  it.effect('adding a contact lets them in under a "My contacts" rule and tells their app', () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const [ann, ben] = yield* Effect.all([person("ann"), person("ben")])
      yield* conversations.openChat(ann.id, ben.id)
      yield* setRule(ann, "lastSeen", rule("contacts"))
      yield* setPresence(ann, "online")
      const benSees = yield* listen(ben.id)
      expect((yield* statusFor(ben, ann)).status.presence).toBe("offline")
      yield* addContact(ann, ben)
      yield* flush
      expect((yield* statusFor(ben, ann)).status.presence).toBe("online")
      expect(benSees.filter((e) => e._tag === "PresenceChanged")).toEqual([
        expect.objectContaining({ presence: "online", memberId: ann.id }),
      ])
      yield* (yield* ContactsService).remove(ann.id, ben.id)
      yield* flush
      expect(benSees.filter((e) => e._tag === "PresenceChanged").at(-1)).toMatchObject({ presence: "offline" })
    }),
  )

  it.effect("a Bot's owner is exempt for photo only: after deny, and only for people at level user or above", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const privacy = yield* Privacy
      const w = yield* botWorld()
      const groups = yield* GroupService
      const ben = yield* person("ben")
      const { group } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      yield* setRule(w.owner, "photo", rule("nobody"))
      yield* setRule(w.owner, "lastSeen", rule("nobody"))
      yield* setRule(w.owner, "messages", rule("nobody"))
      // A user of the Bot sees the owner's photo, and nothing else they hide.
      expect(yield* privacy.canSee(ben.id, w.owner.id, "photo")).toBe(true)
      expect(yield* privacy.canSee(ben.id, w.owner.id, "lastSeen")).toBe(false)
      expect(yield* privacy.canSee(ben.id, w.owner.id, "messages")).toBe(false)
      // Deny comes first.
      yield* setRule(w.owner, "photo", rule("nobody", [], [ben.id]))
      expect(yield* privacy.canSee(ben.id, w.owner.id, "photo")).toBe(false)
      yield* setRule(w.owner, "photo", rule("nobody"))
      // A person blocked on the Bot, or a Bot nobody but the owner may use, is no user.
      yield* sql`INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
                 VALUES (${w.bot.id}, 'person', ${ben.id}, 'blocked', ${w.owner.id}, 0)`
      expect(yield* privacy.canSee(ben.id, w.owner.id, "photo")).toBe(false)
      yield* sql`DELETE FROM bot_grants WHERE bot_id = ${w.bot.id}`
      yield* sql`UPDATE bots SET use_access = 'owner' WHERE id = ${w.bot.id}`
      expect(yield* privacy.canSee(ben.id, w.owner.id, "photo")).toBe(false)
      yield* sql`UPDATE bots SET use_access = 'members' WHERE id = ${w.bot.id}`
      expect(yield* privacy.canSee(ben.id, w.owner.id, "photo")).toBe(true)
      // The owner blocking the person ends it.
      yield* block(w.owner, ben)
      expect(yield* privacy.canSee(ben.id, w.owner.id, "photo")).toBe(false)
    }),
  )

  it.effect("a custom status is only for who may see my presence: in lists, in events and when a rule changes", () =>
    Effect.gen(function* () {
      const { Presence } = yield* Effect.promise(() => import("../presence/Presence.ts"))
      const presence = yield* Presence.client
      const conversations = yield* ConversationService
      const [ann, ben, eve] = yield* folks("ann", "ben", "eve")
      yield* conversations.openChat(ann.id, ben.id)
      yield* conversations.openChat(ann.id, eve.id)
      yield* setRule(ann, "lastSeen", rule("nobody", [ben.id]))
      const [toBen, toEve] = [yield* listen(ben.id), yield* listen(eve.id)]
      const custom = { emoji: "🏥", text: "At the clinic" }
      expect((yield* presence(ann.id).SetStatus({ custom, dnd: false })).custom).toEqual(custom)
      yield* flush
      expect(toBen.filter((e) => e._tag === "PresenceChanged").at(-1)).toMatchObject({ custom })
      expect(JSON.stringify(toEve)).not.toContain("clinic")
      expect((yield* statusFor(ben, ann)).status.custom).toEqual(custom)
      expect((yield* statusFor(eve, ann)).status.custom).toBeNull()
      // Losing the right takes the text away at once.
      yield* setRule(ann, "lastSeen", rule("nobody"))
      yield* flush
      expect(toBen.filter((e) => e._tag === "PresenceChanged").at(-1)).toMatchObject({ custom: null })
    }),
  )

  it.effect("someone who left a Room shows there as their privacy lets me see them", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = yield* folks("ann", "ben")
      const { group, room } = yield* groups.create(ann.id, "Team", "general", [])
      yield* groups.join(ben.id, (yield* groups.createInvite(ann.id, group.id, 3_600_000, null)).code)
      yield* send(ben.id, room.conversationId, "bye")
      yield* setRule(ben, "lastSeen", rule("nobody"))
      yield* sql`UPDATE person_status SET custom = ${JSON.stringify({ text: "At the clinic" })}::jsonb WHERE person_id = ${ben.id}`
      yield* groups.leave(ben.id, group.id)
      const { members } = yield* conversations.get(ann.id, room.conversationId)
      expect(members.former).toMatchObject([{ person: { id: ben.id }, status: { custom: null } }])
    }),
  )
})
