import { it } from "@effect/vitest"
import type { ConversationId, MediaId, Message, NewContent, PersonId } from "@nawah/contracts"
import { Effect, Fiber } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { groupWith, person, send, TestApp } from "../../test/support.ts"
import { BotService } from "../bots/BotService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { dropDeletedMessageFiles } from "../db/migrations/0070_data_cleanup.ts"
import { GroupService } from "../groups/GroupService.ts"
import { accountPhotoKey, PhotoStore } from "../groups/PhotoStore.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { StoryService } from "../stories/StoryService.ts"
import { now } from "../util.ts"
import { eraseFilesOf } from "./erase.ts"
import { MediaService } from "./MediaService.ts"
import { MediaStore } from "./MediaStore.ts"
import { FIRST, sweepMedia, sweepRounds, UNSENT_MS } from "./MediaSweeper.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])

const upload = (who: string, type = "image/png") =>
  Effect.map(
    Effect.flatMap(MediaService, (m) => m.upload(who, type, PNG, { name: "pic", durationMs: 900 })),
    (m) => m.id,
  )
const album = (...ids: ReadonlyArray<MediaId>): { content: NewContent } => ({
  content: { _tag: "media", items: ids.map((mediaId) => ({ _tag: "upload", mediaId })) as never },
})
/** Of these files, those that still have a row or stored bytes once the hourly round has been. */
const left = (...ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const store = yield* MediaStore
    yield* emptyTrash()
    const rows = new Set(
      (yield* sql<{ id: string }>`SELECT id FROM media WHERE id = ANY(${ids}::text[])`).map((r) => r.id),
    )
    return yield* Effect.filter(ids, (id) => Effect.map(store.open(id), (file) => file !== null || rows.has(id)))
  })
/** These files were uploaded `ms` ago. */
const aged = (ms: number, ...ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`UPDATE media SET created_at = ${(yield* now) - ms} WHERE id = ANY(${ids}::text[])`
  })
const old = (...ids: ReadonlyArray<string>) => aged(UNSENT_MS + 1, ...ids)

const world = Effect.map(groupWith(["ann", "ben"]), ({ people, rooms, group }) => ({
  ann: people[0]!,
  ben: people[1]!,
  group,
  cid: rooms[0]!.conversationId,
}))
/** `alone` is only in the message; `shared` also in a forward that stays elsewhere. */
const sentTwice = (author: PersonId, cid: ConversationId, opts: { threadRootId?: Message["id"] } = {}) =>
  Effect.gen(function* () {
    const [alone, shared] = [yield* upload(author), yield* upload(author)]
    const message = yield* send(author, cid, "two", { ...album(alone, shared), ...opts })
    const only = yield* send(author, cid, "one", { ...album(shared), ...opts })
    const elsewhere = yield* world
    const messages = yield* MessageService
    const sql = yield* SqlClient.SqlClient
    // Into a Group the author is in.
    yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${elsewhere.cid}, ${author}) ON CONFLICT DO NOTHING`
    const [{ groupId }] = (yield* sql<{ groupId: string }>`
      SELECT group_id FROM conversations WHERE id = ${elsewhere.cid}`) as [{ groupId: string }]
    yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${groupId}, ${author}, 'member', 0)`
    const [copy] = yield* messages.forward(author, [only.id], elsewhere.cid, false, `f_${only.id}`)
    return { alone, shared, message, only, copy: copy!, keeper: elsewhere.ann }
  })

