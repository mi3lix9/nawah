import { it } from "@effect/vitest"
import type { GroupPhoto } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { groupWith, listen, makeTestApp, person, flush, TestApp } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { PeopleService } from "./PeopleService.ts"
import { ProfileService } from "./ProfileService.ts"

const png = (size = 64): GroupPhoto => ({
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
      const {
        people: [ann, ben],
      } = yield* groupWith(["ann", "ben"])
      const zed = yield* person("zed")
      const [forAnn, forBen, forZed] = [yield* listen(ann!.id), yield* listen(ben!.id), yield* listen(zed.id)]

      const renamed = yield* profile.update(ann!.id, "Ann B.")
      expect(renamed.displayName).toBe("Ann B.")
      const withPhoto = yield* profile.setPhoto(ann!.id, png())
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

  it.effect("the photo is stored, read back by anyone, strictly newer each time, and removable", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const ann = yield* person("ann")
      expect((yield* Effect.flip(profile.photo(ann.id)))._tag).toBe("NotFound")
      const first = yield* profile.setPhoto(ann.id, png())
      const second = yield* profile.setPhoto(ann.id, png(65))
      expect(second.photoUpdatedAt!).toBeGreaterThan(first.photoUpdatedAt!)
      expect(yield* profile.photo(ann.id)).toEqual(png(65))
      expect((yield* profile.setPhoto(ann.id, null)).photoUpdatedAt).toBeNull()
      expect((yield* Effect.flip(profile.photo(ann.id)))._tag).toBe("NotFound")
    }),
  )

  it.effect(
    "a photo whose bytes don't match its type, or that is too big or empty, is Invalid and changes nothing",
    () =>
      Effect.gen(function* () {
        const profile = yield* ProfileService
        const ann = yield* person("ann")
        const jpegClaim = { ...png(), contentType: "image/jpeg" } as const
        const big = png(512 * 1024 + 1)
        const empty = { contentType: "image/png", data: "" } as const
        for (const bad of [jpegClaim, big, empty])
          expect((yield* Effect.flip(profile.setPhoto(ann.id, bad)))._tag).toBe("Invalid")
        expect((yield* (yield* PeopleService).get(ann.id)).photoUpdatedAt).toBeNull()
      }),
  )
})

it.layer(makeTestApp(PhotoStore.layerNone), { timeout: 120_000 })("ProfileService without a photo bucket", (it) => {
  it.effect("setPhoto says why it can't; the name still changes", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const ann = yield* person("ann")
      expect(yield* Effect.flip(profile.setPhoto(ann.id, png()))).toMatchObject({
        _tag: "Invalid",
        message: "Profile photos need a bucket (S3_*)",
      })
      expect((yield* profile.setPhoto(ann.id, null)).photoUpdatedAt).toBeNull()
      expect((yield* profile.update(ann.id, "Annie")).displayName).toBe("Annie")
    }),
  )
})
