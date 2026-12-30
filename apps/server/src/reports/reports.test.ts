import { it } from "@effect/vitest"
import { type Person, type StoryHours } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { groupWith, makeAdmin, makeTestApp, person, send } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { MessageService } from "../messages/MessageService.ts"
import { StoryService } from "../stories/StoryService.ts"
import { Decisions } from "./Decisions.ts"
import { MADE_UP_MAX, ReportService } from "./ReportService.ts"
import {
  DAY,
  refusal,
  msg,
  world,
  report,
  openCases,
  caseOf,
  decide,
  notices,
  bodies,
  chat,
  channelOf,
  upload,
  photo,
  opens,
  heard,
} from "../../test/reports.ts"

const sqlOf = Effect.service(SqlClient.SqlClient)
const App = makeTestApp(PhotoStore.layerMemory)

it.layer(App, { timeout: 240_000 })("reporting", (it) => {
  it.effect("a message: the copy, five earlier ones and nothing else; an edit or a delete changes none of it", () =>
    Effect.gen(function* () {
      const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      const reports = yield* ReportService
      const messages = yield* MessageService
      const c = yield* chat(ann, ben)
      for (let i = 0; i < 8; i++) yield* send(i % 2 ? ann.id : ben.id, c.id, `line ${i}`)
      const bad = yield* send(ben.id, c.id, "buy this")
      yield* send(ann.id, c.id, "after it")
      const shown = yield* reports.preview(ann.id, msg(bad))
      expect(shown.item).toMatchObject({ words: "buy this", by: { id: ben.id }, place: null })
      expect(shown.earlier.map((e) => e.words)).toEqual(["line 3", "line 4", "line 5", "line 6", "line 7"])
      yield* report(ann, msg(bad), "spam", "again and again")
      yield* messages.delete(ben.id, bad.id)
      const detail = yield* reports.get(owner.id, yield* caseOf(msg(bad)))
      expect(detail.versions.map((v) => v.words)).toEqual(["buy this"])
      expect(detail.earlier).toEqual(shown.earlier)
      expect(detail.entries).toMatchObject([{ reporter: { id: ann.id }, reason: "spam", note: "again and again" }])
      expect(detail.case.subject?.id).toBe(ben.id)
      // The reporter doesn't see it any more; one report each.
      expect(yield* bodies(ann, c.id)).not.toContain("buy this")
    }),
  )

  it.effect("the earlier ones can be left out, and a second version is kept beside the first", () =>
    Effect.gen(function* () {
      const [owner, ann, ben, cat] = (yield* world("ann", "ben", "cat")) as [Person, Person, Person, Person]
      const { rooms } = yield* Effect.gen(function* () {
        const groups = yield* GroupService
        const { room } = yield* groups.create(ben.id, "Team", "general", [])
        const { group } = yield* groups.get(ben.id, room.groupId)
        const invite = yield* groups.createInvite(ben.id, group.id, 3_600_000, null)
        yield* groups.join(ann.id, invite.code)
        yield* groups.join(cat.id, invite.code)
        return { rooms: [room] }
      })
      const place = rooms[0]!.conversationId
      yield* send(cat.id, place, "private to us")
      const bad = yield* send(ben.id, place, "first")
      yield* report(ann, msg(bad), "hate", "", false)
      yield* (yield* MessageService).edit(ben.id, bad.id, "second")
      yield* report(cat, msg(bad), "hate", "", false)
      const detail = yield* (yield* ReportService).get(owner.id, yield* caseOf(msg(bad)))
      expect(detail.versions.map((v) => v.words)).toEqual(["first", "second"])
      expect(detail.earlier).toEqual([])
      expect(detail.case.reports).toBe(2)
    }),
  )

  it.effect("only what the reporter can see, and nothing of their own", () =>
    Effect.gen(function* () {
      const [, ann, ben, cat] = (yield* world("ann", "ben", "cat")) as [Person, Person, Person, Person]
      const c = yield* chat(ann, ben)
      const said = yield* send(ben.id, c.id, "hello")
      expect(yield* Effect.flip(report(cat, msg(said)))).toMatchObject({ _tag: "NotFound" })
      expect(yield* Effect.flip(report(ben, msg(said)))).toMatchObject(refusal("report-own"))
      expect(yield* Effect.flip(report(ann, { kind: "person", id: ann.id }))).toMatchObject(refusal("report-own"))
      const { group } = yield* (yield* GroupService).create(ben.id, "Secret", "general", [])
      expect(yield* Effect.flip(report(cat, { kind: "group", id: group.id }))).toMatchObject({ _tag: "NotFound" })
    }),
  )

  it.effect(
    "the reported person hears and sees nothing; an unsigned Post doesn't name its author to the reporter",
    () =>
      Effect.gen(function* () {
        const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
        const reports = yield* ReportService
        const { channel } = yield* channelOf(ben)
        const post = yield* send(ben.id, channel.conversationId, "a post")
        const before = yield* (yield* MessageService).list(ben.id, channel.conversationId, null, 10)
        const events = yield* heard(ben, report(ann, msg(post), "child"))
        expect(events).toEqual([])
        expect(yield* (yield* MessageService).list(ben.id, channel.conversationId, null, 10)).toEqual(before)
        expect(yield* heard(ben, decide(owner, yield* caseOf(msg(post)), "dismiss"))).toEqual([])
        expect(yield* notices(ben)).toEqual([])
        expect(yield* reports.mine(ben.id)).toEqual([])
        expect(yield* reports.status(ben.id)).toMatchObject({ reviewer: false, waiting: 0, standing: null })
        const other = yield* send(ben.id, channel.conversationId, "another")
        const { item } = yield* reports.preview(ann.id, msg(other))
        expect(item.by).toMatchObject({ id: channel.id })
        expect(JSON.stringify(item)).not.toContain(ben.id)
      }),
  )

  it.effect("one open report each, twenty a day, and ten more for a child", () =>
    Effect.gen(function* () {
      const [, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      yield* report(ann, { kind: "person", id: ben.id })
      expect(yield* Effect.flip(report(ann, { kind: "person", id: ben.id }))).toMatchObject(refusal("report-open"))
      const sql = yield* sqlOf
      yield* sql`
        INSERT INTO report_cases (id, kind, target_id, excerpt, opened_at)
        SELECT 'rp_' || ${ann.id} || n, 'person', 'x' || n, '', 0 FROM generate_series(1, 19) n`
      yield* sql`
        INSERT INTO reports (case_id, reporter_id, reason, note, item, earlier, counts, created_at)
        SELECT 'rp_' || ${ann.id} || n, ${ann.id}, 'spam', '', '{}', '[]', true, ${Date.now() + DAY} FROM generate_series(1, 19) n`
      const cat = yield* person("cat")
      expect(yield* Effect.flip(report(ann, { kind: "person", id: cat.id }))).toMatchObject(refusal("report-limit"))
      yield* report(ann, { kind: "person", id: cat.id }, "child")
    }),
  )

  it.effect("a server without an owner takes no reports", () =>
    Effect.gen(function* () {
      const [, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      yield* (yield* sqlOf)`UPDATE server_state SET owner_id = NULL`
      expect((yield* (yield* ReportService).status(ann.id)).open).toBe(false)
      expect(yield* Effect.flip(report(ann, { kind: "person", id: ben.id }))).toMatchObject(refusal("reports-closed"))
    }),
  )
})

it.layer(App, { timeout: 240_000 })("hiding while it waits", (it) => {
  it.effect(
    "a Post after three people, not counting new accounts; its author sees it as before; dismissing brings it back",
    () =>
      Effect.gen(function* () {
        const [owner, ann, ben, cat, dan, eve] = (yield* world("ann", "ben", "cat", "dan", "eve")) as [
          Person,
          Person,
          Person,
          Person,
          Person,
          Person,
        ]
        const fresh = yield* person("fresh")
        const channels = yield* ChannelService
        const { channel } = yield* channelOf(ann)
        for (const p of [ben, cat, dan, eve, fresh])
          yield* channels.join(p.id, { channelId: channel.id, code: null, showIn: "feed", topics: null })
        const post = yield* send(ann.id, channel.conversationId, "a post")
        const seenBy = (p: Person) =>
          Effect.map(channels.feedPosts(p.id, null, channel.id, null, 10), (l) => l.map((m) => m.body))
        yield* report(ben, msg(post))
        yield* report(fresh, msg(post))
        yield* report(cat, msg(post))
        expect(yield* seenBy(eve)).toEqual(["a post"])
        expect(yield* seenBy(ben)).toEqual([])
        const events = yield* heard(eve, report(dan, msg(post)))
        expect(events).toContainEqual(
          expect.objectContaining({
            _tag: "MessageUpserted",
            message: expect.objectContaining({ id: post.id, hidden: true, body: "" }),
          }),
        )
        expect(JSON.stringify(events)).not.toContain(ann.id)
        expect(yield* seenBy(eve)).toEqual([])
        expect(yield* seenBy(ann)).toEqual(["a post"])
        expect((yield* channels.get(eve.id, channel.id)).lastPost).toBeNull()
        const messages = yield* MessageService
        expect(yield* Effect.flip(messages.thread(eve.id, post.id, null, 5))).toMatchObject({ _tag: "NotFound" })
        expect(yield* Effect.flip(messages.react(eve.id, post.id, "👍", true))).toMatchObject({ _tag: "NotFound" })
        yield* decide(owner, yield* caseOf(msg(post)), "dismiss")
        expect(yield* seenBy(eve)).toEqual(["a post"])
        expect(yield* notices(ben)).toEqual(["report-dismissed"])
        expect(yield* notices(ann)).toEqual([])
      }),
  )

  it.effect("a child report hides a Room's message at once, with its photo; made up reports stop hiding", () =>
    Effect.gen(function* () {
      const [owner, ann, ben, cat] = (yield* world("ann", "ben", "cat")) as [Person, Person, Person, Person]
      const groups = yield* GroupService
      const { group, room } = yield* groups.create(ann.id, "Team", "general", [])
      const invite = yield* groups.createInvite(ann.id, group.id, 3_600_000, null)
      yield* groups.join(ben.id, invite.code)
      yield* groups.join(cat.id, invite.code)
      const file = yield* upload(ann)
      const bad = yield* send(ann.id, room.conversationId, "look", { content: photo(file.id) })
      const reply = yield* send(cat.id, room.conversationId, "why", { replyToId: bad.id })
      expect(yield* opens(cat, file.id)).toBe(true)
      yield* report(ben, msg(bad), "child")
      expect(yield* bodies(cat, room.conversationId)).not.toContain("look")
      expect(yield* bodies(ann, room.conversationId)).toContain("look")
      const quoted = (yield* (yield* MessageService).list(cat.id, room.conversationId, null, 10)).find(
        (m) => m.id === reply.id,
      )
      expect(quoted?.replyTo).toMatchObject({ excerpt: "", deleted: true })
      expect([yield* opens(cat, file.id), yield* opens(ann, file.id), yield* opens(owner, file.id)]).toEqual([
        false,
        true,
        true,
      ])
      // Three made up ones later, his reports hide nothing.
      yield* decide(owner, yield* caseOf(msg(bad)), "dismiss", { madeUp: true })
      for (let i = 1; i < MADE_UP_MAX; i++) {
        const m = yield* send(ann.id, room.conversationId, `fine ${i}`)
        yield* report(ben, msg(m), "child")
        yield* decide(owner, yield* caseOf(msg(m)), "dismiss", { madeUp: true })
      }
      const last = yield* send(ann.id, room.conversationId, "still here")
      yield* report(ben, msg(last), "child")
      expect(yield* bodies(cat, room.conversationId)).toContain("still here")
    }),
  )

  it.effect("a Story", () =>
    Effect.gen(function* () {
      const [owner, ann, ben, cat] = (yield* world("ann", "ben", "cat")) as [Person, Person, Person, Person]
      const stories = yield* StoryService
      const story = yield* stories.post(ann.id, {
        groupId: null,
        content: { _tag: "text", text: "a story", background: 1 },
        caption: "",
        audience: { _tag: "selected", personIds: [ben.id, cat.id] },
        hours: 24 as StoryHours,
        keepOnProfile: false,
        allowSaving: true,
      })
      const rings = (p: Person) => Effect.map(stories.feed(p.id), (f) => f.rings.length)
      const events = yield* heard(cat, report(ben, { kind: "story", id: story.id }, "child"))
      expect(events).toMatchObject([{ _tag: "StoryRemoved", storyId: story.id }])
      expect([yield* rings(ben), yield* rings(cat), (yield* stories.feed(ann.id)).mine.stories.length]).toEqual([
        0, 0, 1,
      ])
      yield* decide(owner, yield* caseOf({ kind: "story", id: story.id }), "dismiss")
      expect([yield* rings(ben), yield* rings(cat)]).toEqual([0, 1])
    }),
  )
})

it.layer(App, { timeout: 240_000 })("who may read a report", (it) => {
  it.effect("the owner and trusted people; never by its id, nor its file, anyone else", () =>
    Effect.gen(function* () {
      const [owner, ann, ben, eve, tom] = (yield* world("ann", "ben", "eve", "tom")) as [
        Person,
        Person,
        Person,
        Person,
        Person,
      ]
      const reports = yield* ReportService
      const c = yield* chat(ann, ben)
      const file = yield* upload(ben)
      const bad = yield* send(ben.id, c.id, "", { content: photo(file.id) })
      yield* report(ann, msg(bad))
      const id = yield* caseOf(msg(bad))
      yield* (yield* MessageService).delete(ben.id, bad.id)
      const all = (p: Person) =>
        Effect.forEach(
          [
            reports.get(p.id, id),
            reports.list(p.id, false, 0),
            reports.keep(p.id, id, true),
            reports.person(p.id, ben.id),
            decide(p, id, "dismiss"),
            reports.trusted(p.id),
          ],
          (e) => Effect.map(Effect.flip(e as Effect.Effect<unknown, { _tag: string }>), (x) => x._tag),
        )
      for (const p of [ann, ben, eve, tom]) expect(new Set(yield* all(p))).toEqual(new Set(["Forbidden"]))
      // The uploader can't open what he deleted either: that he could would tell him of the report.
      expect([yield* opens(eve, file.id), yield* opens(ben, file.id), yield* opens(tom, file.id)]).toEqual([
        false,
        false,
        false,
      ])
      yield* reports.setTrusted(owner.id, tom.id, true)
      expect([yield* opens(owner, file.id), yield* opens(tom, file.id)]).toEqual([true, true])
      expect((yield* reports.get(tom.id, id)).entries).toHaveLength(1)
      yield* reports.setTrusted(owner.id, tom.id, false)
      expect(yield* Effect.flip(reports.get(tom.id, id))).toMatchObject(refusal("report-not-yours"))
      expect(yield* opens(tom, file.id)).toBe(false)
    }),
  )

  it.effect(
    "a trusted person never sees one about themselves, and can't answer one about the owner, nor ban them",
    () =>
      Effect.gen(function* () {
        const [owner, ann, tom] = (yield* world("ann", "tom")) as [Person, Person, Person]
        const reports = yield* ReportService
        const decisions = yield* Decisions
        yield* reports.setTrusted(owner.id, tom.id, true)
        yield* report(ann, { kind: "person", id: tom.id }, "harassment", "it is me, ann")
        yield* report(ann, { kind: "person", id: owner.id }, "harassment", "it is me, ann")
        const [aboutTom, aboutOwner] = [
          yield* caseOf({ kind: "person", id: tom.id }),
          yield* caseOf({ kind: "person", id: owner.id }),
        ]
        expect((yield* openCases(tom)).map((c) => c.id)).toEqual([aboutOwner])
        expect((yield* reports.status(tom.id)).waiting).toBe(1)
        expect(yield* notices(tom)).toEqual(["report-new"])
        expect(yield* Effect.flip(reports.get(tom.id, aboutTom))).toMatchObject({ _tag: "NotFound" })
        expect(yield* Effect.flip(decide(tom, aboutTom, "dismiss"))).toMatchObject({ _tag: "NotFound" })
        expect(yield* Effect.flip(decide(tom, aboutOwner, "dismiss"))).toMatchObject(refusal("report-about-owner"))
        expect(yield* Effect.flip(decisions.sanction(tom.id, owner.id, "ban", null, "x"))).toMatchObject(
          refusal("report-owner-safe"),
        )
        expect(yield* Effect.flip(decide(owner, aboutOwner, "ban"))).toMatchObject(refusal("report-owner-safe"))
        // Nobody learns who reported them, the owner neither.
        const mine = yield* reports.get(owner.id, aboutOwner)
        expect(mine.entries).toMatchObject([{ reporter: null, note: "" }])
        expect(JSON.stringify(mine)).not.toContain(ann.id)
      }),
  )

  it.effect(
    "a Group's moderator: messages of their Group, without who reported or a note, and never a child report",
    () =>
      Effect.gen(function* () {
        const [owner] = yield* world()
        const { people, group, rooms } = yield* groupWith(["gia", "mod", "ann", "ben"])
        const [gia, mod, ann, ben] = people as [Person, Person, Person, Person]
        yield* makeAdmin(group.id, mod.id)
        const reports = yield* ReportService
        const decisions = yield* Decisions
        const place = rooms[0]!.conversationId
        const [spam, bad, own] = [
          yield* send(ben.id, place, "spam"),
          yield* send(ben.id, place, "bad"),
          yield* send(mod.id, place, "mod's own"),
        ]
        yield* report(ann, msg(spam), "spam", "from ann")
        yield* report(ann, msg(bad), "child", "from ann")
        yield* report(ann, msg(own), "spam", "from ann")
        const seen = yield* reports.inGroup(mod.id, group.id)
        expect(seen.map((r) => r.item.words)).toEqual(["spam"])
        expect(JSON.stringify(seen)).not.toMatch(new RegExp(`${ann.id}|from ann`))
        expect(yield* reports.inGroup(ann.id, group.id)).toEqual([])
        const id = seen[0]!.id
        expect(yield* Effect.flip(decisions.decideInGroup(ann.id, id, "delete", "x"))).toMatchObject({
          _tag: "NotFound",
        })
        expect(yield* Effect.flip(reports.get(mod.id, id))).toMatchObject(refusal("report-not-yours"))
        yield* decisions.decideInGroup(mod.id, id, "delete", "Off topic")
        expect(yield* bodies(gia, place)).not.toContain("spam")
        expect(yield* reports.inGroup(gia.id, group.id)).toHaveLength(1)
        // The owner still has it, with what the moderator did.
        const detail = yield* reports.get(owner.id, id)
        expect(detail.case.closedAt).toBeNull()
        expect(detail.decisions).toMatchObject([{ action: "delete", moderator: true, by: { id: mod.id } }])
        expect((yield* reports.mine(ben.id))[0]).toMatchObject({
          action: "delete",
          reason: "Off topic",
          excerpt: "spam",
        })
        expect(JSON.stringify(yield* reports.mine(ben.id))).not.toContain(mod.id)
      }),
  )
})
