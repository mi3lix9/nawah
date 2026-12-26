import { it } from "@effect/vitest"
import {
  Forbidden,
  Invalid,
  MAX_PACK_STICKERS,
  MAX_PACKS,
  MAX_SAVED_STICKERS,
  MAX_STICKER_BYTES,
  MAX_STICKER_SOUND_BYTES,
  MAX_STICKER_SOUND_MS,
  NotFound,
  type ConversationId,
  type MediaId,
  type Message,
  type MessageId,
  type Person,
  type PersonId,
  type Sticker,
  type StickerDraft,
  type StickerId,
  type StickerPackId,
} from "@nawah/contracts"
import { Effect, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { flush, groupWith, listen, makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { RoleService } from "../groups/RoleService.ts"
import { MediaService } from "../media/MediaService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { ProfileService } from "../people/ProfileService.ts"
import { newId } from "../util.ts"
import { StickerService } from "./StickerService.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13])
const svc = Effect.service(StickerService)
const messages = Effect.service(MessageService)

const upload = (
  who: PersonId,
  type = "image/png",
  bytes: Uint8Array | string = PNG,
  meta: { durationMs?: number; width?: number; height?: number } = {},
) =>
  Effect.gen(function* () {
    const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes
    return (yield* (yield* MediaService).upload(who, type, data, { name: "f", ...meta })).id
  })

const draft = (over: Partial<StickerDraft> = {}): StickerDraft => ({
  name: "wave",
  tags: ["👋"],
  soundMediaId: null,
  ...over,
})

const newPack = (me: Person, share: "private" | "link" = "private", name = "Pack") =>
  Effect.flatMap(svc, (s) => s.createPack(me.id, name, share, null))

const newSticker = (me: Person, packId: StickerPackId, over: Partial<StickerDraft> = {}) =>
  Effect.gen(function* () {
    return yield* (yield* svc).add(me.id, packId, yield* upload(me.id), draft(over))
  })

/** Counts what the person's `stickers.changes` stream says from now on. */
const hear = (me: Person) =>
  Effect.gen(function* () {
    const heard = { n: 0 }
    yield* (yield* svc).changes(me.id).pipe(
      Stream.runForEach(() => Effect.sync(() => void heard.n++)),
      Effect.forkScoped,
    )
    yield* flush
    return heard
  })

/** The quiet time after shared changes passes, and everyone due is told. */
const quiet = Effect.gen(function* () {
  yield* flush
  yield* TestClock.adjust("2 seconds")
  yield* flush
  // A change during the first round makes a second.
  yield* TestClock.adjust("2 seconds")
  // The round reads the database, in real time.
  yield* Effect.promise(() => Bun.sleep(150))
  yield* flush
})

/** Rows straight into the table, to reach a limit without that many uploads. */
const fill = (sticker: Sticker, count: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const ids = Array.from({ length: count }, () => newId("st") as StickerId)
    yield* sql`
      INSERT INTO stickers (id, pack_id, position, media_id, format, name, tags, created_at)
      SELECT id, ${sticker.packId}, n::int, ${sticker.mediaId}, 'image', 'filler', '["👋"]'::jsonb, 0
      FROM unnest(${ids}::text[]) WITH ORDINALITY AS o (id, n)`
    return ids
  })

const chat = (a: Person, b: Person) =>
  Effect.gen(function* () {
    return (yield* (yield* ConversationService).openInvitedChat(a.id, b.id)).id
  })

const over = (s: Pick<Sticker, "id" | "tags">, start = 0) => ({
  stickerId: s.id,
  start,
  end: start + s.tags[0]!.length,
})
const big = (who: Person, conversationId: ConversationId, s: Sticker) =>
  send(who.id, conversationId, s.tags[0]!, { stickers: [over(s)] })

it.layer(TestApp, { timeout: 120_000 })("StickerService", (it) => {
  it.effect("makes, fills, edits and orders a pack, and tells my sessions", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const me = yield* person("ann")
      const heard = yield* hear(me)
      const pack = yield* newPack(me)
      expect(pack).toMatchObject({ name: "Pack", share: "private", canEdit: true, stickers: [] })
      expect(pack.owner).toEqual({ _tag: "Person", personId: me.id, name: "ann" })
      const a = yield* newSticker(me, pack.id, { name: "aa" })
      const b = yield* newSticker(me, pack.id, { name: "bb" })
      const c = yield* newSticker(me, pack.id, { name: "cc" })
      const ordered = yield* s.reorder(me.id, pack.id, [c.id, a.id, b.id])
      expect(ordered.stickers.map((x) => x.name)).toEqual(["cc", "aa", "bb"])
      for (const bad of [
        [a.id, b.id],
        [a.id, a.id, b.id],
        [a.id, b.id, newId("st") as StickerId],
      ])
        expect(yield* s.reorder(me.id, pack.id, bad).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect(yield* s.update(me.id, a.id, draft({ name: "zz", tags: ["🔥", "👋"] }))).toMatchObject({
        id: a.id,
        name: "zz",
        tags: ["🔥", "👋"],
      })
      yield* s.remove(me.id, b.id)
      expect(yield* s.updatePack(me.id, pack.id, "New", "link")).toMatchObject({ name: "New", share: "link" })
      yield* flush
      expect(heard.n).toBeGreaterThan(0)
      expect((yield* s.library(me.id)).packs[0]!.stickers.map((x) => x.name)).toEqual(["cc", "zz"])
      expect(yield* s.remove(me.id, b.id).pipe(Effect.flip)).toBeInstanceOf(NotFound)
    }),
  )

  it.effect("link packs can be added, private ones can't; making one private or deleting it takes it back", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const open = yield* newPack(ann, "link", "Open")
      const closed = yield* newPack(ann)
      const mine = yield* newPack(ben)
      const heard = yield* hear(ben)
      expect((yield* s.addPack(ben.id, open.id, true)).packs.map((p) => p.id)).toEqual([mine.id, open.id])
      expect((yield* s.addPack(ben.id, open.id, true)).packs).toHaveLength(2)
      expect((yield* s.library(ben.id)).packs[1]!.canEdit).toBe(false)
      expect((yield* s.reorderPacks(ben.id, [open.id, mine.id])).packs.map((p) => p.id)).toEqual([open.id, mine.id])
      expect(yield* s.reorderPacks(ben.id, [open.id]).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect(yield* s.addPack(ben.id, closed.id, true).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      expect(yield* s.pack(ben.id, closed.id).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      expect(yield* s.addPack(ben.id, mine.id, false).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect((yield* s.addPack(ben.id, open.id, false)).packs.map((p) => p.id)).toEqual([mine.id])

      yield* s.addPack(ben.id, open.id, true)
      yield* s.updatePack(ann.id, open.id, "Open", "private")
      expect((yield* s.library(ben.id)).packs.map((p) => p.id)).toEqual([mine.id])
      expect((yield* s.library(ann.id)).packs.map((p) => p.id)).toEqual([open.id, closed.id])

      yield* s.updatePack(ann.id, open.id, "Open", "link")
      yield* s.addPack(ben.id, open.id, true)
      yield* quiet
      heard.n = 0
      yield* s.updatePack(ann.id, open.id, "Open", "private")
      yield* quiet
      expect(heard.n).toBe(1)
      yield* s.updatePack(ann.id, open.id, "Open", "link")
      yield* s.addPack(ben.id, open.id, true)
      yield* quiet
      heard.n = 0
      yield* s.deletePack(ann.id, open.id)
      yield* quiet
      expect(heard.n).toBe(1)
      expect((yield* s.library(ben.id)).packs.map((p) => p.id)).toEqual([mine.id])
      expect(yield* s.pack(ben.id, open.id).pipe(Effect.flip)).toBeInstanceOf(NotFound)
      expect(yield* s.addPack(ben.id, open.id, true).pipe(Effect.flip)).toBeInstanceOf(NotFound)
    }),
  )

  it.effect("only its owner edits a person's pack", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const pack = yield* newPack(ann, "link")
      const st = yield* newSticker(ann, pack.id)
      const file = yield* upload(ben.id)
      const tries = [
        s.updatePack(ben.id, pack.id, "x", "link"),
        s.deletePack(ben.id, pack.id),
        s.add(ben.id, pack.id, file, draft()),
        s.update(ben.id, st.id, draft()),
        s.remove(ben.id, st.id),
        s.reorder(ben.id, pack.id, [st.id]),
        s.copy(ben.id, st.id, [pack.id]),
      ]
      for (const t of tries) expect(yield* Effect.flip(t as Effect.Effect<unknown, unknown>)).toBeInstanceOf(Forbidden)
      // A made-up sticker answers the same.
      expect(yield* s.remove(ben.id, newId("st") as StickerId).pipe(Effect.flip)).toEqual(
        yield* s.remove(ben.id, st.id).pipe(Effect.flip),
      )
    }),
  )

  it.effect("a Group's pack: ManageStickers edits, members use it and are told, outsiders don't", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const { people, group } = yield* groupWith(["ann", "ben", "cy"])
      const [ann, ben, cy] = people as [Person, Person, Person]
      const zed = yield* person("zed")
      expect(yield* s.createPack(ben.id, "G", "private", group.id).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      expect(yield* s.createPack(zed.id, "G", "private", group.id).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      yield* makeAdmin(group.id, cy.id)
      const pack = yield* s.createPack(cy.id, "G", "private", group.id)
      const st = yield* newSticker(cy, pack.id)
      expect(yield* s.library(ben.id)).toMatchObject({
        packs: [],
        groupPacks: [{ id: pack.id, canEdit: false, stickers: [{ id: st.id }] }],
      })
      expect((yield* s.library(ann.id)).groupPacks[0]).toMatchObject({
        canEdit: true,
        owner: { _tag: "Group", groupId: group.id, name: "Team" },
      })
      expect((yield* s.library(cy.id)).groupPacks[0]!.canEdit).toBe(true)
      expect((yield* s.pack(ben.id, pack.id)).canEdit).toBe(false)
      expect(yield* s.remove(ben.id, st.id).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      expect((yield* s.save(ben.id, st.id, true)).saved).toHaveLength(1)
      expect(yield* s.save(zed.id, st.id, true).pipe(Effect.flip)).toBeInstanceOf(Forbidden)

      // The one permission is enough, and only it.
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE group_roles SET permissions = permissions | ${(1n << 21n).toString()}::bigint WHERE group_id = ${group.id} AND everyone`
      expect((yield* s.library(ben.id)).groupPacks[0]!.canEdit).toBe(true)
      yield* s.update(ben.id, st.id, draft({ name: "by_ben" }))

      // Shared by link and added from outside; inside the Group it shows once, with the Group's packs.
      yield* s.updatePack(ann.id, pack.id, "G", "link")
      yield* s.addPack(zed.id, pack.id, true)
      expect((yield* s.addPack(ben.id, pack.id, true)).packs).toEqual([])
      const groups = yield* GroupService
      const invite = yield* groups.createInvite(ann.id, group.id, 3_600_000, null)
      yield* groups.join(zed.id, invite.code)
      expect(yield* s.library(zed.id)).toMatchObject({ packs: [], groupPacks: [{ id: pack.id }] })
      yield* groups.leave(zed.id, group.id)
      expect(yield* s.library(zed.id)).toMatchObject({ packs: [{ id: pack.id }], groupPacks: [] })
    }),
  )

  it.effect("an upload of many files tells the actor each time and the Group once; no event carries it", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const { people, group } = yield* groupWith(["ann", "ben", "cy"])
      const [ann, ben, cy] = people as [Person, Person, Person]
      const zed = yield* person("zed")
      const pack = yield* s.createPack(ann.id, "G", "private", group.id)
      yield* quiet
      const [toAnn, toBen, toCy, toZed] = [yield* hear(ann), yield* hear(ben), yield* hear(cy), yield* hear(zed)]
      const events = yield* listen(ben.id)
      for (let i = 0; i < 5; i++) {
        yield* newSticker(ann, pack.id)
        yield* flush
      }
      expect([toAnn.n, toBen.n, toCy.n, toZed.n]).toEqual([5, 0, 0, 0])
      yield* quiet
      // The one who did it knows already.
      expect([toAnn.n, toBen.n, toCy.n, toZed.n]).toEqual([5, 1, 1, 0])
      expect(events).toEqual([])

      // Two people changed it: each hears of the other's.
      yield* makeAdmin(group.id, cy.id)
      yield* newSticker(ann, pack.id)
      yield* newSticker(cy, pack.id)
      yield* newSticker(ann, pack.id)
      yield* flush
      const before = [toAnn.n, toBen.n, toCy.n]
      yield* quiet
      expect([toAnn.n, toBen.n, toCy.n]).toEqual(before.map((n) => n + 1))
      yield* quiet
      expect([toAnn.n, toBen.n, toCy.n]).toEqual(before.map((n) => n + 1))
    }),
  )

  it.effect("joining, leaving and a new name tell whom they touch, and nobody in a Group without packs", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const { people, group } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const zed = yield* person("zed")
      const [toAnn, toBen, toZed] = [yield* hear(ann), yield* hear(ben), yield* hear(zed)]
      const all = () => [toAnn.n, toBen.n, toZed.n]
      yield* s.memberMoved(group.id, ben.id)
      yield* s.groupRenamed(group.id)
      yield* s.editorsChange({ groupId: group.id }, makeAdmin(group.id, ben.id))
      yield* quiet
      expect(all()).toEqual([0, 0, 0])

      const pack = yield* s.createPack(ann.id, "G", "link", group.id)
      yield* s.addPack(zed.id, pack.id, true)
      yield* quiet
      const [a, b, z] = all()
      yield* s.memberMoved(group.id, ben.id)
      yield* flush
      expect(all()).toEqual([a, b! + 1, z])
      yield* (yield* GroupService).update(ann.id, group.id, "Renamed")
      yield* s.groupRenamed(group.id)
      yield* quiet
      // Zed is not in the Group, but has its pack.
      expect(all()).toEqual([a! + 1, b! + 2, z! + 1])
      expect((yield* s.library(zed.id)).packs[0]!.owner.name).toBe("Renamed")
    }),
  )

  it.effect("a person's new name reaches whoever has their packs, and nobody else", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const [ann, ben, zed] = [yield* person("ann"), yield* person("ben"), yield* person("zed")]
      const pack = yield* newPack(ann, "link")
      yield* s.addPack(ben.id, pack.id, true)
      yield* quiet
      const [toBen, toZed] = [yield* hear(ben), yield* hear(zed)]
      yield* (yield* ProfileService).update(ann.id, "Ann Renamed", undefined)
      yield* s.ownerRenamed(ann.id)
      yield* quiet
      expect([toBen.n, toZed.n]).toEqual([1, 0])
      expect((yield* s.library(ben.id)).packs[0]!.owner.name).toBe("Ann Renamed")
    }),
  )

  it.effect("role and owner changes tell exactly the members whose right to edit changed", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const roles = yield* RoleService
      const { people, group } = yield* groupWith(["ann", "ben", "cy"])
      const [ann, ben, cy] = people as [Person, Person, Person]
      yield* s.createPack(ann.id, "G", "private", group.id)
      yield* quiet
      const heard = [yield* hear(ann), yield* hear(ben), yield* hear(cy)]
      const can = (p: Person) => Effect.map(s.library(p.id), (l) => l.groupPacks[0]!.canEdit)
      const after = <A, E, R>(change: Effect.Effect<A, E, R>, of: Parameters<typeof s.editorsChange>[0]) =>
        Effect.gen(function* () {
          for (const h of heard) h.n = 0
          yield* s.editorsChange(of, change)
          yield* quiet
          return heard.map((h) => h.n)
        })
      const base = { color: null, mentionable: false, hoist: false }
      const role = yield* roles.create(ann.id, group.id, { ...base, name: "Art", permissions: ["ManageStickers"] })
      const inGroup = { groupId: group.id }
      const ofRole = { roleId: role.id }
      expect(yield* after(roles.assign(ann.id, group.id, ben.id, role.id, true), inGroup)).toEqual([0, 1, 0])
      expect(yield* can(ben)).toBe(true)
      expect(yield* after(roles.update(ann.id, role.id, { name: "Artists" }), ofRole)).toEqual([0, 0, 0])
      expect(yield* after(roles.update(ann.id, role.id, { permissions: [] }), ofRole)).toEqual([0, 1, 0])
      expect(yield* can(ben)).toBe(false)
      yield* roles.update(ann.id, role.id, { permissions: ["ManageStickers"] })
      expect(yield* after(roles.assign(ann.id, group.id, ben.id, role.id, false), inGroup)).toEqual([0, 1, 0])
      yield* roles.assign(ann.id, group.id, ben.id, role.id, true)
      expect(yield* after(roles.remove(ann.id, role.id), ofRole)).toEqual([0, 1, 0])
      expect(yield* after(roles.transferOwnership(ann.id, group.id, cy.id), inGroup)).toEqual([
        (yield* can(ann)) ? 0 : 1,
        0,
        1,
      ])
      const everyone = (yield* roles.list(cy.id, group.id)).find((r) => r.everyone)!
      const all = roles.update(cy.id, everyone.id, { permissions: [...everyone.permissions, "ManageStickers"] })
      expect((yield* after(all, { roleId: everyone.id }))[1]).toBe(1)
      // A refused change fails as before, and tells nobody.
      expect(yield* after(Effect.flip(roles.remove(ben.id, role.id)), ofRole)).toEqual([0, 0, 0])
    }),
  )

  it.effect("limits hold, also when calls race", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const me = yield* person("ann")
      const pack = yield* newPack(me)
      const st = yield* newSticker(me, pack.id)
      const ids = yield* fill(st, MAX_PACK_STICKERS - 2)
      const file = yield* upload(me.id)
      const race = <A, E, R>(effect: (i: number) => Effect.Effect<A, E, R>) =>
        Effect.map(
          Effect.forEach([0, 1, 2, 3], (i) => Effect.result(effect(i)), { concurrency: "unbounded" }),
          (all) => all.filter((r) => r._tag === "Success").length,
        )
      expect(yield* race(() => s.add(me.id, pack.id, file, draft()))).toBe(1)
      expect((yield* s.pack(me.id, pack.id)).stickers).toHaveLength(MAX_PACK_STICKERS)

      // A full pack takes no copy, and then no pack does.
      const second = yield* newPack(me, "private", "Second")
      expect(yield* s.copy(me.id, st.id, [second.id, pack.id]).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect((yield* s.pack(me.id, second.id)).stickers).toEqual([])

      yield* Effect.forEach(Array.from({ length: MAX_PACKS - 3 }), () => newPack(me))
      expect(yield* race(() => newPack(me))).toBe(1)
      expect((yield* s.library(me.id)).packs).toHaveLength(MAX_PACKS)
      const theirs = yield* newPack(yield* person("ben"), "link")
      expect(yield* s.addPack(me.id, theirs.id, true).pipe(Effect.flip)).toBeInstanceOf(Invalid)

      const more = yield* fill({ ...st, packId: second.id }, MAX_SAVED_STICKERS - ids.length + 3)
      const sql = yield* SqlClient.SqlClient
      const all = [...ids, ...more]
      yield* sql`INSERT INTO saved_stickers (person_id, sticker_id)
                 SELECT ${me.id}, id FROM unnest(${all.slice(0, MAX_SAVED_STICKERS - 1)}::text[]) AS t (id)`
      const rest = all.slice(MAX_SAVED_STICKERS - 1)
      expect(yield* race((i) => s.save(me.id, rest[i]!, true))).toBe(1)
      expect((yield* s.library(me.id)).saved).toHaveLength(MAX_SAVED_STICKERS)
      // Saving one I have is fine when full.
      expect((yield* s.save(me.id, all[0]!, true)).saved).toHaveLength(MAX_SAVED_STICKERS)
      expect((yield* s.save(me.id, all[0]!, false)).saved).toHaveLength(MAX_SAVED_STICKERS - 1)
    }),
  )

  it.effect("only files I uploaded become stickers or sounds", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const pack = yield* newPack(ben, "link")
      const secret = yield* upload(ann.id)
      const voice = yield* upload(ann.id, "audio/ogg", "x", { durationMs: 100 })
      const missing = newId("md") as MediaId
      for (const id of [secret, missing])
        expect(yield* s.add(ben.id, pack.id, id, draft()).pipe(Effect.flip)).toEqual(
          new NotFound({ what: "media", id }),
        )
      const st = yield* newSticker(ben, pack.id)
      const own = yield* upload(ben.id)
      for (const soundMediaId of [voice, missing]) {
        expect(yield* s.add(ben.id, pack.id, own, draft({ soundMediaId })).pipe(Effect.flip)).toBeInstanceOf(NotFound)
        expect(yield* s.update(ben.id, st.id, draft({ soundMediaId })).pipe(Effect.flip)).toBeInstanceOf(NotFound)
      }
      // A copy brings its sound along: its new owner keeps or drops it, though they never uploaded it.
      const annPack = yield* newPack(ann, "link")
      const loud = yield* newSticker(ann, annPack.id, { soundMediaId: voice })
      const { created } = yield* s.copy(ben.id, loud.id, [pack.id])
      const copied = (yield* s.pack(ben.id, pack.id)).stickers.at(-1)!
      expect(copied).toMatchObject({ soundMediaId: voice, soundMs: 100 })
      expect(created).toEqual([copied.id])
      expect(yield* s.update(ben.id, copied.id, draft({ name: "loud", soundMediaId: voice }))).toMatchObject({
        soundMs: 100,
      })
      expect(yield* s.update(ben.id, copied.id, draft())).toMatchObject({ soundMediaId: null, soundMs: null })
    }),
  )

  it.effect("checks the type, size and length of files", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const me = yield* person("ann")
      const pack = yield* newPack(me)
      const attempt = (type: string, bytes?: Uint8Array | string) =>
        Effect.flatMap(upload(me.id, type, bytes, { width: 5, height: 6 }), (id) => s.add(me.id, pack.id, id, draft()))
      const lottie = (extra: object = {}) => JSON.stringify({ v: "5", w: 512, h: 256, layers: [], ...extra })
      expect(yield* attempt("image/png")).toMatchObject({ format: "image", width: 5, height: 6 })
      expect(yield* attempt("image/apng", PNG)).toMatchObject({ format: "image" })
      expect(yield* attempt("video/mp4", "\0\0\0\x18ftypmp42")).toMatchObject({ format: "video" })
      expect(yield* attempt("video/webm", new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1]))).toMatchObject({
        format: "video",
      })
      expect(yield* attempt("application/json", lottie())).toMatchObject({ format: "lottie", width: 512, height: 256 })
      const tooBig = new Uint8Array(MAX_STICKER_BYTES + 1)
      tooBig.set(PNG)
      for (const [type, bytes] of [
        ["image/svg+xml", "<svg/>"],
        ["application/pdf", "pdf"],
        ["image/png", tooBig],
        ["image/apng", "not a png"],
        ["video/mp4", "not a video"],
        ["application/json", "{}"],
        ["application/json", "nope"],
        ["application/json", lottie({ layers: [{ ks: { o: { k: 1, x: "alert(1)" } } }] })],
        ["application/json", lottie({ assets: [{ id: "i", u: "https://spy.test/", p: "a.png" }] })],
        ["application/json", lottie({ fonts: { list: [{ fPath: "https://spy.test/f.css" }] } })],
      ] as const)
        expect(yield* attempt(type, bytes).pipe(Effect.flip), type).toBeInstanceOf(Invalid)

      const pic = yield* upload(me.id)
      const sound = (type: string, durationMs?: number, bytes: Uint8Array | string = "x") =>
        Effect.flatMap(upload(me.id, type, bytes, durationMs === undefined ? {} : { durationMs }), (soundMediaId) =>
          s.add(me.id, pack.id, pic, draft({ soundMediaId })),
        )
      expect(yield* sound("audio/mpeg", MAX_STICKER_SOUND_MS)).toMatchObject({ soundMs: MAX_STICKER_SOUND_MS })
      for (const bad of [
        sound("audio/mpeg", MAX_STICKER_SOUND_MS + 1),
        sound("audio/mpeg"),
        sound("audio/flac", 10),
        sound("audio/mpeg", 10, new Uint8Array(MAX_STICKER_SOUND_BYTES + 1)),
      ])
        expect(yield* Effect.flip(bad)).toBeInstanceOf(Invalid)
    }),
  )

  it.effect("a private sticker works once shown, and never before", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const m = yield* messages
      const [ann, ben, zed] = [yield* person("ann"), yield* person("ben"), yield* person("zed")]
      const pack = yield* newPack(ann)
      const st = yield* newSticker(ann, pack.id)
      const mine = yield* newPack(ben)
      const c = yield* chat(ann, ben)
      const other = yield* chat(ben, zed)
      const text = yield* send(ben.id, c, "hi")
      const madeUp = { ...st, id: newId("st") as StickerId }
      const uses = (x: Sticker) => [
        s.save(ben.id, x.id, true),
        s.copy(ben.id, x.id, [mine.id]),
        big(ben, c, x),
        // A wrong text must not tell a hidden sticker from a missing one either.
        send(ben.id, c, "zz", { stickers: [{ stickerId: x.id, start: 0, end: 2 }] }),
        m.react(ben.id, text.id, "👋", true, x.id),
        m.edit(ben.id, text.id, "👋", [over(x)]),
      ]
      const errors = (x: Sticker) => Effect.forEach(uses(x), (u) => Effect.flip(u as Effect.Effect<unknown, unknown>))
      const hidden = yield* errors(st)
      for (const e of hidden) expect(e).toBeInstanceOf(Forbidden)
      expect(yield* errors(madeUp)).toEqual(hidden)

      const shown = yield* big(ann, c, st)
      for (const u of [s.copy(ben.id, st.id, [mine.id]), big(ben, c, st)]) yield* u as Effect.Effect<unknown, never>
      expect((yield* s.save(ben.id, st.id, true)).saved.map((x) => x.id)).toEqual([st.id])
      // Zed was in neither chat; then Ben reacts with it where Zed reads.
      expect(yield* s.save(zed.id, st.id, true).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      const there = yield* send(zed.id, other, "yo")
      yield* m.react(ben.id, there.id, "👋", true, st.id)
      expect((yield* s.save(zed.id, st.id, true)).saved).toHaveLength(1)
      yield* s.save(zed.id, st.id, false)
      yield* m.react(ben.id, there.id, "👋", false, st.id)
      expect(yield* s.save(zed.id, st.id, true).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      expect(shown.stickers).toEqual([{ sticker: st, start: 0, end: 2 }])
    }),
  )

  it.effect("a deleted message shows its sticker to nobody new; a channel shows it to its readers", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const m = yield* messages
      const [ann, ben, zed] = [yield* person("ann"), yield* person("ben"), yield* person("zed")]
      const st = yield* newSticker(ann, (yield* newPack(ann)).id)
      const c = yield* chat(ann, ben)
      const sent = yield* big(ann, c, st)
      yield* m.delete(ann.id, sent.id)
      expect((yield* m.list(ben.id, c, null, 10))[0]).toMatchObject({ body: "", stickers: [] })
      expect(yield* s.save(ben.id, st.id, true).pipe(Effect.flip)).toBeInstanceOf(Forbidden)

      const channels = yield* ChannelService
      const make = (visibility: "public" | "private") =>
        channels.create(ann.id, {
          name: "News",
          about: null,
          visibility,
          handle: visibility === "public" ? `news_${newId("ch").slice(-8)}` : null,
        } as never)
      const hidden = yield* make("private")
      yield* big(ann, hidden.channel.conversationId, st)
      expect(yield* s.save(zed.id, st.id, true).pipe(Effect.flip)).toBeInstanceOf(Forbidden)
      yield* big(ann, (yield* make("public")).channel.conversationId, st)
      expect((yield* s.save(zed.id, st.id, true)).saved).toHaveLength(1)
    }),
  )

  it.effect("spans are checked, stored in order and returned in every view", () =>
    Effect.gen(function* () {
      const m = yield* messages
      const { people, rooms } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const room = rooms[0]!.conversationId
      const pack = yield* newPack(ann)
      const wave = yield* newSticker(ann, pack.id)
      const fire = yield* newSticker(ann, pack.id, { name: "fire", tags: ["🔥"] })
      const body = "hey 👋🔥 there"
      const spans = [over(fire, 6), over(wave, 4)]
      for (const bad of [
        [over(wave, 0)],
        [over(wave, 6)],
        [over(wave, 100)],
        [{ stickerId: wave.id, start: 4, end: 4 }],
        [{ stickerId: wave.id, start: 6, end: 4 }],
        [over(wave, 4), over(wave, 4)],
        [over(wave, 4), over(fire, 5)],
      ])
        expect(yield* send(ann.id, room, body, { stickers: bad }).pipe(Effect.flip)).toBeInstanceOf(Invalid)

      const seen = yield* listen(ben.id)
      const sent = yield* send(ann.id, room, body, { stickers: spans })
      const want = [
        { sticker: wave, start: 4, end: 6 },
        { sticker: fire, start: 6, end: 8 },
      ]
      const has = (x: Message | undefined) => expect(x?.stickers).toEqual(want)
      has(sent)
      yield* flush
      has(seen.flatMap((e) => (e._tag === "MessageUpserted" && e.message.id === sent.id ? [e.message] : [])).at(-1))
      has((yield* m.list(ben.id, room, null, 10)).at(-1))
      has((yield* m.search(ben.id, room, "there", 10))[0])
      has((yield* m.thread(ben.id, sent.id, null, 10)).root)
      const reply = yield* send(ann.id, room, body, { stickers: spans, threadRootId: sent.id })
      has((yield* m.thread(ben.id, sent.id, null, 10)).replies[0])
      has(reply)
      const pins = yield* PinService
      has((yield* pins.pin(ann.id, sent.id, true, true, false))[0]?.message)
      has((yield* pins.pinned(ben.id, room, null))[0]?.message)
      // Sent before stickers, or without: an empty list.
      expect((yield* send(ann.id, room, "👋")).stickers).toEqual([])
    }),
  )

  it.effect("an edit replaces the spans, and an old fallback stays good after the tags change", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const m = yield* messages
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const c = yield* chat(ann, ben)
      const st = yield* newSticker(ann, (yield* newPack(ann)).id)
      const sent = yield* big(ann, c, st)
      const now = yield* s.update(ann.id, st.id, draft({ tags: ["🔥"] }))
      const [read] = yield* m.list(ben.id, c, null, 10)
      expect(read).toMatchObject({ body: "👋", stickers: [{ start: 0, end: 2, sticker: { tags: ["🔥"] } }] })
      // Edited with the text it was sent with, and with the new fallback; a new message needs the new one.
      const edited = yield* m.edit(ann.id, sent.id, "so 👋 🔥", [over(st, 3), over(now, 6)])
      expect(edited.stickers.map((x) => [x.start, x.end])).toEqual([
        [3, 5],
        [6, 8],
      ])
      expect(yield* m.edit(ann.id, sent.id, "👍", [over({ ...st, tags: ["👍"] })]).pipe(Effect.flip)).toBeInstanceOf(
        Invalid,
      )
      expect(yield* big(ann, c, st).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect((yield* m.edit(ann.id, sent.id, "plain")).stickers).toEqual([])
    }),
  )

  it.effect("an edit without stickers keeps the ones still there; with [] it takes them off", () =>
    Effect.gen(function* () {
      const m = yield* messages
      const s = yield* svc
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const c = yield* chat(ann, ben)
      const st = yield* newSticker(ann, (yield* newPack(ann)).id)
      const sent = yield* send(ann.id, c, "hi 👋", { stickers: [over(st, 3)] })
      // Also after its emoji changed: the text it was sent with is what counts.
      yield* s.update(ann.id, st.id, draft({ tags: ["🔥"] }))
      const at = (x: Message) => x.stickers.map((y) => [y.sticker.id, y.start, y.end])
      expect(at(yield* m.edit(ann.id, sent.id, "hello 👋 you"))).toEqual([[st.id, 6, 8]])
      expect(at(yield* m.edit(ann.id, sent.id, "👋 hello 👋 you"))).toEqual([[st.id, 9, 11]])
      expect(at(yield* m.edit(ann.id, sent.id, "👋 hello 👋 you", []))).toEqual([])
    }),
  )

  it.effect("whoever saved a sticker is told of its new fallback, so their next send fits", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const wave = yield* newSticker(ann, (yield* newPack(ann)).id)
      const c = yield* chat(ann, ben)
      yield* big(ann, c, wave)
      yield* s.save(ben.id, wave.id, true)
      yield* quiet
      const heard = yield* hear(ben)
      yield* s.update(ann.id, wave.id, draft({ tags: ["🥳"] }))
      yield* quiet
      expect(heard.n).toBe(1)
      yield* big(ben, c, (yield* s.library(ben.id)).saved[0]!)
    }),
  )

  it.effect("deleting a sticker or a pack leaves messages, reactions, saved stickers and copies working", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const m = yield* messages
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const c = yield* chat(ann, ben)
      const pack = yield* newPack(ann)
      const [one, two] = [yield* newSticker(ann, pack.id), yield* newSticker(ann, pack.id, { name: "two" })]
      const mine = yield* newPack(ben)
      const sent: Array<MessageId> = []
      for (const st of [one, two]) {
        const msg = yield* big(ann, c, st)
        sent.push(msg.id)
        yield* m.react(ben.id, msg.id, "👋", true, st.id)
        yield* s.save(ben.id, st.id, true)
        yield* s.copy(ben.id, st.id, [mine.id, mine.id])
      }
      yield* s.remove(ann.id, one.id)
      yield* s.deletePack(ann.id, pack.id)

      const list = yield* m.list(ben.id, c, null, 10)
      expect(list.map((x) => x.stickers[0]?.sticker)).toEqual([one, two])
      expect(list.map((x) => x.reactions)).toEqual(
        [one, two].map((sticker) => [{ emoji: "👋", memberIds: [ben.id], sticker }]),
      )
      const lib = yield* s.library(ben.id)
      expect(lib.saved).toEqual([two, one])
      expect(lib.packs[0]!.stickers.map((x) => [x.name, x.mediaId])).toEqual([
        [one.name, one.mediaId],
        [two.name, two.mediaId],
      ])
      // Still usable where it was seen: edit, react, send, forward.
      yield* m.edit(ann.id, sent[0]!, "👋 !", [over(one)])
      yield* m.react(ann.id, sent[0]!, "👋", true, one.id)
      yield* big(ben, c, two)
      expect((yield* s.library(ann.id)).packs).toEqual([])
    }),
  )

  it.effect("two stickers with one fallback and the plain emoji are three reactions", () =>
    Effect.gen(function* () {
      const m = yield* messages
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const c = yield* chat(ann, ben)
      const pack = yield* newPack(ann, "link")
      const [one, two] = [yield* newSticker(ann, pack.id), yield* newSticker(ann, pack.id, { name: "two" })]
      const msg = yield* send(ann.id, c, "hi")
      yield* m.react(ann.id, msg.id, "👋", true)
      yield* m.react(ann.id, msg.id, "👋", true, one.id)
      yield* m.react(ann.id, msg.id, "👋", true, one.id)
      // The fallback is the sticker's, whatever the client says.
      yield* m.react(ann.id, msg.id, "💥", true, two.id)
      const all = yield* m.react(ben.id, msg.id, "👋", true, one.id)
      const kinds = (x: Message) =>
        x.reactions.map((r) => [r.emoji, r.sticker?.id ?? null, r.memberIds.length] as const)
      expect(new Set(kinds(all))).toEqual(
        new Set([
          ["👋", null, 1],
          ["👋", one.id, 2],
          ["👋", two.id, 1],
        ]),
      )
      expect(kinds(yield* m.react(ann.id, msg.id, "👋", false))).toHaveLength(2)
      const left = yield* m.react(ann.id, msg.id, "👋", false, two.id)
      expect(kinds(left)).toEqual([["👋", one.id, 2]])
      const sql = yield* SqlClient.SqlClient
      const rows = yield* sql<{ emoji: string }>`SELECT emoji FROM reactions WHERE message_id = ${msg.id}`
      expect(rows.map((r) => r.emoji)).toEqual(["👋", "👋"])
    }),
  )

  it.effect("a forward copies the stickers, also after their tags changed", () =>
    Effect.gen(function* () {
      const s = yield* svc
      const m = yield* messages
      const [ann, ben, zed] = [yield* person("ann"), yield* person("ben"), yield* person("zed")]
      const st = yield* newSticker(ann, (yield* newPack(ann)).id)
      const c = yield* chat(ann, ben)
      const to = yield* chat(ben, zed)
      const sent = yield* send(ann.id, c, "x 👋", { stickers: [over(st, 2)] })
      yield* s.update(ann.id, st.id, draft({ tags: ["🔥"] }))
      const [copy] = yield* m.forward(ben.id, [sent.id], to, false, "forward-1")
      expect(copy).toMatchObject({ body: "x 👋", stickers: [{ sticker: { id: st.id }, start: 2, end: 4 }] })
      // Zed can now use it.
      expect((yield* s.save(zed.id, st.id, true)).saved).toHaveLength(1)
    }),
  )
})
