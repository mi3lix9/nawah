import { it } from "@effect/vitest"
import type { MediaId, Message, NewContent, PersonId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { ConversationService, groupWith, person, send, TestApp } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MediaService } from "../media/MediaService.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { now } from "../util.ts"
import { pruneMessages } from "./MessagePruner.ts"
import { MessageService } from "./MessageService.ts"
import { PinService } from "./PinService.ts"

const DAY = 24 * 60 * 60_000
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])

/**
 * Time passes for the messages: they get `ms` older. Moving the TestClock by days runs every background loop of the app
 * through them (up to 25 s a day), so only the test of the limit itself does that.
 */
const wait = (ms: number) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql`UPDATE messages SET created_at = created_at - ${ms}, last_reply_at = last_reply_at - ${ms}`,
  )

/** Which of these messages still have a row. */
const left = (...messages: ReadonlyArray<Message>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ id: string }>`SELECT id FROM messages WHERE ${sql.in(
      "id",
      messages.map((m) => m.id),
    )}`
    const ids = new Set(rows.map((r) => r.id))
    return messages.map((m) => ids.has(m.id))
  })

const count = (table: string, column: string, id: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [row] = yield* sql<{ n: number }>`
      SELECT count(*)::int AS n FROM ${sql(table)} WHERE ${sql(column)} = ${id}`
    return row!.n
  })

const upload = (who: PersonId) => Effect.flatMap(MediaService, (m) => m.upload(who, "image/png", PNG, { name: "pic" }))
const album = (mediaId: MediaId): { content: NewContent } => ({
  content: { _tag: "media", items: [{ _tag: "upload", mediaId }] },
})
const stored = (mediaId: string) =>
  Effect.gen(function* () {
    const file = yield* (yield* MediaStore).open(mediaId)
    return { file: file !== null, row: (yield* count("media", "id", mediaId)) === 1 }
  })
const BOTH = { file: true, row: true }
const NEITHER = { file: false, row: false }

const room2 = Effect.map(groupWith(["ann", "ben"]), ({ people, rooms }) => ({
  ann: people[0]!,
  ben: people[1]!,
  cid: rooms[0]!.conversationId,
}))

