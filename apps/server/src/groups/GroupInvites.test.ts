import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import { InviteCard, type GroupId, type InviteCursor, type PersonId } from "@nawah/contracts"
import { ConfigProvider, Effect, Layer, Schema } from "effect"
import { HttpRouter } from "effect/http"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { baseUrl } from "../../test/httpServer.ts"
import { groupWith, makeAdmin, person, TestApp } from "../../test/support.ts"
import { PageMetas } from "../links/PageMetas.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { GroupDeletion } from "./GroupDeletion.ts"
import { GroupInvites } from "./GroupInvites.ts"
import { GroupService } from "./GroupService.ts"
import { INVITE_LIMIT, InviteRoutes } from "./inviteRoutes.ts"
import { RoleService } from "./RoleService.ts"

const HOUR = 3_600_000
const PNG = {
  contentType: "image/png",
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
} as const

const tag = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => e._tag)

const App = HttpRouter.serve(
  InviteRoutes.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ PUBLIC_URL: "https://nawah.test" }))),
  ),
).pipe(Layer.provideMerge(BunHttpServer.layer({ port: 0 })), Layer.provideMerge(TestApp))

const ask = (path: string) =>
  Effect.gen(function* () {
    const url = yield* baseUrl
    return yield* Effect.promise(() => fetch(`${url}${path}`))
  })
