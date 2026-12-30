// What the admins of a fake workspace may do with its other Groups (specs/workspace-groups/SPEC.md §2): `server.groups`
// and the calls beside it. HR is a Group I'm not in.
import type { CompanyGroup, Group, Person } from "@nawah/contracts"
import { FakeError, type FakeDb } from "./db.ts"

export class FakeCompany {
  private hr: { group: Group; people: ReadonlyArray<string> } | null

  constructor(private readonly db: FakeDb) {
    const people = [...db.people.keys()].filter((p) => p !== db.meId).slice(0, 3)
    const [any] = db.groups.values()
    this.hr =
      any && people[0]
        ? { group: { ...any, id: "g_hr" as Group["id"], name: "HR", ownerId: people[0] as Group["ownerId"] }, people }
        : null
  }

  private mayManage(groupId?: string) {
    const me = this.db.myServer()
    if (me.homeGroupId === null || !me.admin) throw new FakeError("Forbidden", "Only the company's admins can do this")
    if (groupId === me.homeGroupId) throw new FakeError("Forbidden", "Everyone in the company is in this Group")
  }

  private peopleIn(groupId: string): ReadonlyArray<string> {
    if (this.hr && groupId === this.hr.group.id) return this.hr.people
    if (!this.db.groups.has(groupId)) throw new FakeError("NotFound", "group")
    return this.db.members.filter((m) => m.groupId === groupId && m.memberId.startsWith("p_")).map((m) => m.memberId)
  }

  private groupOf(group: Group): CompanyGroup {
    return { group, owner: this.db.people.get(group.ownerId)!, people: this.peopleIn(group.id).length }
  }

  list(): Array<CompanyGroup> {
    this.mayManage()
    if (this.db.serverRules.createGroups === "off") return []
    const home = this.db.myServer().homeGroupId
    return [...this.db.groups.values(), ...(this.hr ? [this.hr.group] : [])]
      .filter((g) => g.id !== home)
      .map((g) => this.groupOf(g))
      .sort((a, b) => a.group.name.localeCompare(b.group.name))
  }

  people(groupId: string): Array<Person> {
    this.mayManage(groupId)
    return this.peopleIn(groupId)
      .map((p) => this.db.people.get(p)!)
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
  }

  setOwner(groupId: string, personId: string): CompanyGroup {
    this.mayManage(groupId)
    if (!this.peopleIn(groupId).includes(personId)) throw new FakeError("NotFound", "member")
    const ownerId = personId as Group["ownerId"]
    if (this.hr && groupId === this.hr.group.id) {
      this.hr = { ...this.hr, group: { ...this.hr.group, ownerId } }
      return this.groupOf(this.hr.group)
    }
    return this.groupOf(this.db.roleBook.handOver(groupId, personId))
  }

  remove(groupId: string) {
    this.mayManage(groupId)
    this.peopleIn(groupId)
    if (this.hr && groupId === this.hr.group.id) this.hr = null
    else this.db.groupLife.park(groupId)
  }
}
