import { it } from "@effect/vitest"
import { DELETED_GROUP_MS, type GroupId, type LiveEvent, type Person, WORKSPACE_RULES } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { turnStates, until, waitFor } from "../../test/bots.ts"
import {
  eventually,
  freshDatabaseUrl,
  groupWith,
  listen,
  makeAdmin,
  person,
  send,
  testAppOn,
} from "../../test/support.ts"
import { botOf, companyApp, hired, inside, mainGroup, otherGroup, socketOf, tag } from "../../test/workspace.ts"
import { Admission } from "../auth/Admission.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { BanService } from "../groups/BanService.ts"
import { GroupDeletion } from "../groups/GroupDeletion.ts"
import { GroupPeople } from "../groups/GroupPeople.ts"
import { purgeGroups } from "../groups/GroupPurger.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { asMember, now } from "../util.ts"
import { Workspace } from "./Workspace.ts"

const HOUR = 3_600_000

const ownerOf = (groupId: GroupId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return (yield* sql<{ ownerId: string }>`SELECT owner_id FROM groups WHERE id = ${groupId}`)[0]?.ownerId ?? null
  })
const isDeleted = (groupId: GroupId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return (yield* sql`SELECT 1 FROM deleted_groups WHERE deleted_group_id = ${groupId}`).length > 0
  })
/** They come back to the company with a new invite. */
const rehire = (who: Person) =>
  Effect.gen(function* () {
    const { boss, home } = yield* mainGroup
    const groups = yield* GroupService
    yield* groups.join(who.id, (yield* groups.createInvite(boss, home, HOUR, null)).code)
  })