/** The page of a link as anyone gets it, and the exact JSON. */
const card = (code: string) =>
  Effect.gen(function* () {
    const res = yield* ask(`/api/invite?code=${encodeURIComponent(code)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const text = yield* Effect.promise(() => res.text())
    return { text, card: Schema.decodeUnknownSync(InviteCard)(JSON.parse(text)) }
  })

const world = Effect.gen(function* () {
  const w = yield* groupWith(["ann", "ben", "cy"])
  const groups = yield* GroupService
  const invite = (by: PersonId, uses: number | null = null, ms = HOUR) => groups.createInvite(by, w.group.id, ms, uses)
  const [ann, ben, cy] = w.people
  // The links `groupWith` made.
  yield* (yield* SqlClient.SqlClient)`DELETE FROM invites WHERE group_id = ${w.group.id}`
  return { ...w, groups, invite, ann: ann!, ben: ben!, cy: cy!, invites: yield* GroupInvites }
})

it.layer(App, { timeout: 120_000 })("invite links", (it) => {
  it.effect(
    "the list: an admin sees every link that works, a member their own; with who made them and who joined",
    () =>
      Effect.gen(function* () {
        const w = yield* world
        const mine = yield* w.invite(w.ben.id, 5, 3 * HOUR)
        const anns = yield* w.invite(w.ann.id, null, 2 * HOUR)
        const once = yield* w.invite(w.ann.id, 1)
        yield* w.groups.join((yield* person("dan")).id, mine.code)
        yield* w.groups.join((yield* person("eli")).id, once.code)
        const all = yield* w.invites.list(w.ann.id, w.group.id, null, 10)
        expect(all.invites).toEqual([{ ...mine, uses: 1 }, anns])
        expect(all.people.map((p) => p.person.id).sort()).toEqual([w.ann.id, w.ben.id].sort())
        expect(all.next).toBeNull()
        expect((yield* w.invites.list(w.ben.id, w.group.id, null, 10)).invites.map((i) => i.code)).toEqual([mine.code])
        expect((yield* w.invites.list(w.cy.id, w.group.id, null, 10)).invites).toEqual([])
        yield* makeAdmin(w.group.id, w.cy.id)
        expect((yield* w.invites.list(w.cy.id, w.group.id, null, 10)).invites).toHaveLength(2)
        yield* TestClock.adjust(2 * HOUR)
        expect((yield* w.invites.list(w.ann.id, w.group.id, null, 10)).invites.map((i) => i.code)).toEqual([mine.code])
      }),
  )

  it.effect("the list comes in pages, each link once, also those that end together", () =>
    Effect.gen(function* () {
      const w = yield* world
      const made = yield* Effect.forEach([1, 2, 3, 4, 5], () => w.invite(w.ann.id))
      const seen: Array<string> = []
      let after: InviteCursor | null = null
      for (let i = 0; i < 3; i++) {
        const p: Effect.Success<ReturnType<typeof w.invites.list>> = yield* w.invites.list(
          w.ann.id,
          w.group.id,
          after,
          2,
        )
        seen.push(...p.invites.map((x) => x.code))
        after = p.next
      }
      expect(after).toBeNull()
      expect([...seen].sort()).toEqual(made.map((x) => x.code).sort())
    }),
  )

  it.effect("stopping is immediate: no join, no preview, no card; the link leaves the list", () =>
    Effect.gen(function* () {
      const w = yield* world
      const link = yield* w.invite(w.ben.id)
      yield* w.invites.stop(w.ben.id, w.group.id, link.code)
      const eve = yield* person("eve")
      expect(yield* Effect.flip(w.groups.join(eve.id, link.code))).toMatchObject({
        _tag: "Invalid",
        message: "This invite was stopped",
      })
      expect(yield* tag(w.groups.previewInvite(link.code))).toBe("Invalid")
      expect(yield* (yield* PageMetas).card(`/join/${link.code}`)).toBeNull()
      expect((yield* w.invites.list(w.ann.id, w.group.id, null, 10)).invites).toEqual([])
      expect(yield* tag(w.invites.stop(w.ben.id, w.group.id, link.code))).toBe("NotFound")
    }),
  )

  it.effect(
    "deny: someone else's link reads as missing, whichever Group is named; outsiders and who may not invite",
    () =>
      Effect.gen(function* () {
        const w = yield* world
        const other = yield* world
        const link = yield* w.invite(w.ann.id)
        const own = yield* w.invite(w.ben.id)
        expect(yield* tag(w.invites.stop(w.ben.id, w.group.id, link.code))).toBe("NotFound")
        // An admin of another Group can't reach it through theirs.
        expect(yield* tag(w.invites.stop(other.ann.id, other.group.id, link.code))).toBe("NotFound")
        expect(yield* tag(w.invites.stop(other.ann.id, w.group.id, link.code))).toBe("Forbidden")
        expect(yield* tag(w.invites.list(other.ann.id, w.group.id, null, 10))).toBe("Forbidden")
        expect(yield* tag(w.invites.list(w.ann.id, "g_none" as GroupId, null, 10))).toBe("NotFound")
        const roles = yield* RoleService
        const everyone = (yield* roles.list(w.ann.id, w.group.id)).find((r) => r.everyone)!
        yield* roles.update(w.ann.id, everyone.id, {
          permissions: everyone.permissions.filter((p) => p !== "CreateInvites"),
        })
        expect(yield* tag(w.invites.list(w.ben.id, w.group.id, null, 10))).toBe("Forbidden")
        expect(yield* tag(w.invites.stop(w.ben.id, w.group.id, own.code))).toBe("Forbidden")
        yield* w.invites.stop(w.ann.id, w.group.id, own.code)
        expect((yield* card(link.code)).card._tag).toBe("Works")
      }),
  )

  it.effect("signed out: the Group and who invited, with photos that open while the link works", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* w.groups.setPhoto(w.ann.id, w.group.id, PNG)
      yield* (yield* AccountPhotos).setMine(w.ben.id, PNG)
      const link = yield* w.invite(w.ben.id)
      const { card: page, text } = yield* card(link.code)
      if (page._tag !== "Works") throw new Error("dead")
      expect(page).toMatchObject({
        group: { name: "Team", memberCount: 3 },
        invitedBy: { name: "ben" },
        expiresAt: link.expiresAt,
      })
      // No ids and no handle.
      for (const secret of [w.group.id, w.ben.id, w.ben.handle]) expect(text).not.toContain(secret)
      const photos = [page.group.photo!, page.invitedBy!.photo!].map((u) => {
        expect(u.startsWith("https://nawah.test/api/invite/photo?")).toBe(true)
        return u.replace("https://nawah.test", "")
      })
      for (const p of photos) {
        const res = yield* ask(p)
        expect([res.status, res.headers.get("content-type")]).toEqual([200, "image/png"])
      }
      // Ben hides the photo from some: a signed-out visitor may be one of them.
      const privacy = yield* PrivacySettingsService
      for (const rule of [
        { base: "contacts", allow: [], deny: [] },
        { base: "nobody", allow: [], deny: [] },
        { base: "everybody", allow: [], deny: [w.cy.id] },
      ] as const) {
        yield* privacy.set(w.ben.id, "photo", rule)
        expect((yield* card(link.code)).card).toMatchObject({ invitedBy: { name: "ben", photo: null } })
        expect((yield* ask(photos[1]!)).status).toBe(404)
      }
      yield* privacy.set(w.ben.id, "photo", { base: "everybody", allow: [], deny: [] })
      yield* w.invites.stop(w.ben.id, w.group.id, link.code)
      for (const p of photos) expect((yield* ask(p)).status).toBe(404)
      // Whoever left isn't named.
      const other = yield* w.invite(w.ben.id)
      yield* w.groups.leave(w.ben.id, w.group.id)
      expect((yield* card(other.code)).card).toMatchObject({ _tag: "Works", invitedBy: null })
    }),
  )

  it.effect("signed out: a dead link says why, and nothing else", () =>
    Effect.gen(function* () {
      const w = yield* world
      const [stopped, used, ended, gone] = [
        yield* w.invite(w.ann.id),
        yield* w.invite(w.ann.id, 1),
        yield* w.invite(w.ann.id, null, 60_000),
        yield* w.invite(w.ann.id),
      ]
      yield* w.invites.stop(w.ann.id, w.group.id, stopped.code)
      yield* w.groups.join((yield* person("dan")).id, used.code)
      yield* TestClock.adjust(60_000)
      const says = (why: string) => JSON.stringify({ _tag: "Dead", why })
      expect((yield* card(stopped.code)).text).toBe(says("stopped"))
      expect((yield* card(used.code)).text).toBe(says("used-up"))
      expect((yield* card(ended.code)).text).toBe(says("ended"))
      expect((yield* card("nope")).text).toBe(says("unknown"))
      expect((yield* card("")).text).toBe(says("unknown"))
      // That its Group was deleted isn't said.
      yield* (yield* GroupDeletion).remove(w.ann.id, w.group.id)
      expect((yield* card(gone.code)).text).toBe(says("stopped"))
    }),
  )

  it.effect("one address gets 429 past the limit, and is let in again a minute later", () =>
    Effect.gen(function* () {
      // Whatever the tests above used is over.
      yield* TestClock.adjust(INVITE_LIMIT.windowMs)
      const answers = yield* Effect.forEach(
        Array.from({ length: INVITE_LIMIT.requests + 1 }),
        () => Effect.map(ask("/api/invite?code=x"), (r) => r.status),
        { concurrency: 10 },
      )
      expect(answers.filter((s) => s === 429)).toHaveLength(1)
      expect((yield* ask("/api/invite/photo?code=x")).status).toBe(429)
      yield* TestClock.adjust(INVITE_LIMIT.windowMs)
      expect((yield* ask("/api/invite?code=x")).status).toBe(200)
    }),
  )
})
