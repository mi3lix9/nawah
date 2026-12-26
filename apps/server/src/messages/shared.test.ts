import { it } from "@effect/vitest"
import type { ConversationId, NewContent, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { MediaService } from "../media/MediaService.ts"
import { HideService } from "./HideService.ts"
import { MessageService } from "./MessageService.ts"

const upload = (who: PersonId, kind: "video" | "file" | "audio" | "voice", name = "x") =>
  Effect.flatMap(MediaService, (m) =>
    m.upload(
      who,
      kind === "file" ? "text/plain" : kind === "video" ? "video/mp4" : "audio/ogg",
      new TextEncoder().encode(`${name}${Math.random()}`),
      { name, kind },
    ),
  )
const album = (...ids: ReadonlyArray<string>): NewContent => ({
  _tag: "media",
  items: ids.map((mediaId) => ({ _tag: "upload", mediaId: mediaId as never })) as never,
})
const room = Effect.map(groupWith(["ann", "ben"]), (g) => ({
  ann: g.people[0]!,
  ben: g.people[1]!,
  cid: g.rooms[0]!.conversationId,
}))
const sharedIds = (me: PersonId, cid: ConversationId, kind: "photos" | "files" | "links" | "voice", before?: number) =>
  Effect.flatMap(MessageService, (m) => m.shared(me, cid, kind, before ?? null, 2)).pipe(
    Effect.map((l) => l.map((m) => m.id)),
  )

it.layer(TestApp, { timeout: 120_000 })("messages.shared", (it) => {
  it.effect("each kind has its own list, newest first, in pages, Thread replies too", () =>
    Effect.gen(function* () {
      const { ann, ben, cid } = yield* room
      const post = (kind: "video" | "file" | "audio" | "voice", threadRootId: string | null = null) =>
        Effect.flatMap(upload(ann.id, kind), (m) =>
          send(ann.id, cid, "", { content: album(m.id), threadRootId: threadRootId as never }),
        )
      const v1 = yield* post("video")
      const f1 = yield* post("file")
      const v2 = yield* post("video", v1.id)
      const a1 = yield* post("audio")
      const voice = yield* post("voice")
      const v3 = yield* post("video")
      const link = yield* send(ann.id, cid, "see https://nawah.test/a.")
      yield* send(ann.id, cid, "code `https://nawah.test/b` only")
      expect(yield* sharedIds(ben.id, cid, "photos")).toEqual([v3.id, v2.id])
      expect(yield* sharedIds(ben.id, cid, "photos", v2.seq)).toEqual([v1.id])
      expect(yield* sharedIds(ben.id, cid, "files")).toEqual([a1.id, f1.id])
      expect(yield* sharedIds(ben.id, cid, "voice")).toEqual([voice.id])
      expect(yield* sharedIds(ben.id, cid, "links")).toEqual([link.id])
    }),
  )

  it.effect("follows edits, deletes and what I hid; refused to whoever can't list the conversation", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* room
      const m = yield* send(ann.id, cid, "plain")
      yield* messages.edit(ann.id, m.id, "now https://nawah.test/x")
      expect(yield* sharedIds(ben.id, cid, "links")).toEqual([m.id])
      yield* messages.edit(ann.id, m.id, "plain again")
      expect(yield* sharedIds(ben.id, cid, "links")).toEqual([])
      const file = yield* upload(ann.id, "file")
      const f = yield* send(ann.id, cid, "https://nawah.test/y", { content: album(file.id) })
      expect(yield* sharedIds(ben.id, cid, "links")).toEqual([f.id])
      yield* (yield* HideService).hide(ben.id, [f.id])
      expect(yield* sharedIds(ben.id, cid, "files")).toEqual([])
      expect(yield* sharedIds(ann.id, cid, "files")).toEqual([f.id])
      yield* messages.delete(ann.id, f.id)
      expect(yield* sharedIds(ann.id, cid, "files")).toEqual([])
      const cy = yield* person("cy")
      expect((yield* Effect.flip(messages.shared(cy.id, cid, "photos", null, 10)))._tag).toBe("Forbidden")
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("messages.deleteItem", (it) => {
  it.effect("takes one item out for everyone, its file with it; the last one deletes the message", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* room
      const [a, b] = [yield* upload(ann.id, "video", "a"), yield* upload(ann.id, "video", "b")]
      const m = yield* send(ann.id, cid, "trip", { content: album(a.id, b.id) })
      const benSees = yield* listen(ben.id)
      const left = yield* messages.deleteItem(ann.id, m.id, a.id)
      expect(left).toMatchObject({ body: "trip", deletedAt: null, content: { items: [{ id: b.id }] } })
      yield* flush
      expect(benSees).toMatchObject([{ _tag: "MessageUpserted", message: { content: { items: [{ id: b.id }] } } }])
      expect((yield* Effect.flip(messages.deleteItem(ann.id, m.id, a.id)))._tag).toBe("NotFound")
      const gone = yield* messages.deleteItem(ann.id, m.id, b.id)
      expect(gone).toMatchObject({ content: null, body: "" })
      expect(gone.deletedAt).not.toBeNull()
    }),
  )

  it.effect("the file goes for good with the item, the last one too, unless something else still shows it", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* room
      const [a, b, both] = [
        yield* upload(ann.id, "video", "a"),
        yield* upload(ann.id, "video", "b"),
        yield* upload(ann.id, "video", "both"),
      ]
      const keys = new Map(
        (yield* sql<{ id: string; storageKey: string }>`
          SELECT id, storage_key FROM media WHERE ${sql.in("id", [a.id, b.id, both.id])}`).map((r) => [
          r.id,
          r.storageKey,
        ]),
      )
      const left = Effect.gen(function* () {
        const rows = yield* sql<{ id: string }>`SELECT id FROM media WHERE ${sql.in("id", [a.id, b.id, both.id])}`
        const trash = yield* sql<{ storageKey: string }>`
          SELECT storage_key FROM media_trash WHERE ${sql.in("storage_key", [...keys.values()])}`
        return { kept: rows.map((r) => r.id).sort(), trashed: trash.map((r) => r.storageKey).sort() }
      })
      const m = yield* send(ann.id, cid, "", { content: album(a.id, both.id, b.id) })
      const other = yield* send(ann.id, cid, "", { content: album(both.id) })
      yield* messages.deleteItem(ann.id, m.id, a.id)
      expect(yield* left).toEqual({ kept: [b.id, both.id].sort(), trashed: [keys.get(a.id)] })
      yield* messages.deleteItem(ann.id, m.id, both.id)
      expect(yield* left).toEqual({ kept: [b.id, both.id].sort(), trashed: [keys.get(a.id)] })
      yield* messages.deleteItem(ann.id, m.id, b.id)
      expect(yield* left).toEqual({ kept: [both.id], trashed: [keys.get(a.id), keys.get(b.id)].sort() })
      expect((yield* messages.list(ann.id, cid, null, 10)).find((x) => x.id === other.id)).toMatchObject({
        content: { items: [{ id: both.id }] },
      })
    }),
  )

  it.effect("two at once never leave an empty album", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, cid } = yield* room
      const [a, b] = [yield* upload(ann.id, "video", "a"), yield* upload(ann.id, "video", "b")]
      const m = yield* send(ann.id, cid, "", { content: album(a.id, b.id) })
      yield* Effect.all([messages.deleteItem(ann.id, m.id, a.id), messages.deleteItem(ann.id, m.id, b.id)], {
        concurrency: 2,
      })
      const [after] = yield* messages.list(ann.id, cid, null, 10)
      expect(after!.deletedAt).not.toBeNull()
    }),
  )

  it.effect("the author only, even against the Group's owner; Invalid without an album", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* room
      const a = yield* upload(ben.id, "video")
      const m = yield* send(ben.id, cid, "", { content: album(a.id) })
      expect((yield* Effect.flip(messages.deleteItem(ann.id, m.id, a.id)))._tag).toBe("Forbidden")
      const text = yield* send(ben.id, cid, "text")
      expect((yield* Effect.flip(messages.deleteItem(ben.id, text.id, a.id)))._tag).toBe("Invalid")
    }),
  )
})
