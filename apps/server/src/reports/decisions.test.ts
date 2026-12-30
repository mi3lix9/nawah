import { it } from "@effect/vitest"
import { type DecisionId, type Person, type ReportCaseId, type ReportTarget } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { makeTestApp, send, signedUp } from "../../test/support.ts"
import { AccountDeletion } from "../accounts/AccountDeletion.ts"
import { Admission } from "../auth/Admission.ts"
import { AuthService } from "../auth/AuthService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupDeletion } from "../groups/GroupDeletion.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { FIRST, sweepMedia } from "../media/MediaSweeper.ts"
import { MessageService } from "../messages/MessageService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { Decisions } from "./Decisions.ts"
import { purgeReports, remindOfReports, REMIND_MS } from "./ReportKeeper.ts"
import { ReportService } from "./ReportService.ts"
import {
  DAY,
  PNG,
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
} from "../../test/reports.ts"

const sqlOf = Effect.service(SqlClient.SqlClient)
const App = makeTestApp(PhotoStore.layerMemory)
it.layer(App, { timeout: 240_000 })("deciding and appealing", (it) => {
  it.effect("a deleted message comes back whole when its appeal is accepted; the appeal is made once", () =>
    Effect.gen(function* () {
      const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      const reports = yield* ReportService
      const decisions = yield* Decisions
      const messages = yield* MessageService
      const c = yield* chat(ann, ben)
      const file = yield* upload(ben)
      const bad = yield* send(ben.id, c.id, "a photo", { content: photo(file.id) })
      yield* report(ann, msg(bad))
      const id = yield* caseOf(msg(bad))
      expect(yield* Effect.flip(decide(owner, id, "delete", { reason: " " }))).toMatchObject(
        refusal("report-needs-reason"),
      )
      expect(yield* Effect.flip(decide(owner, id, "close"))).toMatchObject(refusal("report-wrong-action"))
      yield* decide(owner, id, "delete")
      expect(yield* Effect.flip(decide(owner, id, "delete"))).toMatchObject(refusal("report-closed"))
      expect(yield* bodies(ben, c.id)).toEqual([])
      expect([yield* opens(ben, file.id), yield* opens(owner, file.id)]).toEqual([false, true])
      expect([yield* notices(ann), yield* notices(ben)]).toEqual([["report-acted"], ["decision"]])
      const [mine] = yield* reports.mine(ben.id)
      expect(mine).toMatchObject({ action: "delete", reason: "Not allowed here", excerpt: "a photo" })
      expect(JSON.stringify(mine)).not.toMatch(new RegExp(`${ann.id}|${owner.id}`))
      expect(yield* Effect.flip(reports.appeal(ann.id, mine!.id, "x"))).toMatchObject({ _tag: "NotFound" })
      yield* reports.appeal(ben.id, mine!.id, "It is my cat")
      expect(yield* Effect.flip(reports.appeal(ben.id, mine!.id, "again"))).toMatchObject(refusal("appeal-over"))
      const [waiting] = yield* openCases(owner)
      expect(waiting).toMatchObject({ id, appealDueAt: expect.any(Number) })
      yield* decisions.answerAppeal(owner.id, mine!.id, true, "You are right")
      expect(yield* Effect.flip(decisions.answerAppeal(owner.id, mine!.id, false, "x"))).toMatchObject(
        refusal("report-closed"),
      )
      const [back] = yield* messages.list(ben.id, c.id, null, 5)
      expect(back).toMatchObject({ body: "a photo", deletedAt: null, content: { items: [{ id: file.id }] } })
      expect(yield* opens(ben, file.id)).toBe(true)
      expect((yield* notices(ben)).sort()).toEqual(["appeal-accepted", "decision"])
      expect((yield* reports.mine(ben.id))[0]).toMatchObject({
        undone: true,
        appeal: { accepted: true, reply: "You are right" },
      })
    }),
  )

  it.effect("a child report: the affected person gets neutral words", () =>
    Effect.gen(function* () {
      const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      const c = yield* chat(ann, ben)
      const bad = yield* send(ben.id, c.id, "words")
      yield* report(ann, msg(bad), "child")
      yield* decide(owner, yield* caseOf(msg(bad)), "delete", { reason: "Abuse" })
      const [mine] = yield* (yield* ReportService).mine(ben.id)
      expect(mine).toMatchObject({ reason: null, excerpt: "" })
    }),
  )

  it.effect("a closed Group and Channel are gone for everyone, their owner can't open them, and an appeal can", () =>
    Effect.gen(function* () {
      const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      const reports = yield* ReportService
      const decisions = yield* Decisions
      const deletion = yield* GroupDeletion
      const channels = yield* ChannelService
      const conversations = yield* ConversationService
      const { group, room } = yield* (yield* GroupService).create(ben.id, "Bad", "general", [])
      const invite = yield* (yield* GroupService).createInvite(ben.id, group.id, 3_600_000, null)
      yield* (yield* GroupService).join(ann.id, invite.code)
      const { channel } = yield* channelOf(ben)
      yield* channels.join(ann.id, { channelId: channel.id, code: null, showIn: "feed", topics: null })
      yield* send(ben.id, channel.conversationId, "a post")
      const targets: ReadonlyArray<ReportTarget> = [
        { kind: "group", id: group.id },
        { kind: "channel", id: channel.id },
      ]
      for (const t of targets) {
        yield* report(ann, t)
        yield* decide(owner, yield* caseOf(t), "close")
      }
      for (const p of [ann, ben]) {
        expect(yield* Effect.flip(conversations.require(room.conversationId, p.id))).toMatchObject({ _tag: "NotFound" })
        expect(yield* Effect.flip(channels.get(p.id, channel.id))).toMatchObject({ _tag: "NotFound" })
        expect(yield* channels.mine(p.id)).toEqual([])
      }
      expect(yield* deletion.list(ben.id)).toEqual([])
      expect(yield* Effect.flip(deletion.restore(ben.id, group.id))).toMatchObject({ _tag: "NotFound" })
      for (const d of yield* reports.mine(ben.id)) {
        yield* reports.appeal(ben.id, d.id, "please")
        yield* decisions.answerAppeal(owner.id, d.id, true, "ok")
      }
      yield* conversations.require(room.conversationId, ann.id)
      expect((yield* channels.get(ann.id, channel.id)).lastPost?.body).toBe("a post")
      expect((yield* channels.resolve(ann.id, channel.handle!)).channel.id).toBe(channel.id)
    }),
  )

  it.effect("a ban: signed out, kept out with that mailbox, their public things hidden; undone whole", () =>
    Effect.gen(function* () {
      const [owner, ann] = (yield* world("ann")) as [Person, Person]
      const admission = yield* Admission
      const auth = yield* AuthService
      const sql = yield* sqlOf
      const channels = yield* ChannelService
      const { token, person: ben } = yield* signedUp("ben")
      const [{ email }] = (yield* sql<{ email: string }>`SELECT email FROM people WHERE id = ${ben.id}`) as [
        { email: string },
      ]
      const { channel: own } = yield* channelOf(ben)
      const { channel } = yield* channelOf(ann)
      yield* channels.join(ben.id, { channelId: channel.id, code: null, showIn: "feed", topics: null })
      const post = yield* send(ann.id, channel.conversationId, "hi")
      yield* send(ben.id, channel.conversationId, "ben was here", { threadRootId: post.id })
      const comments = Effect.map(
        Effect.flatMap(MessageService, (m) => m.thread(ann.id, post.id, null, 5)),
        (t) => t.replies.map((r) => r.body),
      )
      yield* (yield* Decisions).sanction(owner.id, ben.id, "ban", null, "Scams")
      expect(yield* Effect.flip(auth.authenticate(token))).toMatchObject({ _tag: "Unauthenticated" })
      const refused = yield* Effect.flip(admission.signIn({ email, password: "correct horse" } as never))
      expect(refused).toMatchObject({ _tag: "Refused", ban: { action: "ban", reason: "Scams" } })
      expect(yield* Effect.flip(admission.signIn({ email, password: "wrong password" } as never))).toMatchObject({
        _tag: "Unauthenticated",
      })
      expect(yield* comments).toEqual([])
      expect(yield* Effect.flip(channels.get(ann.id, own.id))).toMatchObject({ _tag: "NotFound" })
      // Only a hash of the address is kept, and it catches the same mailbox.
      const [kept] = yield* sql<{ hash: string }>`SELECT hash FROM banned_emails`
      expect(kept!.hash).toMatch(/^[0-9a-f]{64}$/)
      yield* sql`UPDATE people SET email = 'gone@test.dev' WHERE id = ${ben.id}`
      const again = { email: email.replace("@", "+2@"), password: "correct horse", displayName: "Ben" } as never
      expect(yield* Effect.flip(admission.signUp(again))).toMatchObject({ _tag: "Refused", field: "email" })
      yield* sql`UPDATE people SET email = ${email} WHERE id = ${ben.id}`

      const ban = (refused as unknown as { ban: { id: DecisionId } }).ban
      yield* (yield* ReportService).appeal(ben.id, ban.id, "Not me")
      yield* (yield* Decisions).answerAppeal(owner.id, ban.id, true, "Sorry")
      yield* admission.signIn({ email, password: "correct horse" } as never)
      expect(yield* comments).toEqual(["ben was here"])
      expect((yield* channels.get(ann.id, own.id)).channel.id).toBe(own.id)
      expect(yield* sql`SELECT 1 FROM banned_emails`).toEqual([])
    }),
  )
})

