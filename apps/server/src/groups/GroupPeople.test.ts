import { it } from "@effect/vitest"
import type { GroupId, MemberCursor, Person, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { groupWith, listen, person, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { BanService } from "./BanService.ts"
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
