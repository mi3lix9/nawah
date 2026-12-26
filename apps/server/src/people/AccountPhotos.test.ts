import { it } from "@effect/vitest"
import { BOT_AVATARS, MAX_PHOTO_BYTES, type Person, type Photo } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { fakeConnector, makeConnector } from "../../test/bots.ts"
import { groupWith, makeTestApp, person, TestApp } from "../../test/support.ts"
import { BotService } from "../bots/BotService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { asMember } from "../util.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { AccountPhotos } from "./AccountPhotos.ts"

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff, 0xe0]
const photo = (head: ReadonlyArray<number>, contentType: Photo["contentType"], size = 64): Photo => ({
  contentType,
  data: Buffer.from([...head, ...Array.from({ length: Math.max(0, size - head.length) }, () => 7)]).toString("base64"),
})

const newBot = (owner: Person) =>
  Effect.gen(function* () {
    const { connectorId } = yield* makeConnector(owner)
    yield* fakeConnector(connectorId)
    return yield* (yield* BotService).create(owner.id, {
      connectorId,
      t3ProjectId: "proj-1" as never,
      handle: `pic${Math.random().toString(36).slice(2, 8)}`,
      displayName: "Pic",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
    })
  })

it.layer(TestApp, { timeout: 120_000 })("AccountPhotos", (it) => {
  it.effect("my photo: set, read by anyone, replaced with a strictly newer stamp, removed", () =>
    Effect.gen(function* () {
      const photos = yield* AccountPhotos
      const sql = yield* SqlClient.SqlClient
      expect((yield* sql`SELECT photo_updated_at FROM accounts LIMIT 1`).length).toBeGreaterThanOrEqual(0)
      const ann = yield* person("ann")
      const eve = yield* person("eve")
      expect(ann.photoUpdatedAt).toBeNull()
      expect((yield* Effect.flip(photos.photo(eve.id, asMember(ann.id))))._tag).toBe("NotFound")

      const png = photo(PNG, "image/png")
      const first = yield* photos.setMine(ann.id, png)
      expect(first.photoUpdatedAt).not.toBeNull()
      expect(yield* photos.photo(eve.id, asMember(ann.id))).toEqual(png)

      const jpeg = photo(JPEG, "image/jpeg")
      const second = yield* photos.setMine(ann.id, jpeg)
      expect(second.photoUpdatedAt!).toBeGreaterThan(first.photoUpdatedAt!)
      expect(yield* photos.photo(ann.id, asMember(ann.id))).toEqual(jpeg)

      expect((yield* photos.setMine(ann.id, null)).photoUpdatedAt).toBeNull()
      expect((yield* Effect.flip(photos.photo(eve.id, asMember(ann.id))))._tag).toBe("NotFound")
      expect((yield* Effect.flip(photos.photo(eve.id, asMember("p_nope"))))._tag).toBe("NotFound")
    }),
  )

  it.effect("wrong type, wrong bytes and oversize are Invalid and change nothing", () =>
    Effect.gen(function* () {
      const photos = yield* AccountPhotos
      const ann = yield* person("ann")
      const bot = yield* newBot(ann)
      for (const bad of [
        photo(JPEG, "image/png"),
        photo([0x47, 0x49, 0x46, 0x38], "image/png"),
        photo(PNG, "image/png", MAX_PHOTO_BYTES + 1),
        { contentType: "image/png", data: "" } as Photo,
      ]) {
        expect(yield* Effect.flip(photos.setMine(ann.id, bad))).toMatchObject({ _tag: "Invalid" })
        expect(yield* Effect.flip(photos.setBot(ann.id, bot.id, bad))).toMatchObject({ _tag: "Invalid" })
      }
      expect((yield* Effect.flip(photos.photo(ann.id, asMember(ann.id))))._tag).toBe("NotFound")
      expect((yield* Effect.flip(photos.photo(ann.id, asMember(bot.id))))._tag).toBe("NotFound")
    }),
  )

  it.effect("a Bot's photo: only its owner sets it; only the owner and people who share a conversation read it", () =>
    Effect.gen(function* () {
      const photos = yield* AccountPhotos
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["owner"])
      const bot = yield* newBot(owner)
      const eve = yield* person("eve")
      const png = photo(PNG, "image/png")

      expect((yield* Effect.flip(photos.setBot(eve.id, bot.id, png)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(photos.setBot(owner.id, "b_nope" as never, png)))._tag).toBe("NotFound")
      const set = yield* photos.setBot(owner.id, bot.id, png)
      expect(set.photoUpdatedAt).not.toBeNull()
      expect((yield* Effect.flip(photos.setBot(eve.id, bot.id, null)))._tag).toBe("Forbidden")

      expect(yield* photos.photo(owner.id, asMember(bot.id))).toEqual(png)
      expect((yield* Effect.flip(photos.photo(eve.id, asMember(bot.id))))._tag).toBe("Forbidden")
      yield* groups.addBot(owner.id, group.id, bot.id)
      const ben = yield* person("ben")
      const invite = yield* groups.createInvite(owner.id, group.id, 60_000, null)
      yield* groups.join(ben.id, invite.code)
      expect(yield* photos.photo(ben.id, asMember(bot.id))).toEqual(png)
      expect((yield* Effect.flip(photos.photo(eve.id, asMember(bot.id))))._tag).toBe("Forbidden")

      // An avatar is shown over the photo; a new photo takes its place, removing one leaves it.
      const bots = yield* BotService
      const [avatar] = BOT_AVATARS
      expect(yield* bots.update(owner.id, bot.id, { avatar })).toMatchObject({
        avatar,
        photoUpdatedAt: expect.any(Number),
      })
      expect((yield* photos.setBot(owner.id, bot.id, png)).avatar).toBeNull()
      yield* bots.update(owner.id, bot.id, { avatar })
      expect(yield* photos.setBot(owner.id, bot.id, null)).toMatchObject({ avatar, photoUpdatedAt: null })
      expect((yield* Effect.flip(photos.photo(owner.id, asMember(bot.id))))._tag).toBe("NotFound")
    }),
  )
})

it.layer(makeTestApp(PhotoStore.layerNone), { timeout: 120_000 })("AccountPhotos without a photo bucket", (it) => {
  it.effect("setting says why it can't; removing still works", () =>
    Effect.gen(function* () {
      const photos = yield* AccountPhotos
      const ann = yield* person("ann")
      const bot = yield* newBot(ann)
      const png = photo(PNG, "image/png")
      for (const r of [
        yield* Effect.flip(photos.setMine(ann.id, png)),
        yield* Effect.flip(photos.setBot(ann.id, bot.id, png)),
      ])
        expect(r).toMatchObject({ _tag: "Invalid", message: "Photos need a bucket (S3_*)" })
      expect((yield* photos.setMine(ann.id, null)).photoUpdatedAt).toBeNull()
      expect((yield* photos.setBot(ann.id, bot.id, null)).photoUpdatedAt).toBeNull()
    }),
  )
})
