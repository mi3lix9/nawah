import { it } from "@effect/vitest"
import type { Photo } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { groupWith, listen, makeTestApp, person, flush, TestApp } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { PeopleService } from "./PeopleService.ts"
import { AccountPhotos } from "./AccountPhotos.ts"
import { handleTaken, ProfileService } from "./ProfileService.ts"
import { SqlError } from "effect/sql"

const png = (size = 64): Photo => ({
  contentType: "image/png",
  data: Buffer.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...Array.from({ length: size - 8 }, () => 7),
  ]).toString("base64"),
})

it.layer(TestApp, { timeout: 120_000 })("ProfileService", (it) => {
  it.effect("a name or photo change reaches me and my co-members, not an unrelated person", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const photos = yield* AccountPhotos
      const {
        people: [ann, ben],
      } = yield* groupWith(["ann", "ben"])
      const zed = yield* person("zed")
      const [forAnn, forBen, forZed] = [yield* listen(ann!.id), yield* listen(ben!.id), yield* listen(zed.id)]

      const renamed = yield* profile.update(ann!.id, "Ann B.")
      expect(renamed.displayName).toBe("Ann B.")
      const withPhoto = yield* photos.setMine(ann!.id, png())
      expect(withPhoto.photoUpdatedAt).toBeGreaterThan(0)
      yield* flush

      expect(forAnn.map((e) => e._tag)).toEqual(["PersonChanged", "PersonChanged"])
      expect(forBen).toMatchObject([
        { _tag: "PersonChanged", person: { id: ann!.id, displayName: "Ann B." } },
        { _tag: "PersonChanged", person: { photoUpdatedAt: withPhoto.photoUpdatedAt } },
      ])
      expect(forZed).toEqual([])
      expect((yield* (yield* PeopleService).get(ann!.id)).displayName).toBe("Ann B.")
    }),
  )

  it.effect("a new @handle is saved and pushed; unchanged is fine", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const {
        people: [ann, ben],
      } = yield* groupWith(["ann", "ben"])
      const forBen = yield* listen(ben!.id)
      expect((yield* profile.update(ann!.id, "Ann", ann!.handle)).handle).toBe(ann!.handle)
      const handle = `ann_${Date.now().toString(36)}`
      expect((yield* profile.update(ann!.id, "Ann", handle)).handle).toBe(handle)
      expect((yield* profile.update(ann!.id, "Ann B.")).handle).toBe(handle)
      yield* flush
      expect(forBen.at(-2)).toMatchObject({ _tag: "PersonChanged", person: { id: ann!.id, handle } })
    }),
  )

  it.effect("a handle another person or a Bot has, or an invalid one, is refused and nothing changes", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const bot = `bot_${Date.now().toString(36)}`
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name) VALUES (${`b_${bot}`}, 'bot', ${bot}, 'Helper')`

      const tagOf = (handle: string) => Effect.flip(profile.update(ann.id, "Renamed", handle))
      expect(yield* tagOf(ben.handle)).toMatchObject({ _tag: "Conflict" })
      expect(yield* tagOf(bot)).toMatchObject({ _tag: "Conflict" })
      // Group mentions: nobody may take them, even when no account has them.
      expect(yield* tagOf("everyone")).toMatchObject({ _tag: "Conflict" })
      expect(yield* tagOf("room")).toMatchObject({ _tag: "Conflict" })
      expect(yield* tagOf("Bad Handle")).toMatchObject({ _tag: "Invalid" })
      expect(yield* tagOf("ab")).toMatchObject({ _tag: "Invalid" })
      const after = yield* (yield* PeopleService).get(ann.id)
      expect(after).toMatchObject({ handle: ann.handle, displayName: "ann" })
    }),
  )

  it.effect("a name kept for summary folders is nobody's to take; who has one from before keeps it", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const sql = yield* SqlClient.SqlClient
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      expect(yield* Effect.flip(profile.update(ann.id, "Ann", "nawah_sum_mine"))).toMatchObject({ _tag: "Conflict" })
      yield* sql`UPDATE accounts SET handle = 'nawah_sum_old' WHERE id = ${ben.id}`
      expect(yield* profile.update(ben.id, "Benny", "nawah_sum_old")).toMatchObject({ displayName: "Benny" })
      expect(yield* Effect.flip(profile.update(ben.id, "Ben", "nawah_sum_new"))).toMatchObject({ _tag: "Conflict" })
    }),
  )

  it.effect("two changes to the same handle at once: exactly one wins", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const handle = `race_${Date.now().toString(36)}`
      const results = yield* Effect.all(
        [profile.update(ann.id, "Ann", handle), profile.update(ben.id, "Ben", handle)].map(Effect.result),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      const lost = results.find((r) => r._tag === "Failure")
      expect(lost).toMatchObject({ failure: { _tag: "Conflict" } })
    }),
  )

  it.effect("only a unique violation means 'handle taken'; any other SQL error is a defect", () =>
    Effect.gen(function* () {
      const cause = new Error("x")
      const unique = new SqlError.SqlError({
        reason: new SqlError.UniqueViolation({ cause, constraint: "accounts_handle_key" }),
      })
      expect(yield* Effect.flip(handleTaken(unique))).toMatchObject({ _tag: "Conflict" })
      const lost = new SqlError.SqlError({ reason: new SqlError.ConnectionError({ cause }) })
      const exit = yield* Effect.exit(handleTaken(lost))
      expect(exit._tag === "Failure" && exit.cause.reasons.some((r) => r._tag === "Die")).toBe(true)
    }),
  )

  it.effect("my change never touches another account: only `me` is updated", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const people = yield* PeopleService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* profile.update(ann.id, "Ann", `a_${Date.now().toString(36)}`)
      expect(yield* people.get(ben.id)).toMatchObject({ handle: ben.handle, displayName: "ben" })
    }),
  )
})

it.layer(makeTestApp(PhotoStore.layerNone), { timeout: 120_000 })("ProfileService without a photo bucket", (it) => {
  it.effect("the name still changes", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      expect((yield* (yield* ProfileService).update(ann.id, "Annie")).displayName).toBe("Annie")
    }),
  )
})