it.layer(companyApp(), { timeout: 180_000 })("a workspace with other Groups", (it) => {
  it.effect("people leave another Group by themselves, never the main one, and come back with a link", () =>
    Effect.gen(function* () {
      const { home } = yield* mainGroup
      const [ann, ben] = yield* hired("ann", "ben")
      const club = yield* otherGroup("Club", ann!, ben!)
      const groups = yield* GroupService
      expect(yield* Effect.flip(groups.leave(ben!.id, home))).toMatchObject({
        _tag: "Forbidden",
        message: "Ask an admin to remove you",
      })
      expect(yield* tag(groups.leave(ann!.id, club.id))).toBe("Invalid")
      yield* groups.leave(ben!.id, club.id)
      expect(yield* inside(club.id)).toEqual(new Set([ann!.id]))
      expect((yield* inside(home)).has(ben!.id)).toBe(true)
      expect((yield* (yield* GroupPeople).add(ann!.id, club.id, [ben!.id])).skipped).toEqual([ben!.id])
      yield* groups.join(ben!.id, (yield* groups.createInvite(ann!.id, club.id, HOUR, null)).code)
      expect((yield* inside(club.id)).has(ben!.id)).toBe(true)
    }),
  )

  for (const how of ["removed", "banned"] as const)
    it.effect(`${how} from the company: out of every Group at once, and what they owned finds its next owner`, () =>
      Effect.gen(function* () {
        const { boss, home } = yield* mainGroup
        const [ben, first, second, high] = yield* hired("ben", "first", "second", "high")
        const groups = yield* GroupService
        const sql = yield* SqlClient.SqlClient
        const joined = yield* otherGroup("Joined", first!, ben!)
        const byRole = yield* otherGroup("By role", ben!, first!, high!)
        yield* makeAdmin(byRole.id, high!.id)
        const byDate = yield* otherGroup("By date", ben!, second!, first!)
        const alone = yield* otherGroup("Alone", ben!)
        const untouched = yield* otherGroup("Untouched", first!, second!)
        // A Bot of someone else's joined first of all, and never owns a Group.
        const { bot: firstBot } = yield* botOf(first!)
        yield* groups.addBot(first!.id, byDate.id, firstBot.id)
        yield* sql`UPDATE group_members SET joined_at = 1 WHERE member_id = ${firstBot.id}`
        const { bot: roaming } = yield* botOf(ben!)
        yield* groups.addBot(ben!.id, joined.id, roaming.id)
        const { bot: desk } = yield* botOf(ben!, byDate.id)
        const { bot: solo } = yield* botOf(ben!, alone.id)
        const links = yield* Effect.forEach([joined, byRole, byDate, alone], (g) =>
          Effect.map(groups.createInvite(g === joined ? first!.id : ben!.id, g.id, HOUR, null), (i) => i.code),
        )
        const kept = (yield* groups.createInvite(first!.id, untouched.id, HOUR, null)).code
        const seen = yield* listen(first!.id)

        const settle =
          how === "removed"
            ? yield* groups.removeMember(boss, home, asMember(ben!.id))
            : yield* (yield* BanService).ban(boss, home, ben!.id, null)
        // The callers stop the turns of these: every Group's Bots are in it.
        expect(new Set(settle)).toEqual(new Set([roaming.id, desk.id, solo.id]))

        for (const g of [joined, byRole, byDate, alone]) {
          const left = yield* inside(g.id)
          for (const id of [ben!.id, roaming.id, desk.id, solo.id]) expect(left.has(id)).toBe(false)
        }
        expect(
          yield* sql`SELECT 1 FROM participants WHERE member_id = ${ben!.id} AND conversation_id IN (${joined.conversationId}, ${byRole.conversationId})`,
        ).toEqual([])
        expect(yield* ownerOf(joined.id)).toBe(first!.id)
        expect(yield* ownerOf(byRole.id)).toBe(high!.id)
        expect(yield* ownerOf(byDate.id)).toBe(second!.id)
        expect(
          yield* sql`SELECT role FROM group_members WHERE group_id = ${byDate.id} AND member_id = ${second!.id}`,
        ).toEqual([{ role: "owner" }])
        expect([yield* isDeleted(alone.id), yield* isDeleted(byDate.id)]).toEqual([true, false])
        for (const code of links) expect(yield* tag(groups.join(second!.id, code))).toBe("NotFound")
        expect((yield* groups.previewInvite(kept)).group.id).toBe(untouched.id)

        // First, who is in three of them, hears of each as of a normal removal and hand-over.
        const about = (e: LiveEvent) =>
          e._tag === "MemberChanged" && e.removed
            ? `gone ${e.member.groupId} ${e.member.memberId}`
            : e._tag === "GroupChanged"
              ? `owner ${e.group.id} ${e.group.ownerId}`
              : e._tag === "MessageUpserted" && e.message.kind === "system"
                ? `notice ${e.message.conversationId}`
                : ""
        const wanted = [
          ...[home, joined.id, byRole.id, byDate.id].map((g) => `gone ${g} ${ben!.id}`),
          `gone ${joined.id} ${roaming.id}`,
          `owner ${byRole.id} ${high!.id}`,
          `owner ${byDate.id} ${second!.id}`,
          ...[joined, byRole, byDate].map((g) => `notice ${g.conversationId}`),
        ]
        const heard = yield* eventually(
          Effect.sync(() => seen.map(about)),
          (all) => wanted.every((x) => all.includes(x)),
        )
        expect(heard).toEqual(expect.arrayContaining(wanted))

        // Nobody brings back the Group nobody was left in, not even they themselves; the job removes it in time.
        const deletion = yield* GroupDeletion
        if (how === "removed") yield* rehire(ben!)
        expect(yield* deletion.list(ben!.id)).toEqual([])
        expect(yield* tag(deletion.restore(ben!.id, alone.id))).toBe("NotFound")
        expect((yield* inside(joined.id)).has(ben!.id)).toBe(false)
        yield* purgeGroups()
        expect(yield* ownerOf(alone.id)).toBe(ben!.id)
        yield* sql`UPDATE deleted_groups SET deleted_at = ${(yield* now) - DELETED_GROUP_MS} WHERE deleted_group_id = ${alone.id}`
        yield* purgeGroups()
        expect(yield* ownerOf(alone.id)).toBeNull()
        expect(yield* ownerOf(home)).toBe(boss)
      }),
    )

  it.effect("a removal that fails, or that isn't allowed, takes nobody out of anything", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, ben] = yield* hired("ann", "ben")
      const club = yield* otherGroup("Club", ben!, ann!)
      const groups = yield* GroupService
      expect((yield* Effect.exit(groups.evict(home, ben!.id, Effect.die("no"))))._tag).toBe("Failure")
      expect(yield* tag(groups.removeMember(ann!.id, home, asMember(ben!.id)))).toBe("Forbidden")
      // The company's owner stays.
      expect(yield* tag(groups.removeMember(boss, home, asMember(boss)))).toBe("Invalid")
      expect([yield* ownerOf(club.id), (yield* inside(club.id)).size]).toEqual([ben!.id, 2])
      expect((yield* inside(home)).has(ben!.id)).toBe(true)
      // Out of another Group only: still in the company.
      yield* groups.removeMember(ben!.id, club.id, asMember(ann!.id))
      expect((yield* inside(home)).has(ann!.id)).toBe(true)
    }),
  )

  it.effect("a Bot at work in a Group of theirs stops as they are removed", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, ben] = yield* hired("ann", "ben")
      const club = yield* otherGroup("Club", ann!, ben!)
      const { bot, fake } = yield* botOf(ben!, club.id)
      yield* send(ben!.id, club.conversationId, `@${bot.handle} dig in`)
      yield* until(fake.starts, (s) => s.length === 1)
      yield* (yield* socketOf(boss))["groups.removeMember"]({ groupId: home, memberId: asMember(ben!.id) })
      yield* until(
        () => fake.commands.map((c) => c._tag),
        (tags) => tags.includes("Stop"),
      )
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "" }) as never)
      yield* waitFor(turnStates(bot.id), (t) => !["queued", "starting", "running"].includes(t[0]!))
    }),
  )

  it.effect("a deleted Group comes back without who left the company, and not at all once its owner did", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, ben, cy] = yield* hired("ann", "ben", "cy")
      const groups = yield* GroupService
      const deletion = yield* GroupDeletion
      const sql = yield* SqlClient.SqlClient
      const club = yield* otherGroup("Club", ann!, ben!, cy!)
      const { bot } = yield* botOf(ben!)
      yield* groups.addBot(ben!.id, club.id, bot.id)
      const link = (yield* groups.createInvite(ann!.id, club.id, HOUR, null)).code
      const theirs = yield* otherGroup("Theirs", ben!, cy!)
      yield* deletion.remove(ann!.id, club.id)
      yield* deletion.remove(ben!.id, theirs.id)
      expect((yield* deletion.list(ben!.id)).map((d) => d.group.id)).toEqual([theirs.id])
      yield* groups.removeMember(boss, home, asMember(ben!.id))
      yield* rehire(ben!)
      // Someone who went missing before their Groups were cleaned up with them.
      yield* sql`DELETE FROM group_members WHERE group_id = ${home} AND member_id = ${cy!.id}`

      yield* deletion.restore(ann!.id, club.id)
      expect(yield* inside(club.id)).toEqual(new Set([ann!.id]))
      expect(
        (yield* sql<{
          id: string
        }>`SELECT member_id AS id FROM participants WHERE conversation_id = ${club.conversationId}`).map((r) => r.id),
      ).toEqual([ann!.id])
      expect(yield* tag(groups.join(ben!.id, link))).toBe("NotFound")
      expect(yield* deletion.list(ben!.id)).toEqual([])
      for (const who of [ben!, boss, ann!])
        expect(yield* tag(deletion.restore(typeof who === "string" ? who : who.id, theirs.id))).toBe("NotFound")
    }),
  )

  it.effect("removals at the same time don't wait for each other in a circle, and joins never slip in", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const groups = yield* GroupService
      const people = yield* hired("a", "b", "c", "d", "e", "f")
      const [stays] = yield* hired("stays")
      // Everyone owns a Group with all the others in it.
      const all = yield* Effect.forEach(people, (p) =>
        otherGroup(p.displayName, p, stays!, ...people.filter((q) => q !== p)),
      )
      const late = yield* otherGroup("Late", stays!)
      const link = (yield* groups.createInvite(stays!.id, late.id, HOUR, null)).code
      yield* Effect.all(
        [
          ...people.map((p) => groups.removeMember(boss, home, asMember(p.id))),
          ...people.map((p) => groups.join(p.id, link).pipe(Effect.ignore)),
          ...people.map((p) => groups.create(stays!.id, "New", "general", [p.id]).pipe(Effect.ignore)),
          ...people.map((p) => groups.leave(p.id, all[0]!.id).pipe(Effect.ignore)),
        ],
        { concurrency: "unbounded" },
      )
      const sql = yield* SqlClient.SqlClient
      expect(
        yield* sql`SELECT group_id FROM group_members WHERE ${sql.in(
          "member_id",
          people.map((p) => p.id),
        )}`,
      ).toEqual([])
      for (const g of all) expect(yield* ownerOf(g.id)).toBe(stays!.id)
    }),
  )

  it.effect("nobody from outside gets into another Group: no invite, no adding, no making one with them", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, former, banned] = yield* hired("ann", "former", "banned")
      const outsider = yield* person("outsider")
      const groups = yield* GroupService
      const admission = yield* Admission
      const sql = yield* SqlClient.SqlClient
      yield* groups.removeMember(boss, home, asMember(former!.id))
      yield* (yield* BanService).ban(boss, home, banned!.id, null)
      const club = yield* otherGroup("Club", ann!)
      const code = (yield* groups.createInvite(ann!.id, club.id, HOUR, null)).code
      for (const who of [outsider, former!, banned!]) {
        expect(yield* tag(groups.join(who.id, code))).toBe("Forbidden")
        expect(yield* (yield* GroupPeople).add(ann!.id, club.id, [who.id])).toEqual({ added: [], skipped: [who.id] })
        expect(yield* tag(groups.create(ann!.id, "With them", "general", [who.id]))).toBe("NotFound")
        expect(yield* tag(groups.create(who.id, "Theirs", "general", []))).toBe("Forbidden")
        const mine = { email: `${who.handle}@test.dev`, password: "correct horse" }
        expect(yield* tag(admission.signIn({ ...mine, inviteCode: code }))).toBe("Refused")
      }
      const email = "stranger@else.test"
      const refused = yield* Effect.flip(
        admission.signUp({ email, password: "correct horse", displayName: "Stranger", inviteCode: code }),
      )
      expect(refused).toMatchObject({
        _tag: "Refused",
        field: "inviteCode",
        message: "This invite is only for people in the company. Ask an admin for an invite link.",
      })
      expect(yield* sql`SELECT 1 FROM people WHERE email = ${email}`).toEqual([])
      expect(yield* sql`SELECT uses FROM invites WHERE code = ${code}`).toEqual([{ uses: 0 }])
      expect(yield* inside(club.id)).toEqual(new Set([ann!.id]))
    }),
  )
})

