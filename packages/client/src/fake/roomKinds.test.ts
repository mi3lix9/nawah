import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { NawahClient } from "../NawahClient.ts"
import { layerFake } from "./backend.ts"
import { FakeDb } from "./db.ts"

const T0 = 1_760_000_000_000
const world = () => {
  const db = new FakeDb(() => T0)
  return { db, layer: layerFake(db) }
}
const roomOf = (db: FakeDb, groupId: string, name: string) =>
  db.groupInfo(groupId).rooms.find((r) => r.room.name === name)!
const fails = <A, E extends { _tag: string }, R>(e: Effect.Effect<A, E, R>) =>
  Effect.flip(e).pipe(Effect.map((x) => x._tag))

describe("room kinds in the fake", () => {
  it.effect("createRoom keeps the kind; an Announcements room denies @everyone SendMessages", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const plain = yield* call("groups.createRoom", {
        groupId: "g_team" as never,
        name: "plain",
        sectionId: null,
        topic: null,
      })
      assert.strictEqual(plain.kind, "chat")
      const forum = yield* call("groups.createRoom", {
        groupId: "g_team" as never,
        name: "ask",
        sectionId: null,
        topic: null,
        kind: "forum",
      })
      assert.deepStrictEqual([forum.kind, forum.tags], ["forum", []])
      const ann = yield* call("groups.createRoom", {
        groupId: "g_team" as never,
        name: "notices",
        sectionId: null,
        topic: null,
        kind: "announcements",
      })
      const everyone = db.roleBook.rolesOf("g_team").find((r) => r.everyone)!
      const rows = yield* call("overwrites.get", { scope: { kind: "room", id: ann.id } })
      assert.deepStrictEqual(rows.find((o) => o.target.id === everyone.id)?.deny, ["SendMessages"])
    }).pipe(Effect.provide(layer))
  })

  it.effect("a plain member can't post in Announcements but can reply in its threads", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const news = roomOf(db, "g_book", "news")
      assert.isFalse(news.myPermissions.includes("SendMessages"))
      const c = news.room.conversationId
      const base = { conversationId: c, threadRootId: null, alsoSentToRoom: false }
      assert.strictEqual(
        yield* fails(call("messages.send", { ...base, body: "hi", clientId: "client-k1-0000" })),
        "Forbidden",
      )
      const root = db.list(c, null, 10).at(-1)!
      const reply = yield* call("messages.send", {
        ...base,
        threadRootId: root.id,
        body: "👍",
        clientId: "client-k2-0000",
      })
      assert.strictEqual(reply.threadRootId, root.id)
      assert.strictEqual(
        yield* fails(
          call("messages.send", {
            ...base,
            threadRootId: root.id,
            alsoSentToRoom: true,
            body: "x",
            clientId: "client-k3-0000",
          }),
        ),
        "Forbidden",
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect("a forum root needs a Post; the Post is a thread at once with its title and tags", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const help = roomOf(db, "g_team", "help-desk").room
      const c = help.conversationId
      const base = { conversationId: c, threadRootId: null, alsoSentToRoom: false, body: "Body" }
      assert.strictEqual(yield* fails(call("messages.send", { ...base, clientId: "client-p0-0000" })), "Invalid")
      assert.strictEqual(
        yield* fails(
          call("messages.send", { ...base, clientId: "client-p1-0000", post: { title: "T", tagIds: ["tg_nope"] } }),
        ),
        "Invalid",
      )
      const post = yield* call("messages.send", {
        ...base,
        clientId: "client-p2-0000",
        post: { title: " New post ", tagIds: ["tg_bug", "tg_bug"] },
      })
      assert.deepStrictEqual(
        [post.threadTitle, post.tags, post.lastReplyAt, post.replyCount],
        ["New post", ["tg_bug"], post.createdAt, 0],
      )
      const open = yield* call("threads.inConversation", {
        conversationId: c,
        closed: false,
        subscribed: false,
        before: null,
        limit: 50,
      })
      assert.strictEqual(open[0]!.root.id, post.id)
      const reply = yield* call("messages.send", { ...base, threadRootId: post.id, clientId: "client-p3-0000" })
      assert.strictEqual(reply.threadRootId, post.id)
      const general = roomOf(db, "g_team", "general").room.conversationId
      assert.strictEqual(
        yield* fails(
          call("messages.send", {
            ...base,
            conversationId: general,
            clientId: "client-p4-0000",
            post: { title: "x", tagIds: [] },
          }),
        ),
        "Invalid",
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect("setTags: the author or ManageThreads; only the room's tags", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const c = roomOf(db, "g_team", "help-desk").room.conversationId
      const theirs = (yield* call("threads.inConversation", {
        conversationId: c,
        closed: false,
        subscribed: false,
        before: null,
        limit: 50,
      }))[0]!.root
      // Ali owns Nawah Team, so ManageThreads.
      const tagged = yield* call("threads.setTags", { rootMessageId: theirs.id, tagIds: ["tg_bug", "tg_solved"] })
      assert.deepStrictEqual(tagged.tags, ["tg_bug", "tg_solved"])
      assert.strictEqual(yield* fails(call("threads.setTags", { rootMessageId: theirs.id, tagIds: ["x"] })), "Invalid")
      const books = roomOf(db, "g_book", "books").room.conversationId
      const notPost = db.list(books, null, 10).at(-1)!
      assert.strictEqual(yield* fails(call("threads.setTags", { rootMessageId: notPost.id, tagIds: [] })), "Invalid")
    }).pipe(Effect.provide(layer))
  })

  it.effect("updateRoom tags: new ones get ids, renames keep them, removed ones leave every Post", () => {
    const { db, layer } = world()
    return Effect.gen(function* () {
      const { call } = yield* NawahClient
      const help = roomOf(db, "g_team", "help-desk").room
      const next = yield* call("groups.updateRoom", {
        roomId: help.id,
        name: help.name,
        topic: help.topic,
        tags: [
          { id: "tg_question", name: "Ask" },
          { id: null, name: "Docs" },
        ],
      })
      assert.deepStrictEqual(
        next.tags.map((t) => t.name),
        ["Ask", "Docs"],
      )
      assert.strictEqual(next.tags[0]!.id, "tg_question")
      assert.isFalse(db.list(help.conversationId, null, 100).some((m) => m.tags.includes("tg_bug")))
      const general = roomOf(db, "g_team", "general").room
      assert.strictEqual(
        yield* fails(
          call("groups.updateRoom", {
            roomId: general.id,
            name: "general",
            topic: null,
            tags: [{ id: null, name: "x" }],
          }),
        ),
        "Invalid",
      )
    }).pipe(Effect.provide(layer))
  })
})
