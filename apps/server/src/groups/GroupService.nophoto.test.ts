import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { groupWith, makeTestApp } from "../../test/support.ts"
import { GroupService } from "./GroupService.ts"
import { PhotoStore } from "./PhotoStore.ts"

it.layer(makeTestApp(PhotoStore.layerNone), { timeout: 120_000 })("GroupService without a photo bucket", (it) => {
  it.effect("setPhoto says why it can't; removing a photo and everything else still works", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["ann"])
      const png = {
        contentType: "image/png",
        data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64"),
      } as const
      expect(yield* Effect.flip(groups.setPhoto(owner.id, group.id, png))).toMatchObject({
        _tag: "Invalid",
        message: "Group photos need a bucket (S3_*)",
      })
      expect((yield* groups.setPhoto(owner.id, group.id, null)).photoUpdatedAt).toBeNull()
      expect((yield* Effect.flip(groups.photo(owner.id, group.id)))._tag).toBe("NotFound")
      expect((yield* groups.update(owner.id, group.id, "Renamed")).name).toBe("Renamed")
    }),
  )
})
