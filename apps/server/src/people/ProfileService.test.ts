import { it } from "@effect/vitest"
import type { Photo } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { groupWith, listen, makeTestApp, person, flush, TestApp } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { PeopleService } from "./PeopleService.ts"
import { AccountPhotos } from "./AccountPhotos.ts"
import { ProfileService } from "./ProfileService.ts"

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
})

it.layer(makeTestApp(PhotoStore.layerNone), { timeout: 120_000 })("ProfileService without a photo bucket", (it) => {
  it.effect("the name still changes", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      expect((yield* (yield* ProfileService).update(ann.id, "Annie")).displayName).toBe("Annie")
    }),
  )
})
