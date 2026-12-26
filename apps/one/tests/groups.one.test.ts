import { expect, test } from "one/test"
import { DAY, usable } from "../src/features/group/inviteRule.ts"
import { memberItems, pageItems } from "../src/features/group/memberList.ts"

const link = (code: string, o: object = {}) =>
  ({ code, createdBy: "p_me", expiresAt: 5 * DAY, maxUses: null, uses: 0, ...o }) as never

test("a link of mine that still works for a while is used again", () => {
  expect(usable([link("a")], "p_me", 0)?.code).toBe("a")
  expect(
    usable([link("a", { createdBy: "p_1" }), link("b", { maxUses: 1 }), link("c", { expiresAt: DAY / 2 })], "p_me", 0),
  ).toBe(undefined)
})

const person = (id: string, presence = "online") =>
  ({
    person: { id, displayName: id.slice(2), handle: id.slice(2), contact: null },
    status: { presence, dnd: false },
  }) as never
const member = (memberId: string, role = "member", roleIds: ReadonlyArray<string> = []) =>
  ({ memberId, role, roleIds }) as never
const store = { presence: {} } as never
const people = [person("p_zoe"), person("p_ann", "offline"), person("p_bob"), person("p_cat"), person("p_gone")]
const members = [member("p_zoe", "owner"), member("p_ann", "admin"), member("p_bob", "member", ["r1"]), member("p_cat")]
const said = (items: ReturnType<typeof memberItems>) =>
  items.map((x) => (x.kind === "head" ? `${x.title ?? x.role?.name} ${x.count}` : x.m.name))

test("the owner and admins come first wherever they are; who left is not there", () => {
  const roles = [{ id: "r1", name: "Designers", hoist: true, everyone: false, position: 1 }] as never
  expect(said(memberItems(store, { people, bots: [] }, members, roles))).toEqual([
    "owner 1",
    "zoe",
    "admins 1",
    "ann",
    "Designers 1",
    "bob",
    "online 1",
    "cat",
  ])
  expect(said(memberItems(store, { people, bots: [] }, members, roles, "@CA"))).toEqual(["online 1", "cat"])
})

test("a large Group keeps the server's order under one heading, with the count of all of them", () => {
  expect(said(pageItems(store, { people, bots: [] }, members, ["p_cat", "p_zoe"], 1248))).toEqual([
    "members 1248",
    "cat",
    "zoe",
  ])
  expect(pageItems(store, { people: [], bots: [] }, members, [], 0)).toEqual([])
})