it.layer(companyApp({ createGroups: "off" }), { timeout: 120_000 })("a workspace that hides its other Groups", (it) => {
  it.effect("whoever leaves the company leaves those too, and nobody hears of them", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, ben] = yield* hired("ann", "ben")
      const sql = yield* SqlClient.SqlClient
      const groups = yield* GroupService
      // Written past `groups.create`, as from before the workspace.
      const old = "g_hidden" as GroupId
      yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${old}, 'Old', ${ben!.id}, 1)`
      for (const p of [ann!, ben!])
        yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${old}, ${p.id}, 'member', 1)`
      expect(yield* tag(groups.leave(ann!.id, old))).toBe("NotFound")
      const seen = yield* listen(ann!.id)
      yield* groups.removeMember(boss, home, asMember(ben!.id))
      expect(yield* inside(old)).toEqual(new Set([ann!.id]))
      expect(yield* ownerOf(old)).toBe(ann!.id)
      yield* eventually(
        Effect.sync(() => seen.length),
        (n) => n > 0,
      )
      expect(JSON.stringify(seen)).not.toContain(old)
      expect(yield* (yield* GroupDeletion).list(ann!.id)).toEqual([])
    }),
  )

  it.effect("a hidden Group with nobody else in it is kept as it is", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ben] = yield* hired("ben")
      const sql = yield* SqlClient.SqlClient
      const old = "g_alone" as GroupId
      yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${old}, 'Old', ${ben!.id}, 1)`
      yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${old}, ${ben!.id}, 'owner', 1)`
      yield* (yield* GroupService).removeMember(boss, home, asMember(ben!.id))
      expect(yield* isDeleted(old)).toBe(false)
      expect(yield* inside(old)).toEqual(new Set([ben!.id]))
      expect(yield* ownerOf(old)).toBe(ben!.id)
    }),
  )
})

it.effect(
  "NAWAH_HOME_GROUP is needed only while no main Group is saved, however many others there are",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDatabaseUrl
      const start = (homeGroupId: GroupId | null) =>
        Workspace.pipe(
          Effect.flatMap((w) => w.homeGroupId),
          Effect.provide(
            Layer.fresh(
              testAppOn(url, PhotoStore.layerMemory, {
                owner: { ...OPEN_SETTINGS, rules: { ...WORKSPACE_RULES, createGroups: "everyone" }, homeGroupId },
              }),
            ),
          ),
        )
      const [one] = yield* Effect.all([groupWith(["ann"]), groupWith(["ben"])]).pipe(
        Effect.provide(testAppOn(url, PhotoStore.layerMemory)),
        Effect.scoped,
      )
      expect(String(yield* Effect.flip(start(null)))).toContain("Set NAWAH_HOME_GROUP")
      expect(yield* start(one!.group.id)).toBe(one!.group.id)
      expect(yield* start(null)).toBe(one!.group.id)
    }).pipe(Effect.scoped),
  120_000,
)
