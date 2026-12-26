import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { AddedPeople, InviteCard, InviteList, MemberPage } from "./groupLife.ts"

const card = Schema.decodeUnknownSync(InviteCard)

describe("answers without the keys a server may leave out", () => {
  it("AddedPeople: nobody was skipped", () => {
    expect(Schema.decodeUnknownSync(AddedPeople)({ added: [] })).toEqual({ added: [], skipped: [] })
  })

  it("InviteList: no people, no next page", () => {
    expect(Schema.decodeUnknownSync(InviteList)({ invites: [] })).toEqual({ invites: [], people: [], next: null })
  })

  it("MemberPage: no total, no next page", () => {
    const page = Schema.decodeUnknownSync(MemberPage)({ members: [], profiles: { people: [], bots: [] } })
    expect(page).toMatchObject({ members: [], total: 0, next: null })
  })

  it("InviteCard: no photos, nobody named", () => {
    expect(card({ _tag: "Works", group: { name: "Team", memberCount: 2 }, expiresAt: 1 })).toEqual({
      _tag: "Works",
      group: { name: "Team", photo: null, memberCount: 2 },
      invitedBy: null,
      expiresAt: 1,
    })
    expect(
      card({
        _tag: "Works",
        group: { name: "Team", memberCount: 2 },
        invitedBy: { name: "Ann", avatarColor: "red" },
        expiresAt: 1,
      }),
    ).toMatchObject({ invitedBy: { name: "Ann", photo: null } })
  })
})

it("a dead InviteCard carries why, and drops anything else", () => {
  expect(card({ _tag: "Dead", why: "stopped", group: { name: "Secret" } })).toEqual({ _tag: "Dead", why: "stopped" })
})
