import { it } from "@effect/vitest"
import type { GroupId, MemberCursor, Person, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { groupWith, listen, person, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { BanService } from "./BanService.ts"
import { GroupDeletion } from "./GroupDeletion.ts"
import { GroupPeople } from "./GroupPeople.ts"
import { GroupService } from "./GroupService.ts"
import { RoleService } from "./RoleService.ts"

const tag = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => e._tag)

/** `@everyone` of the Group may no longer invite. */
const noInvites = (owner: PersonId, groupId: GroupId) =>
  Effect.gen(function* () {
    const roles = yield* RoleService
    const everyone = (yield* roles.list(owner, groupId)).find((r) => r.everyone)!
    yield* roles.update(owner, everyone.id, {
      permissions: everyone.permissions.filter((p) => p !== "CreateInvites"),
    })
  })

it.layer(TestApp, { timeout: 120_000 })("GroupPeople", (it) => {
  it.effect("adds people: they are in every room, everyone hears of it, and the join room says who added them", () =>
    Effect.gen(function* () {
      const {
        people: [ann, ben],
        group,
        rooms,
      } = yield* groupWith(["ann", "ben"], ["general", "random"])
      const [cy, dan] = [yield* person("cy"), yield* person("dan")]
      const [annSees, cySees] = [yield* listen(ann!.id), yield* listen(cy.id)]
      const done = yield* (yield* GroupPeople).add(ben!.id, group.id, [cy.id, dan.id, cy.id])
      expect(done.added.map((m) => m.memberId as string)).toEqual([cy.id, dan.id])
      expect(done.added[0]).toMatchObject({ role: "member", groupId: group.id })
      expect(done.skipped).toEqual([])
      const view = yield* (yield* GroupService).get(cy.id, group.id)
      expect(view.rooms).toHaveLength(2)
      const notices = yield* (yield* MessageService).list(ann!.id, rooms[0]!.conversationId, null, 10)
      expect(notices.map((m) => [m.kind, JSON.parse(m.body)])).toEqual([
        ["system", { type: "added", actor: ben!.id, member: cy.id }],
        ["system", { type: "added", actor: ben!.id, member: dan.id }],
      ])
      expect(annSees.filter((e) => e._tag === "MemberChanged")).toHaveLength(2)
      expect(cySees.some((e) => e._tag === "HomeRowUpserted" && e.row.type === "group")).toBe(true)
    }),
  )

  it.effect("skips, all alike: who refuses, who blocked me, who is banned, who doesn't exist", () =>
    Effect.gen(function* () {
      const add = (yield* GroupPeople).add
      const {
        people: [ann, ben, bad],
        group,
      } = yield* groupWith(["ann", "ben", "bad"])
      const [shy, foe, ok] = [yield* person("shy"), yield* person("foe"), yield* person("ok")]
      yield* (yield* PrivacySettingsService).set(shy.id, "groupAdds", { base: "contacts", allow: [], deny: [] })
      yield* (yield* BlocksService).add(foe.id, ben!.id)
      yield* (yield* BanService).ban(ann!.id, group.id, bad!.id, null)
      const nobody = "p_nobody" as PersonId
      const done = yield* add(ben!.id, group.id, [shy.id, foe.id, bad!.id, nobody, ok.id])
      expect(done.added.map((m) => m.memberId as string)).toEqual([ok.id])
      expect(done.skipped).toEqual([shy.id, foe.id, bad!.id, nobody])
      // Shy lets their Contacts add them.
      yield* (yield* ContactsService).add(shy.id, ben!.id, undefined)
      expect((yield* add(ben!.id, group.id, [shy.id])).skipped).toEqual([])
      // Who is in the Group already is in neither list, also when they'd refuse now.
      yield* (yield* PrivacySettingsService).set(shy.id, "groupAdds", { base: "nobody", allow: [], deny: [] })
      expect(yield* add(ben!.id, group.id, [shy.id, ok.id, ben!.id])).toEqual({ added: [], skipped: [] })
    }),
  )

  it.effect(
    "who left by themselves isn't added back; they return by an invite link. Who was removed can be added",
    () =>
      Effect.gen(function* () {
        const add = (yield* GroupPeople).add
        const groups = yield* GroupService
        const {
          people: [ann, ben, cy],
          group,
        } = yield* groupWith(["ann", "ben", "cy"])
        const added = (who: Person) =>
          add(ann!.id, group.id, [who.id]).pipe(Effect.map((d) => [d.added.length, d.skipped.length]))
        yield* groups.leave(ben!.id, group.id)
        yield* groups.removeMember(ann!.id, group.id, cy!.id as never)
        expect(yield* added(cy!)).toEqual([1, 0])
        expect(yield* added(ben!)).toEqual([0, 1])
        expect(yield* added(ben!)).toEqual([0, 1])
        yield* groups.join(ben!.id, (yield* groups.createInvite(ann!.id, group.id, 3_600_000, null)).code)
        // Coming back took it away: removed now, they can be added.
        yield* groups.removeMember(ann!.id, group.id, ben!.id as never)
        expect(yield* added(ben!)).toEqual([1, 0])
        // Another Group has nothing to do with it.
        yield* groups.leave(ben!.id, group.id)
        const other = yield* groups.create(ann!.id, "Other", "general", [ben!.id])
        expect(other.skipped).toEqual([])
      }),
  )

  it.effect("who added a member is kept: on create, on adding, for a Bot; nobody for the owner and by a link", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const { owner, bot } = yield* botWorld()
      const [ben, cy, dan] = [yield* person("ben"), yield* person("cy"), yield* person("dan")]
      const { group } = yield* groups.create(owner.id, "Team", "general", [ben.id])
      yield* (yield* GroupPeople).add(ben.id, group.id, [cy.id])
      yield* groups.join(dan.id, (yield* groups.createInvite(owner.id, group.id, 3_600_000, null)).code)
      yield* groups.addBot(owner.id, group.id, bot.id)
      const kept = Effect.map(
        sql<{ memberId: string; addedBy: string | null }>`
          SELECT member_id, added_by FROM group_members WHERE group_id = ${group.id}`,
        (rows) => Object.fromEntries(rows.map((m) => [m.memberId, m.addedBy])),
      )
      const all = { [owner.id]: null, [ben.id]: owner.id, [cy.id]: ben.id, [dan.id]: null, [bot.id]: owner.id }
      expect(yield* kept).toEqual(all)
      const deletion = yield* GroupDeletion
      yield* deletion.remove(owner.id, group.id)
      yield* deletion.restore(owner.id, group.id)
      expect(yield* kept).toEqual(all)
    }),
  )

  it.effect("deny: an outsider, and a member who may not invite", () =>
    Effect.gen(function* () {
      const add = (yield* GroupPeople).add
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const [eve, cy] = [yield* person("eve"), yield* person("cy")]
      expect(yield* tag(add(eve.id, group.id, [cy.id]))).toBe("Forbidden")
      expect(yield* tag(add(eve.id, group.id, [eve.id]))).toBe("Forbidden")
      yield* noInvites(ann!.id, group.id)
      expect(yield* tag(add(ben!.id, group.id, [cy.id]))).toBe("Forbidden")
      expect(yield* tag(add(ann!.id, "g_none" as GroupId, [cy.id]))).toBe("NotFound")
    }),
  )

  it.effect("members come in pages, each once, also those who joined in the same millisecond", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const page = (yield* GroupPeople).page
      const { people, group } = yield* groupWith(["ann", "ben", "cy", "dan", "eli"])
      yield* sql`UPDATE group_members SET joined_at = 5 WHERE group_id = ${group.id} AND role <> 'owner'`
      yield* sql`UPDATE group_members SET joined_at = 1 WHERE group_id = ${group.id} AND role = 'owner'`
      const seen: Array<string> = []
      let after: MemberCursor | null = null
      for (let i = 0; i < 3; i++) {
        const p: Effect.Success<ReturnType<typeof page>> = yield* page(people[1]!.id, group.id, "", after, 2)
        expect(p.total).toBe(5)
        expect(p.profiles.people.map((x) => x.person.id as string).sort()).toEqual(
          p.members.map((m) => m.memberId as string).sort(),
        )
        seen.push(...p.members.map((m) => m.memberId))
        after = p.next
      }
      expect(after).toBeNull()
      expect(seen[0]).toBe(people[0]!.id)
      expect([...seen].sort()).toEqual(people.map((p) => p.id as string).sort())
    }),
  )

  it.effect("search: names, handles and my own name for a Contact; `%` is a letter; not for outsiders", () =>
    Effect.gen(function* () {
      const page = (yield* GroupPeople).page
      const { people, group } = yield* groupWith(["Annabel", "Ben", "Hannah"])
      const [ann, ben, hannah] = people as [Person, Person, Person]
      const find = (me: Person, query: string) =>
        Effect.map(page(me.id, group.id, query, null, 10), (p) => [p.members.map((m) => m.memberId as string), p.total])
      expect(yield* find(ben, "ANNA")).toEqual([[ann.id, hannah.id], 2])
      expect(yield* find(ann, `@${ben.handle}`)).toEqual([[ben.id], 1])
      expect(yield* find(ann, "%")).toEqual([[], 0])
      yield* (yield* ContactsService).add(ann.id, ben.id, "Coach")
      expect(yield* find(ann, "coach")).toEqual([[ben.id], 1])
      expect(yield* find(hannah, "coach")).toEqual([[], 0])
      const eve = yield* person("eve")
      expect(yield* tag(page(eve.id, group.id, "", null, 10))).toBe("Forbidden")
    }),
  )
})