it.layer(TestApp, { timeout: 120_000 })("MessagePruner", (it) => {
  it.effect("null touches neither the database nor the store", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* room2
      const m = yield* send(ann.id, cid, "old")
      yield* wait(2 * DAY)
      const untouchable = new Proxy(() => {}, {
        get: () => {
          throw new Error("used")
        },
        apply: () => {
          throw new Error("used")
        },
      })
      const deleted = yield* pruneMessages(null).pipe(
        Effect.provideService(SqlClient.SqlClient, untouchable as never),
        Effect.provideService(MediaStore, untouchable as never),
      )
      expect(deleted).toBe(0)
      expect(yield* left(m)).toEqual([true])
    }),
  )

  it.effect(
    "a message goes once it is older than the limit, not at it; seqs go on without a gap",
    () =>
      Effect.gen(function* () {
        const { ann, cid } = yield* room2
        const first = yield* send(ann.id, cid, "first")
        yield* TestClock.adjust(1)
        const second = yield* send(ann.id, cid, "second")
        yield* TestClock.adjust(DAY - 1) // first is exactly a day old
        yield* pruneMessages(1)
        expect(yield* left(first, second)).toEqual([true, true])
        yield* TestClock.adjust(1)
        yield* pruneMessages(1)
        expect(yield* left(first, second)).toEqual([false, true])
        yield* TestClock.adjust(1)
        yield* pruneMessages(1)
        expect(yield* left(second)).toEqual([false])
        const third = yield* send(ann.id, cid, "third")
        expect(third.seq).toBe(second.seq + 1)
      }),
    120_000,
  )

  it.effect("a thread stays whole while its newest reply is young, then goes whole", () =>
    Effect.gen(function* () {
      const { ann, ben, cid } = yield* room2
      const root = yield* send(ann.id, cid, "root")
      const reply = yield* send(ben.id, cid, "reply", { threadRootId: root.id, alsoSentToRoom: true })
      yield* wait(DAY / 2)
      const late = yield* send(ben.id, cid, "late", { threadRootId: root.id })
      yield* wait(DAY / 2 + 1)
      yield* pruneMessages(1)
      expect(yield* left(root, reply, late)).toEqual([true, true, true])
      const thread = yield* (yield* MessageService).thread(ann.id, root.id, null, 50)
      expect([thread.root.replyCount, thread.replies.length]).toEqual([2, 2])

      yield* wait(DAY / 2)
      yield* pruneMessages(1)
      expect(yield* left(root, reply, late)).toEqual([false, false, false])
      expect(yield* count("thread_reads", "root_id", root.id)).toBe(0)
      expect(yield* count("thread_subscriptions", "root_id", root.id)).toBe(0)
    }),
  )

  it.effect("a notice in a thread, which doesn't move its last reply time, keeps it too", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* room2
      const root = yield* send(ann.id, cid, "root")
      const notice = yield* send(ann.id, cid, "notice", { threadRootId: root.id })
      yield* wait(DAY + 1)
      yield* sql`UPDATE messages SET created_at = ${yield* now}, kind = 'system' WHERE id = ${notice.id}`
      yield* pruneMessages(1)
      expect(yield* left(root, notice)).toEqual([true, true])
    }),
  )

  it.effect("small batches: every due message goes, a thread larger than a batch in one piece", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* room2
      yield* wait(2 * DAY)
      yield* pruneMessages(1) // what other tests left
      const all: Array<Message> = []
      for (let i = 0; i < 5; i++) all.push(yield* send(ann.id, cid, `m${i}`))
      for (let i = 0; i < 4; i++) all.push(yield* send(ann.id, cid, `r${i}`, { threadRootId: all[1]!.id }))
      yield* wait(DAY + 1)
      const young = yield* send(ann.id, cid, "young")
      expect(yield* pruneMessages(1, 2)).toBe(9)
      expect(yield* left(...all, young)).toEqual([...all.map(() => false), true])
    }),
  )

  it.effect("a kept message that quotes a deleted one reads as a reply to a deleted message", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const { ann, ben, cid } = yield* room2
      const media = yield* upload(ann.id)
      const quoted = yield* send(ann.id, cid, "secret plan", album(media.id))
      yield* wait(DAY / 2)
      const reply = yield* send(ben.id, cid, "agreed", { replyToId: quoted.id })
      yield* wait(DAY / 2 + 1)
      yield* pruneMessages(1)
      yield* pruneMessages(1) // a second round changes nothing
      const list = yield* messages.list(ann.id, cid, null, 50)
      expect(list.find((m) => m.id === reply.id)!.replyTo).toEqual({
        id: quoted.id,
        authorId: ann.id,
        excerpt: "",
        deleted: true,
      })
      // Nothing of it is left but the empty row.
      const row = list.find((m) => m.id === quoted.id)!
      expect([row.body, row.content, row.deletedAt !== null]).toEqual(["", null, true])
      expect(yield* stored(media.id)).toEqual(NEITHER)

      yield* wait(DAY / 2)
      yield* pruneMessages(1) // the reply goes, and with it the last quote
      yield* pruneMessages(1)
      expect(yield* left(quoted, reply)).toEqual([false, false])
    }),
  )

  it.effect("a file goes with the last message, story or preview that uses it", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* room2
      const [shared, story, preview, alone] = [
        yield* upload(ann.id),
        yield* upload(ann.id),
        yield* upload(ann.id),
        yield* upload(ann.id),
      ]
      for (const m of [shared, story, preview, alone]) yield* send(ann.id, cid, "", album(m!.id))
      const t = yield* now
      yield* sql`INSERT INTO stories (id, owner_kind, owner_id, author_id, content_kind, media_id, created_at, expires_at)
                 VALUES (${`s_${story!.id}`}, 'person', ${ann.id}, ${ann.id}, 'media', ${story!.id}, ${t}, ${t + DAY})`
      yield* sql`INSERT INTO link_previews (url, ok, image_media_id, fetched_at)
                 VALUES (${`https://x.test/${preview!.id}`}, true, ${preview!.id}, ${t})`
      yield* wait(DAY / 2)
      const copy = yield* send(ann.id, cid, "again", album(shared!.id))
      yield* wait(DAY / 2 + 1)
      yield* pruneMessages(1)
      expect(yield* stored(shared!.id)).toEqual(BOTH)
      expect(yield* stored(story!.id)).toEqual(BOTH)
      expect(yield* stored(preview!.id)).toEqual(BOTH)
      expect(yield* stored(alone!.id)).toEqual(NEITHER)

      yield* wait(DAY / 2)
      yield* pruneMessages(1)
      expect(yield* left(copy)).toEqual([false])
      expect(yield* stored(shared!.id)).toEqual(NEITHER)
    }),
  )

  it.effect("a sticker's file and sound outlive the messages that sent them", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* room2
      const stickers = yield* StickerService
      const pic = yield* upload(ann.id)
      const sound = yield* (yield* MediaService).upload(ann.id, "audio/aac", PNG, { name: "s", durationMs: 900 })
      const sent = [yield* send(ann.id, cid, "", album(pic.id)), yield* send(ann.id, cid, "", album(sound.id))]
      const pack = yield* stickers.createPack(ann.id, "Mine", "private", null)
      const st = yield* stickers.add(ann.id, pack.id, pic.id, { name: "wave", tags: ["👋"], soundMediaId: sound.id })
      const used = yield* send(ann.id, cid, "👋", { stickers: [{ stickerId: st.id, start: 0, end: 2 }] })
      yield* wait(2 * DAY)
      yield* pruneMessages(1)
      expect(yield* left(...sent, used)).toEqual([false, false, false])
      expect([yield* stored(pic.id), yield* stored(sound.id)]).toEqual([BOTH, BOTH])
    }),
  )

  it.effect("a file the store fails to delete doesn't stop the round and is tried again", () =>
    Effect.gen(function* () {
      const { ann, cid } = yield* room2
      const store = yield* MediaStore
      const [bad, good] = [yield* upload(ann.id), yield* upload(ann.id)]
      const sent = [yield* send(ann.id, cid, "", album(bad.id)), yield* send(ann.id, cid, "", album(good.id))]
      yield* wait(DAY + 1)
      yield* pruneMessages(1).pipe(
        Effect.provideService(
          MediaStore,
          MediaStore.of({
            ...store,
            delete: (key) => (key === bad.id ? Effect.die("bucket down") : store.delete(key)),
          }),
        ),
      )
      expect(yield* left(...sent)).toEqual([false, false])
      expect(yield* stored(good.id)).toEqual(NEITHER)
      expect(yield* stored(bad.id)).toEqual({ file: true, row: false })
      yield* pruneMessages(1)
      expect(yield* stored(bad.id)).toEqual(NEITHER)
      expect(yield* count("media_trash", "storage_key", bad.id)).toBe(0)
    }),
  )

  it.effect("pins, votes, reactions and Inbox items go with their message; read marks and home rows stay right", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const conversation = yield* conversations.openInvitedChat(ann.id, ben.id)
      const cid = conversation.id
      const poll = yield* send(ann.id, cid, "", {
        content: {
          _tag: "poll",
          poll: {
            question: "Lunch?",
            options: [
              { id: "a", text: "Yes" },
              { id: "b", text: "No" },
            ],
            multiple: false,
            anonymous: false,
          },
        } as never,
      })
      yield* messages.vote(ben.id, poll.id, ["a" as never])
      yield* messages.react(ben.id, poll.id, "👍", true)
      yield* (yield* PinService).pin(ann.id, poll.id, true, true, false)
      const quote = yield* send(ben.id, cid, "me too", { replyToId: poll.id }) // an Inbox item for ann
      expect(yield* count("inbox_items", "message_id", quote.id)).toBe(1)
      const before = (yield* conversations.conversationRow(ann.id, cid))!
      expect(before.type === "conversation" && before.unread).toBe(true)

      yield* wait(DAY + 1)
      yield* pruneMessages(1)
      expect(yield* left(poll, quote)).toEqual([false, false])
      for (const table of ["poll_votes", "reactions", "message_pins", "inbox_items"])
        expect([table, yield* count(table, "message_id", poll.id)]).toEqual([table, 0])
      expect(yield* count("inbox_items", "message_id", quote.id)).toBe(0)
      expect((yield* (yield* InboxService).list(ann.id, null, 50)).length).toBe(0)
      const row = yield* conversations.conversationRow(ann.id, cid)
      expect(row).toMatchObject({ type: "conversation", lastMessage: null, unread: false, mentioned: false })
      expect(yield* messages.list(ann.id, cid, null, 50)).toEqual([])
    }),
  )

  it.effect("a chat with something still unread stays unread", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const conversation = yield* conversations.openInvitedChat(ann.id, ben.id)
      yield* send(ann.id, conversation.id, "old")
      yield* wait(DAY / 2)
      yield* send(ann.id, conversation.id, "young")
      yield* wait(DAY / 2 + 1)
      yield* pruneMessages(1)
      const row = yield* conversations.conversationRow(ben.id, conversation.id)
      expect(row).toMatchObject({ unread: true, lastMessage: { body: "young" } })
    }),
  )

  it.effect("a saved post goes from Saved", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const ann = yield* person("ann")
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: null,
        about: null,
        visibility: "private",
      })
      const cid = channel.conversationId
      const post = yield* send(ann.id, cid, "post")
      yield* channels.setSavedPost(ann.id, post.id, true)
      expect(yield* channels.savedPostIds(ann.id)).toEqual([post.id])
      yield* wait(DAY + 1)
      yield* pruneMessages(1)
      expect(yield* left(post)).toEqual([false])
      expect(yield* channels.savedPostIds(ann.id)).toEqual([])
    }),
  )

  it.effect("a message that streams, or whose Bot turn or Approval is open, stays with its thread until it ends", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { ann, cid } = yield* room2
      const { bot, connectorId } = yield* botWorld()
      const t = yield* now
      const turn = (id: string, trigger: Message, state: string) =>
        sql`INSERT INTO bot_turns (id, bot_id, conversation_id, trigger_message_id, state, started_at, connector_id)
            VALUES (${id}, ${bot.id}, ${cid}, ${trigger.id}, ${state}, ${t}, ${connectorId})`
      const id = (name: string) => `${name}_${bot.id}`

      const streaming = yield* send(ann.id, cid, "streams")
      yield* sql`UPDATE messages SET streaming = true WHERE id = ${streaming.id}`
      const running = yield* send(ann.id, cid, "runs")
      yield* turn(id("t_run"), running, "running")
      const root = yield* send(ann.id, cid, "root of an open Approval")
      const card = yield* send(ann.id, cid, "Needs approval", { threadRootId: root.id })
      yield* turn(id("t_ask"), root, "completed")
      yield* sql`INSERT INTO approvals (id, bot_id, turn_id, conversation_id, t3_request_id, tool, summary, state, created_at)
                 VALUES (${id("a")}, ${bot.id}, ${id("t_ask")}, ${cid}, 'nawah:ask', 'ask', 'May I?', 'pending', ${t})`
      yield* sql`UPDATE messages SET kind = 'approval', ref = ${id("a")} WHERE id = ${card.id}`
      yield* sql`INSERT INTO inbox_items (id, person_id, kind, actor_id, conversation_id, approval_id, preview, created_at)
                 VALUES (${id("i")}, ${ann.id}, 'approval', ${bot.id}, ${cid}, ${id("a")}, 'May I?', ${t})`
      const done = yield* send(ann.id, cid, "done")
      yield* turn(id("t_done"), done, "completed")

      yield* wait(DAY + 1)
      yield* pruneMessages(1)
      expect(yield* left(streaming, running, root, card, done)).toEqual([true, true, true, true, false])

      yield* sql`UPDATE messages SET streaming = false WHERE id = ${streaming.id}`
      yield* sql`UPDATE bot_turns SET state = 'completed' WHERE id = ${id("t_run")}`
      yield* sql`UPDATE approvals SET state = 'allowed' WHERE id = ${id("a")}`
      yield* pruneMessages(1)
      expect(yield* left(streaming, running, root, card)).toEqual([false, false, false, false])
      expect(yield* count("approvals", "id", id("a"))).toBe(0)
      expect(yield* count("inbox_items", "approval_id", id("a"))).toBe(0)
    }),
  )
})