it.layer(App, { timeout: 240_000 })("what is kept, and for how long", (it) => {
  it.effect("one reminder at 20 hours; a closed report goes after 90 days with its files, unless it is kept", () =>
    Effect.gen(function* () {
      const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      const sql = yield* sqlOf
      const reports = yield* ReportService
      const c = yield* chat(ann, ben)
      const files = [yield* upload(ben), yield* upload(ben)]
      const cases: Array<ReportCaseId> = []
      for (const f of files) {
        const bad = yield* send(ben.id, c.id, "", { content: photo(f.id) })
        yield* report(ann, msg(bad))
        cases.push(yield* caseOf(msg(bad)))
        yield* (yield* MessageService).delete(ben.id, bad.id)
      }
      expect(yield* remindOfReports()).toBe(0)
      yield* sql`UPDATE report_cases SET opened_at = opened_at - ${REMIND_MS}`
      expect([yield* remindOfReports(), yield* remindOfReports()]).toEqual([2, 0])
      expect((yield* notices(owner)).filter((n) => n === "report-late")).toHaveLength(2)
      for (const id of cases) yield* decide(owner, id, "dismiss")
      yield* reports.keep(owner.id, cases[1]!, true)
      const left = Effect.map(
        sql<{ id: string }>`SELECT id FROM media WHERE ${sql.in(
          "id",
          files.map((f) => f.id),
        )}`,
        (r) => r.map((x) => x.id),
      )
      yield* sql`UPDATE media SET created_at = 0`
      yield* sweepMedia(FIRST)
      expect((yield* left).length).toBe(2)
      expect(yield* purgeReports()).toBe(0)
      yield* sql`UPDATE report_cases SET closed_at = closed_at - ${91 * DAY}`
      expect(yield* purgeReports()).toBe(1)
      expect(yield* left).toEqual([files[1]!.id])
      expect(yield* Effect.flip(reports.get(owner.id, cases[0]!))).toMatchObject({ _tag: "NotFound" })
    }),
  )

  it.effect("a deleted account: the reporter's name goes; suspended or banned, the mailbox stays shut", () =>
    Effect.gen(function* () {
      const [owner, ann, ben, cat] = (yield* world("ann", "ben", "cat")) as [Person, Person, Person, Person]
      const sql = yield* sqlOf
      const reports = yield* ReportService
      const decisions = yield* Decisions
      const deletion = yield* AccountDeletion
      const c = yield* chat(ann, ben)
      yield* send(ann.id, c.id, "ann said this")
      const bad = yield* send(ben.id, c.id, "bad")
      yield* report(ann, msg(bad), "harassment")
      const id = yield* caseOf(msg(bad))
      expect((yield* reports.get(owner.id, id)).earlier.map((e) => e.words)).toEqual(["ann said this"])
      yield* deletion.deleteMine(ann.id, "correct horse")
      const left = yield* reports.get(owner.id, id)
      expect([left.entries, left.earlier]).toMatchObject([[{ reporter: null, reason: "harassment" }], []])

      const emailOf = (p: Person) =>
        Effect.map(sql<{ email: string }>`SELECT email FROM people WHERE id = ${p.id}`, (r) => r[0]!.email)
      const signUp = (email: string) =>
        Effect.flatMap(Admission, (a) => a.signUp({ email, password: "correct horse", displayName: "Again" }))
      const [bens, cats] = [yield* emailOf(ben), yield* emailOf(cat)]
      // Cat owns a Group with somebody in it: signed out for good, nobody asks for a new owner.
      const groups = yield* GroupService
      const { group } = yield* groups.create(cat.id, "Cat's", "general", [])
      const invite = yield* groups.createInvite(cat.id, group.id, 3_600_000, null)
      yield* groups.join(ben.id, invite.code)
      const { channel } = yield* channelOf(cat)
      yield* decisions.sanction(owner.id, cat.id, "ban", null, "Scams")
      yield* deletion.deleteByEmail(cats, "correct horse", "1.2.3.4")
      yield* deletion.eraseAll
      expect(yield* sql`SELECT owner_id FROM groups WHERE id = ${group.id}`).toEqual([{ ownerId: ben.id }])
      expect(yield* sql`SELECT 1 FROM channels WHERE id = ${channel.id}`).toEqual([])
      expect(yield* sql`SELECT 1 FROM parked_channels`).toEqual([])
      expect(yield* Effect.flip(signUp(cats))).toMatchObject({ _tag: "Refused", field: "email" })

      yield* groups.leave(ben.id, group.id).pipe(Effect.ignore)
      yield* sql`UPDATE groups SET owner_id = ${owner.id} WHERE id = ${group.id}`
      yield* decisions.sanction(owner.id, ben.id, "suspend", 7, "Enough")
      yield* deletion.deleteMine(ben.id, "correct horse")
      expect(yield* Effect.flip(signUp(bens.replace("@", "+new@")))).toMatchObject({ _tag: "Refused", field: "email" })
      // The report about him was open: it stays whole, until somebody answers it.
      yield* purgeReports()
      expect((yield* reports.get(owner.id, id)).versions).toMatchObject([{ words: "bad", by: { name: "ben" } }])
      expect(yield* Effect.flip(decide(owner, id, "ban"))).toMatchObject(refusal("report-gone"))
      yield* decide(owner, id, "dismiss")
      yield* purgeReports()
      expect(yield* sql`SELECT 1 FROM report_cases WHERE id = ${id}`).toEqual([])
      // Only that long.
      yield* sql`UPDATE banned_emails SET until = 0 WHERE until IS NOT NULL`
      yield* signUp(bens)
    }),
  )

  it.effect("a profile photo is copied: a new one doesn't take the evidence away", () =>
    Effect.gen(function* () {
      const [owner, ann, ben] = (yield* world("ann", "ben")) as [Person, Person, Person]
      const photos = yield* AccountPhotos
      yield* photos.setMine(ben.id, { contentType: "image/png", data: PNG })
      yield* chat(ann, ben)
      expect((yield* (yield* ReportService).preview(ann.id, { kind: "person", id: ben.id })).item.photo).toBe(true)
      yield* report(ann, { kind: "person", id: ben.id })
      yield* photos.setMine(ben.id, null)
      const { versions } = yield* (yield* ReportService).get(owner.id, yield* caseOf({ kind: "person", id: ben.id }))
      expect(versions[0]!.files).toHaveLength(1)
      expect([yield* opens(owner, versions[0]!.files[0]!.id), yield* opens(ann, versions[0]!.files[0]!.id)]).toEqual([
        true,
        false,
      ])
    }),
  )
})