it.layer(TestApp, { timeout: 120_000 })("files of what is deleted", (it) => {
  it.effect("a message takes its file; a forwarded one stays until the forward is deleted too", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, cid } = yield* world
      const f = yield* sentTwice(ann.id, cid)
      yield* messages.delete(ann.id, f.message.id)
      yield* messages.delete(ann.id, f.only.id)
      expect(yield* left(f.alone, f.shared)).toEqual([f.shared])
      yield* messages.delete(ann.id, f.copy.id)
      expect(yield* left(f.shared)).toEqual([])
    }),
  )

  it.effect("the last item of an album takes the message and its file", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, cid } = yield* world
      const file = yield* upload(ann.id)
      const m = yield* send(ann.id, cid, "", album(file))
      expect((yield* messages.deleteItem(ann.id, m.id, file)).deletedAt).not.toBeNull()
      expect(yield* left(file)).toEqual([])
    }),
  )

  it.effect("a Thread's replies, and not the message it hangs on", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* world
      const kept = yield* upload(ann.id)
      const root = yield* send(ann.id, cid, "root", album(kept))
      const f = yield* sentTwice(ann.id, cid, { threadRootId: root.id })
      yield* (yield* ThreadService).delete(ann.id, root.id)
      expect(yield* left(kept, f.alone, f.shared)).toEqual([kept, f.shared])
    }),
  )

  it.effect("a Room", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { ann, group } = yield* world
      const room = yield* groups.createRoom(ann.id, group.id, "second", null, null, null)
      const f = yield* sentTwice(ann.id, room.conversationId)
      yield* groups.deleteRoom(ann.id, room.id)
      expect(yield* left(f.alone, f.shared)).toEqual([f.shared])
    }),
  )

  it.effect("a Channel, its comments' files and its photo too", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const photos = yield* PhotoStore
      const ann = yield* person("ann")
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: null,
        about: null,
        visibility: "private",
      })
      yield* photos.put(`channels/${channel.id}`, PNG)
      const f = yield* sentTwice(ann.id, channel.conversationId)
      const comment = yield* upload(ann.id)
      yield* send(ann.id, channel.conversationId, "", { ...album(comment), threadRootId: f.message.id })
      yield* channels.delete(ann.id, channel.id)
      expect(yield* left(f.alone, f.shared, comment)).toEqual([f.shared])
      expect(yield* photos.get(`channels/${channel.id}`)).toBeNull()
    }),
  )

  it.effect("a Bot: its Bot Chats and its photo", () =>
    Effect.gen(function* () {
      const bots = yield* BotService
      const photos = yield* PhotoStore
      const { bot, owner } = yield* botWorld()
      const data = Buffer.from(PNG).toString("base64")
      yield* (yield* AccountPhotos).setBot(owner.id, bot.id, { contentType: "image/png", data })
      const chat = yield* bots.openChat(owner.id, bot.id)
      const f = yield* sentTwice(owner.id, chat.id)
      expect(yield* photos.get(accountPhotoKey(bot.id))).not.toBeNull()
      yield* bots.remove(owner.id, bot.id)
      expect(yield* left(f.alone, f.shared)).toEqual([f.shared])
      expect(yield* photos.get(accountPhotoKey(bot.id))).toBeNull()
    }),
  )

  it.effect("a replaced sticker sound goes; the picture and the new sound stay, for a deleted sticker too", () =>
    Effect.gen(function* () {
      const stickers = yield* StickerService
      const ann = yield* person("ann")
      const [pic, first, second] = [
        yield* upload(ann.id),
        yield* upload(ann.id, "audio/aac"),
        yield* upload(ann.id, "audio/aac"),
      ]
      const pack = yield* stickers.createPack(ann.id, "Mine", "private", null)
      const draft = { name: "wave", tags: ["👋"] }
      const sticker = yield* stickers.add(ann.id, pack.id, pic, { ...draft, soundMediaId: first })
      yield* stickers.update(ann.id, sticker.id, { ...draft, soundMediaId: second })
      expect(yield* left(pic, first, second)).toEqual([pic, second])
      yield* stickers.remove(ann.id, sticker.id)
      yield* old(pic, second)
      yield* sweepMedia(FIRST)
      expect(yield* left(pic, second)).toEqual([pic, second])
    }),
  )

  it.effect("what a member leaves behind: eraseFilesOf takes all of theirs, and nothing others still show", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, ben, cid } = yield* world
      const [sent, unsent, story, bens] = [
        yield* upload(ann.id),
        yield* upload(ann.id),
        yield* upload(ann.id),
        yield* upload(ben.id),
      ]
      yield* send(ann.id, cid, "", album(sent))
      yield* send(ben.id, cid, "", album(bens))
      const f = yield* sentTwice(ann.id, cid)
      yield* sql`UPDATE messages SET author_id = ${f.keeper.id} WHERE id = ${f.copy.id}` // someone else forwarded it
      yield* (yield* StoryService).post(ann.id, {
        content: { _tag: "media", mediaId: story },
        caption: "",
        audience: { _tag: "closeFriends" },
        groupId: null,
        hours: 24,
        keepOnProfile: true,
        allowSaving: true,
      })
      yield* sql.withTransaction(eraseFilesOf(ann.id))
      expect(yield* left(sent, unsent, story, bens, f.alone, f.shared)).toEqual([bens, f.shared])
      expect(yield* sql`SELECT 1 FROM stories WHERE author_id = ${ann.id}`).toEqual([])
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("MediaSweeper", (it) => {
  it.effect("an upload that was never sent goes after 24 hours, not at them; what is in use stays", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* world
      const [unsent, young, used, story] = [
        yield* upload(ann.id),
        yield* upload(ann.id),
        yield* upload(ann.id),
        yield* upload(ann.id),
      ]
      yield* send(ann.id, cid, "", album(used))
      yield* (yield* StoryService).post(ann.id, {
        content: { _tag: "media", mediaId: story },
        caption: "",
        audience: { _tag: "closeFriends" },
        groupId: null,
        hours: 24,
        keepOnProfile: false,
        allowSaving: true,
      })
      yield* old(unsent, used, story)
      yield* aged(UNSENT_MS, young)
      expect((yield* sweepMedia(FIRST)).trashed).toBe(1)
      expect((yield* sweepMedia(FIRST)).trashed).toBe(0) // a second round changes nothing
      expect(yield* left(unsent, young, used, story)).toEqual([young, used, story])
    }),
  )

  it.effect("leftovers from before: a message that was deleted while its file stayed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* world
      const file = yield* upload(ann.id)
      const m = yield* send(ann.id, cid, "", album(file))
      // As `MessageService.delete` did it, which left `message_media` in place.
      yield* sql`UPDATE messages SET body = '', content = NULL, deleted_at = ${yield* now} WHERE id = ${m.id}`
      yield* old(file)
      yield* dropDeletedMessageFiles // what the migration does
      yield* sweepMedia(FIRST)
      expect(yield* left(file)).toEqual([])
    }),
  )

  it.effect("a file a Bot asks to send stays while its Approval is open", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* world
      const { bot, connectorId } = yield* botWorld()
      const file = yield* upload(bot.id)
      const trigger = yield* send(ann.id, cid, "go")
      const id = (name: string) => `${name}_${bot.id}`
      yield* sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, started_at, connector_id)
                 VALUES (${id("t")}, ${bot.id}, ${cid}, ${trigger.id}, 'awaiting-approval', 0, ${connectorId})`
      yield* sql`INSERT INTO approvals (id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, state, created_at, action)
                 VALUES (${id("a")}, ${bot.id}, ${id("t")}, ${cid}, 'nawah:x', 'messages_send', 'Send?', 'pending', 0,
                         ${JSON.stringify({ input: { content: album(file).content } })})`
      yield* old(file)
      yield* sweepMedia(FIRST)
      expect(yield* left(file)).toEqual([file])
      yield* sql`UPDATE approvals SET state = 'denied' WHERE id = ${id("a")}`
      yield* sweepMedia(FIRST)
      expect(yield* left(file)).toEqual([])
    }),
  )

  it.effect("small pages find every unused file among used ones, and the next round goes on from there", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* world
      const files = yield* Effect.forEach(Array.from({ length: 7 }), () => upload(ann.id))
      const used = files.filter((_, i) => i % 3 === 0)
      yield* send(ann.id, cid, "", album(...used))
      yield* old(...files) // all of one age: only the id tells them apart
      const first = yield* sweepMedia(FIRST, 2)
      expect(first.trashed).toBe(4)
      expect((yield* left(...files)).sort()).toEqual([...used].sort())

      // One that turns old since is after the cursor, one from before it waits for the daily walk.
      const [late, early] = [yield* upload(ann.id), yield* upload(ann.id)]
      yield* aged(UNSENT_MS + 0.5, late)
      yield* aged(UNSENT_MS * 2, early)
      expect((yield* sweepMedia(first.next, 2)).trashed).toBe(1)
      expect(yield* left(late, early)).toEqual([early])
      expect(yield* yield* sweepRounds).toBe(1) // the first round of a runner walks the whole table
      expect(yield* left(early)).toEqual([])
    }),
  )

  it.effect("a send and the sweep at once: the file stays with the message, or the send says it is gone", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* world
      for (let i = 0; i < 10; i++) {
        const file = yield* upload(ann.id)
        yield* old(file)
        const sending = yield* Effect.forkChild(Effect.result(send(ann.id, cid, "", album(file))))
        yield* sweepMedia(FIRST)
        const sent = yield* Fiber.join(sending)
        if (sent._tag === "Failure") expect(sent.failure).toMatchObject({ _tag: "NotFound", what: "media" })
        expect(yield* left(file)).toEqual(sent._tag === "Success" ? [file] : [])
      }
      // While a send holds the file, the sweep waits and then sees it is in use.
      const file = yield* upload(ann.id)
      const m = yield* send(ann.id, cid, "plain")
      yield* old(file)
      const swept = yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`INSERT INTO message_media (message_id, media_id) VALUES (${m.id}, ${file})`
          const sweeping = yield* Effect.forkDetach(
            sweepMedia(FIRST).pipe(Effect.provideService(SqlClient.SqlClient, sql)),
          )
          yield* Effect.promise(() => new Promise((done) => setTimeout(done, 200)))
          return sweeping
        }),
      )
      yield* Fiber.join(swept)
      expect(yield* left(file)).toEqual([file])
    }),
  )
})

/** A JPEG as far as its parts go, with a place in it. */
const segment = (marker: number, body: string) => {
  const size = body.length + 2
  return `\xff${String.fromCharCode(marker, size >> 8, size & 255)}${body}`
}
const bytes = (latin: string) => new Uint8Array(Buffer.from(latin, "latin1"))
const PICTURE = `${segment(0xc0, "frame")}${segment(0xda, "scan")}pixels\xff\xd9`
const JPEG = bytes(`\xff\xd8${segment(0xe1, "http://ns.adobe.com/xap/1.0/\0SecretPlace")}${PICTURE}`)

it.layer(TestApp, { timeout: 120_000 })("hidden metadata of an upload", (it) => {
  const read = (id: string) =>
    Effect.gen(function* () {
      const file = (yield* (yield* MediaStore).open(id))!
      return Buffer.from(yield* Effect.promise(() => file.slice(0, file.size).arrayBuffer())).toString("latin1")
    })

  it.effect("a photo and a video lose it, and their size is the stored one's; a File stays byte for byte", () =>
    Effect.gen(function* () {
      const media = yield* MediaService
      const ann = yield* person("ann")
      const photo = yield* media.upload(ann.id, "image/jpeg", JPEG, { name: "p.jpg" })
      expect(yield* read(photo.id)).toBe(`\xff\xd8${PICTURE}`)
      expect(photo.size).toBe(PICTURE.length + 2)

      const film = bytes("\0\0\0\x19moov\0\0\0\x11udtaSecretGPS")
      const video = yield* media.upload(ann.id, "video/quicktime", film, { name: "v.mov", durationMs: 1 })
      expect(yield* read(video.id)).toBe("\0\0\0\x19moov\0\0\0\x11free\0\0\0\0\0\0\0\0\0")

      for (const [type, sent] of [
        ["image/jpeg", JPEG],
        ["video/quicktime", film],
      ] as const) {
        const file = yield* media.upload(ann.id, type, sent, { name: "f", kind: "file" })
        expect(yield* read(file.id)).toBe(Buffer.from(sent).toString("latin1"))
        expect(file.kind).toBe("file")
      }
      // Not a type the server can check: only ever a File.
      const heic = yield* media.upload(ann.id, "image/heic", film, { name: "h.heic", kind: "image" })
      expect([heic.kind, yield* read(heic.id)]).toEqual(["file", Buffer.from(film).toString("latin1")])
    }),
  )

  it.effect("one that can't be read is stored as it came", () =>
    Effect.gen(function* () {
      const media = yield* MediaService
      const ann = yield* person("ann")
      for (const type of ["image/png", "video/mp4"]) {
        const m = yield* media.upload(ann.id, type, PNG, { name: "x", durationMs: 1 })
        expect(yield* read(m.id)).toBe(Buffer.from(PNG).toString("latin1"))
      }
    }),
  )

  it.effect("a profile photo loses it too", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const data = Buffer.from(JPEG).toString("base64")
      yield* (yield* AccountPhotos).setMine(ann.id, { contentType: "image/jpeg", data })
      const stored = yield* (yield* PhotoStore).get(accountPhotoKey(ann.id))
      expect(Buffer.from(stored!).toString("latin1")).toBe(`\xff\xd8${PICTURE}`)
    }),
  )
})
