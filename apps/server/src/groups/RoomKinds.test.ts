import { it } from "@effect/vitest"
import { type GroupId, type NewPost, type PersonId, type RoomTag } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { flush, groupWith, listen, makeAdmin, send, TestApp } from "../../test/support.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { GroupService } from "./GroupService.ts"
import { RoleService } from "./RoleService.ts"

const tag = <A, E, R>(e: Effect.Effect<A, E, R>) => Effect.map(Effect.flip(e), (f) => (f as { _tag: string })._tag)
const post = (title: string, tagIds: ReadonlyArray<string> = []): NewPost => ({ title, tagIds }) as NewPost

/** A forum room with the given tag names; returns it with its tags (ids made by the server). */
const forum = (owner: PersonId, groupId: GroupId, tags: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const groups = yield* GroupService
    const room = yield* groups.createRoom(owner, groupId, "help", null, null, null, null, "forum")
    const withTags = yield* groups.updateRoom(
      owner,
      room.id,
      room.name,
      null,
      undefined,
      tags.map((name) => ({ id: null, name })),
    )
    return withTags
  })

it.layer(TestApp, { timeout: 120_000 })("room kinds", (it) => {
  it.effect("announcements: a member can't post a root message, an admin can, a member replies in a thread", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben, cy],
        group,
      } = yield* groupWith(["ann", "ben", "cy"])
      yield* makeAdmin(group.id, cy!.id)
      const room = yield* groups.createRoom(ann!.id, group.id, "news", null, null, null, null, "announcements")
      expect(room).toMatchObject({ kind: "announcements", tags: [] })
      const view = yield* groups.get(ben!.id, group.id)
      expect(view.rooms.find((r) => r.room.id === room.id)!.room.kind).toBe("announcements")
      expect(view.rooms.find((r) => r.room.id === room.id)!.myPermissions).not.toContain("SendMessages")

      expect((yield* tag(send(ben!.id, room.conversationId, "hi"))).valueOf()).toBe("Forbidden")
      const root = yield* send(cy!.id, room.conversationId, "Release day")
      expect(root.body).toBe("Release day")
      expect(yield* send(ben!.id, room.conversationId, "congrats", { threadRootId: root.id })).toMatchObject({
        threadRootId: root.id,
      })
      // "Also send to the room" is a main-flow send.
      expect(
        yield* tag(send(ben!.id, room.conversationId, "again", { threadRootId: root.id, alsoSentToRoom: true })),
      ).toBe("Forbidden")
    }),
  )

  it.effect("a private announcements room denies both flags in one @everyone row", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const room = yield* groups.createRoom(
        ann!.id,
        group.id,
        "board",
        null,
        null,
        null,
        { roleIds: [], memberIds: [ben!.id] } as never,
        "announcements",
      )
      const rows = yield* sql<{ deny: string }>`
        SELECT deny FROM group_overwrites WHERE scope_kind = 'room' AND scope_id = ${room.id} AND target_kind = 'role' AND allow = '0'`
      expect(rows).toHaveLength(1)
      // ViewRoom and SendMessages both set.
      expect(BigInt(rows[0]!.deny).toString(2).split("1").length - 1).toBe(2)
    }),
  )

  it.effect("a chat room's kind is chat; its tags can't be set", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      expect(room).toMatchObject({ kind: "chat", tags: [] })
      expect(
        yield* tag(groups.updateRoom(ann!.id, room!.id, room!.name, null, undefined, [{ id: null, name: "Bug" }])),
      ).toBe("Invalid")
      expect((yield* groups.get(ann!.id, group.id)).rooms[0]!.room.kind).toBe("chat")
    }),
  )

  it.effect("forum: a root without a post is Invalid; a post lists at once with its title, tags and 0 replies", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const room = yield* forum(ann!.id, group.id, ["Bug", "Idea"])
      expect(room.kind).toBe("forum")
      expect(room.tags.map((t) => t.name)).toEqual(["Bug", "Idea"])
      const [bug, idea] = room.tags as [RoomTag, RoomTag]
      const c = room.conversationId

      const err = yield* Effect.flip(send(ben!.id, c, "no title"))
      expect(err).toMatchObject({ _tag: "Invalid", message: "Start a post with a title" })
      expect(yield* tag(send(ben!.id, c, "x", { post: post("t", ["nope"]) }))).toBe("Invalid")
      expect(yield* tag(send(ben!.id, c, "x", { post: post("t"), alsoSentToRoom: true, threadRootId: null }))).toBe(
        "Invalid",
      )

      const made = yield* send(ben!.id, c, "How do I?", {
        post: post("Help me", [bug.id, bug.id, idea.id]),
        clientId: "k1",
      })
      expect(made).toMatchObject({ threadTitle: "Help me", tags: [bug.id, idea.id], replyCount: 0 })
      expect(made.lastReplyAt).toBe(made.createdAt)
      // A resend returns the same Post.
      expect((yield* send(ben!.id, c, "How do I?", { post: post("Help me", [bug.id]), clientId: "k1" })).id).toBe(
        made.id,
      )

      const listed = yield* threads.inConversation(ann!.id, c, false, false, null, 10)
      expect(listed.map((t) => [t.root.id, t.root.threadTitle, t.root.tags, t.root.replyCount])).toEqual([
        [made.id, "Help me", [bug.id, idea.id], 0],
      ])
      // The author follows their own Post.
      expect((yield* threads.inConversation(ben!.id, c, false, true, null, 10)).map((t) => t.root.id)).toEqual([
        made.id,
      ])

      // A reply counts; the post stays at the top.
      const reply = yield* send(ann!.id, c, "try this", { threadRootId: made.id })
      expect(reply.threadRootId).toBe(made.id)
      const after = yield* threads.inConversation(ann!.id, c, false, false, null, 10)
      expect(after[0]!.root).toMatchObject({ replyCount: 1, threadTitle: "Help me" })

      // `post` outside a forum's root, or a title-less rename, is refused.
      expect(yield* tag(send(ben!.id, c, "x", { post: post("t"), threadRootId: made.id }))).toBe("Invalid")
      expect(yield* tag((yield* MessageService).rename(ben!.id, made.id, null))).toBe("Invalid")
    }),
  )

  it.effect("post in a chat room is Invalid", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      expect(yield* tag(send(ann!.id, room!.conversationId, "x", { post: post("t") }))).toBe("Invalid")
    }),
  )

  it.effect("updateRoom tags: make, rename keeps the id, delete strips the tag from posts and republishes them", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const room = yield* forum(ann!.id, group.id, ["Bug", "Idea"])
      const [bug, idea] = room.tags as [RoomTag, RoomTag]
      const p = yield* send(ben!.id, room.conversationId, "b", { post: post("P", [bug.id, idea.id]) })

      // Rename Idea, keep its id; names are unique ignoring case; unknown ids are Invalid.
      const renamed = yield* groups.updateRoom(ann!.id, room.id, room.name, null, undefined, [
        { id: bug.id, name: bug.name },
        { id: idea.id, name: "Proposal" },
        { id: null, name: "Docs" },
      ])
      expect(renamed.tags.map((t) => t.name)).toEqual(["Bug", "Proposal", "Docs"])
      expect(renamed.tags[1]!.id).toBe(idea.id)
      expect(renamed.tags[2]!.id.length).toBeLessThanOrEqual(32)
      expect(
        yield* tag(
          groups.updateRoom(ann!.id, room.id, room.name, null, undefined, [
            { id: null, name: "x" },
            { id: null, name: "X" },
          ]),
        ),
      ).toBe("Conflict")
      expect(
        yield* tag(groups.updateRoom(ann!.id, room.id, room.name, null, undefined, [{ id: "zzz", name: "x" }])),
      ).toBe("Invalid")
      // Leaving `tags` out keeps them.
      expect((yield* groups.updateRoom(ann!.id, room.id, room.name, "topic", undefined)).tags).toHaveLength(3)

      const seen = yield* listen(ben!.id)
      const kept = yield* groups.updateRoom(ann!.id, room.id, room.name, null, undefined, [
        { id: idea.id, name: "Proposal" },
      ])
      expect(kept.tags.map((t) => t.id)).toEqual([idea.id])
      yield* flush
      const posts = yield* (yield* ThreadService).inConversation(ben!.id, room.conversationId, false, false, null, 10)
      expect(posts[0]!.root.tags).toEqual([idea.id])
      expect(
        seen.some((e) => e._tag === "MessageUpserted" && e.message.id === p.id && e.message.tags.length === 1),
      ).toBe(true)
      // A member can't edit tags.
      expect(yield* tag(groups.updateRoom(ben!.id, room.id, room.name, null, undefined, []))).toBe("Forbidden")
    }),
  )

  it.effect("setTags: the author yes, another member Forbidden, ManageThreads yes, bad ids and non-posts Invalid", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const roles = yield* RoleService
      const {
        people: [ann, ben, cy, dee],
        group,
        rooms: [chat],
      } = yield* groupWith(["ann", "ben", "cy", "dee"])
      const room = yield* forum(ann!.id, group.id, ["Bug", "Idea"])
      const [bug, idea] = room.tags as [RoomTag, RoomTag]
      const p = yield* send(ben!.id, room.conversationId, "b", { post: post("P", [bug.id]) })

      expect((yield* threads.setTags(ben!.id, p.id, [idea.id])).tags).toEqual([idea.id])
      expect(yield* tag(threads.setTags(cy!.id, p.id, [bug.id]))).toBe("Forbidden")
      const mods = yield* roles.create(ann!.id, group.id, {
        name: "Mods",
        color: null,
        permissions: ["ManageThreads"],
        mentionable: false,
        hoist: false,
      })
      yield* roles.assign(ann!.id, group.id, cy!.id as never, mods.id, true)
      expect((yield* threads.setTags(cy!.id, p.id, [bug.id, idea.id])).tags).toEqual([bug.id, idea.id])
      expect((yield* threads.setTags(ben!.id, p.id, [])).tags).toEqual([])
      expect(yield* tag(threads.setTags(ben!.id, p.id, ["nope"]))).toBe("Invalid")
      expect(yield* tag(threads.setTags(dee!.id, p.id, []))).toBe("Forbidden")

      // A thread in a chat room is not a Post.
      const root = yield* send(ann!.id, chat!.conversationId, "root")
      yield* send(ben!.id, chat!.conversationId, "reply", { threadRootId: root.id })
      expect(yield* tag(threads.setTags(ann!.id, root.id, []))).toBe("Invalid")
    }),
  )

  it.effect("deleting a Post's replies keeps the Post listed", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        group,
      } = yield* groupWith(["ann", "ben"])
      const room = yield* forum(ann!.id, group.id, ["Bug"])
      const p = yield* send(ben!.id, room.conversationId, "b", { post: post("P", [room.tags[0]!.id]) })
      yield* send(ann!.id, room.conversationId, "r", { threadRootId: p.id })
      yield* threads.delete(ben!.id, p.id)
      const [only] = yield* threads.inConversation(ann!.id, room.conversationId, false, false, null, 10)
      expect(only!.root).toMatchObject({ id: p.id, threadTitle: "P", replyCount: 0, tags: [room.tags[0]!.id] })
    }),
  )
})
