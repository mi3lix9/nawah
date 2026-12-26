import { it } from "@effect/vitest"
import {
  DELETED_GROUP_MS,
  WORKSPACE_RULES,
  type GroupId,
  type MediaId,
  type Person,
  type SessionId,
} from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, turnStates, until, waitFor } from "../../test/bots.ts"
import { connect } from "../../test/connections.ts"
import { summaryWorld } from "../../test/summaries.ts"
import {
  eventually,
  freshDatabaseUrl,
  groupWith,
  listen,
  makeAdmin,
  makeTestApp,
  person,
  send,
  signedUp,
  TestApp,
  testAppOn,
} from "../../test/support.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { OutsideInbox } from "../connections/OutsideInbox.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { FolderService } from "../folders/FolderService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MediaService } from "../media/MediaService.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { HideService } from "../messages/HideService.ts"
import { MessageSearch } from "../messages/MessageSearch.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { handlers } from "../rpc/handlers.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { StoryService } from "../stories/StoryService.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { GroupDeletion } from "./GroupDeletion.ts"
import { purgeGroup, purgeGroups } from "./GroupPurger.ts"
import { GroupService } from "./GroupService.ts"
import { PhotoStore } from "./PhotoStore.ts"
import { RoleService } from "./RoleService.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])
const PHOTO = { contentType: "image/png", data: Buffer.from(PNG).toString("base64") } as const

const tag = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => e._tag)

/** Every RPC handler as one person's socket has them. */
const as = (who: Pick<Person, "id">) =>
  handlers.pipe(Effect.provideService(CurrentPerson, { personId: who.id, sessionId: "test" as SessionId }))

/** The rows that say who is in the Group, as they are. */
const inside = (groupId: GroupId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return {
      members: yield* sql`SELECT * FROM group_members WHERE group_id = ${groupId} ORDER BY member_id`,
      roles: yield* sql`SELECT * FROM group_member_roles WHERE group_id = ${groupId} ORDER BY member_id, role_id`,
      participants: yield* sql`
        SELECT p.* FROM participants p JOIN conversations c ON c.id = p.conversation_id
        WHERE c.group_id = ${groupId} ORDER BY p.conversation_id, p.member_id`,
      choices: yield* sql`SELECT * FROM summary_choices WHERE group_id = ${groupId} ORDER BY person_id`,
      places: yield* sql`SELECT * FROM bot_places WHERE group_id = ${groupId} ORDER BY bot_id`,
    }
  })

/** The Group was deleted this long ago. Moving the TestClock by days would run every loop of the app through them. */
const deletedAgo = (groupId: GroupId, ms: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`UPDATE deleted_groups SET deleted_at = ${(yield* now) - ms} WHERE deleted_group_id = ${groupId}`
  })

const count = (table: string, column: string, id: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [row] = yield* sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql(table)} WHERE ${sql(column)} = ${id}`
    return row!.n
  })

it.layer(TestApp, { timeout: 120_000 })("deleting a Group", (it) => {
  it.effect("only its owner may: not an admin, a member or an outsider", () =>
    Effect.gen(function* () {
      const deletion = yield* GroupDeletion
      const { people, group } = yield* groupWith(["ann", "ben", "cy"])
      yield* makeAdmin(group.id, people[1]!.id)
      const eve = yield* person("eve")
      for (const who of [people[1]!, people[2]!, eve]) {
        expect(yield* tag(deletion.remove(who.id, group.id))).toBe("Forbidden")
        expect(yield* tag(deletion.restore(who.id, group.id))).toBe("NotFound")
      }
      const { deleted } = yield* deletion.remove(people[0]!.id, group.id)
      expect(deleted).toEqual({ group, deletedAt: yield* now, goneAt: (yield* now) + DELETED_GROUP_MS })
      expect(yield* tag(deletion.remove(people[0]!.id, group.id))).toBe("NotFound")
      expect(yield* deletion.list(people[0]!.id)).toEqual([deleted])
      for (const who of [people[1]!, eve]) {
        expect(yield* deletion.list(who.id)).toEqual([])
        expect(yield* tag(deletion.restore(who.id, group.id))).toBe("NotFound")
      }
    }),
  )

  it.effect("pins and Folders changed meanwhile still have it when it is back", () =>
    Effect.gen(function* () {
      const deletion = yield* GroupDeletion
      const folders = yield* FolderService
      const { people, group } = yield* groupWith(["ann", "ben"])
      const ben = people[1]!
      const { group: other } = yield* (yield* GroupService).create(ben.id, "Other", "general", [])
      const { group: third } = yield* (yield* GroupService).create(ben.id, "Third", "general", [])
      const [gone, here, more] = [group, other, third].map((g) => ({ _tag: "Group" as const, id: g.id }))
      const draft = {
        name: "Work",
        emoji: null,
        types: { contacts: false, nonContacts: false, groups: false, bots: false, channels: false },
        include: [gone!, here!],
        exclude: [],
        pinned: [gone!],
        excludeRead: false,
        excludeMuted: false,
        channels: [],
      }
      const f = yield* folders.create(ben.id, draft)
      const g = yield* folders.create(ben.id, { ...draft, include: [here!], exclude: [gone!], pinned: [] })
      for (const chat of [gone!, here!]) yield* folders.pin(ben.id, null, chat, true)

      yield* deletion.remove(people[0]!.id, group.id)
      expect((yield* folders.get(ben.id)).pinned).toEqual([here])
      yield* folders.pin(ben.id, null, more!, true)
      yield* folders.reorderPins(ben.id, null, [here!, more!])
      yield* folders.update(ben.id, f.id, { ...draft, name: "Job", include: [here!], pinned: [] })
      yield* folders.update(ben.id, g.id, { ...draft, include: [here!], exclude: [], pinned: [] })
      const without = yield* folders.get(ben.id)
      expect(JSON.stringify(without)).not.toContain(group.id)

      yield* deletion.restore(people[0]!.id, group.id)
      const back = yield* folders.get(ben.id)
      expect(back.pinned).toEqual([here, more, gone])
      expect(back.folders).toMatchObject([
        { name: "Job", include: [here, gone], pinned: [gone] },
        { include: [here], exclude: [gone] },
      ])
    }),
  )

  it.effect("search in every chat finds nothing of it, linked channels too; levels and mutes come back with it", () =>
    Effect.gen(function* () {
      const deletion = yield* GroupDeletion
      const folders = yield* FolderService
      const threads = yield* ThreadService
      const channels = yield* ChannelService
      const conversations = yield* ConversationService
      const search = yield* MessageSearch
      const { people, group, rooms } = yield* groupWith(["ann", "ben"], ["general", "random"])
      const [ann, ben] = people as [Person, Person]
      const cid = rooms[0]!.conversationId
      const word = `w${Math.random().toString(36).slice(2, 10)}`
      const found = (who: Person) =>
        search.searchAll(who.id, word, null, 50).pipe(Effect.map((page) => page.hits.map((h) => h.message.body)))
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: `news${word}`,
        about: null,
        visibility: "private",
      })
      yield* channels.link(ann.id, { channelId: channel.id, groupId: group.id, sectionId: null, topicIds: null })
      yield* send(ann.id, channel.conversationId, `${word} post`)
      const root = yield* send(ann.id, cid, `${word} root`)
      yield* send(ben.id, cid, `${word} reply`, { threadRootId: root.id })
      const until = (yield* now) + 3_600_000
      yield* folders.setLevel(ben.id, { _tag: "Group", id: group.id }, "mentions")
      yield* folders.setLevel(ben.id, { _tag: "Conversation", id: cid }, "nothing")
      yield* threads.mute(ben.id, root.id, until)
      const row = yield* conversations.groupRow(ben.id, group.id)
      expect(row).toMatchObject({
        level: "mentions",
        badgeRooms: 0,
        roomNotify: [{ conversationId: cid, level: "nothing" }],
      })
      expect(yield* found(ben)).toEqual([`${word} reply`, `${word} root`, `${word} post`])

      yield* deletion.remove(ann.id, group.id)
      expect(yield* found(ben)).toEqual([])
      // Ann made the channel, so she still has it.
      expect(yield* found(ann)).toEqual([`${word} post`])
      expect(yield* tag(folders.setLevel(ben.id, { _tag: "Conversation", id: cid }, "all"))).toBe("Invalid")

      yield* deletion.restore(ann.id, group.id)
      expect(yield* found(ben)).toEqual([`${word} reply`, `${word} root`, `${word} post`])
      expect(yield* conversations.groupRow(ben.id, group.id)).toEqual(row)
      const [thread] = yield* threads.inConversation(ben.id, cid, false, false, null, 10)
      expect(thread).toMatchObject({ root: { id: root.id }, mutedUntil: until })
    }),
  )

  it.effect("what I deleted only for me stays so when it is back; meanwhile it is no Group we share", () =>
    Effect.gen(function* () {
      const deletion = yield* GroupDeletion
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const { people, group, rooms } = yield* groupWith(["ann", "ben", "cy"])
      const [ann, ben, cy] = people as [Person, Person, Person]
      const cid = rooms[0]!.conversationId
      const gone = yield* send(ann.id, cid, "see https://nawah.test/hidden")
      yield* send(ann.id, cid, "see https://nawah.test/shown")
      yield* (yield* HideService).hide(ben.id, [gone.id])
      const links = messages.shared(ben.id, cid, "links", null, 10).pipe(Effect.map((all) => all.map((m) => m.body)))
      expect(yield* links).toEqual(["see https://nawah.test/shown"])
      yield* deletion.remove(ann.id, group.id)
      expect(["NotFound", "Forbidden"]).toContain(yield* tag(links))
      expect((yield* conversations.openChat(ben.id, ann.id)).request).toEqual({ from: ben.id, to: ann.id })
      yield* deletion.restore(ann.id, group.id)
      expect(yield* links).toEqual(["see https://nawah.test/shown"])
      expect((yield* conversations.openChat(ben.id, cy.id)).request).toBeNull()
    }),
  )

  it.effect("it is gone everywhere for everyone, its owner too, and all of it comes back as it was", () =>
    Effect.gen(function* () {
      const w = yield* groupWith(["ann", "ben", "cy"], ["general", "random"])
      const [ann, ben, cy] = w.people as [Person, Person, Person]
      const { group, rooms } = w
      const cid = rooms[0]!.conversationId
      const groups = yield* GroupService
      const [annRpc, benRpc] = [yield* as(ann), yield* as(ben)]
      const media = yield* MediaService
      const stories = yield* StoryService
      const stickers = yield* StickerService
      const inbox = yield* InboxService
      const channels = yield* ChannelService
      const sql = yield* SqlClient.SqlClient

      // What there is to lose: a role, a private room, a read mark, a mention, a file, a story, a pack, a channel link.
      yield* makeAdmin(group.id, ben.id)
      const secret = yield* groups.createRoom(ann.id, group.id, "secret", null, null, null, {
        roleIds: [],
        memberIds: [ben.id as never],
      })
      yield* groups.setPhoto(ann.id, group.id, PHOTO)
      const old = yield* send(ann.id, cid, `needle @${ben.handle}`)
      yield* (yield* ConversationService).markRead(cy.id, cid, old.seq)
      const file = yield* media.upload(ann.id, "image/png", PNG, { name: "pic" })
      yield* send(ann.id, cid, "", { content: { _tag: "media", items: [{ _tag: "upload", mediaId: file.id }] } })
      const story = yield* stories.post(ann.id, {
        content: { _tag: "text", text: "hi", background: 1 },
        caption: "",
        mentions: [],
        audience: null,
        groupId: group.id,
        hours: 24,
        keepOnProfile: true,
        allowSaving: true,
        clientId: "s1",
      } as never)
      const pack = yield* stickers.createPack(ann.id, "Pack", "link", group.id)
      const link = yield* groups.createInvite(ann.id, group.id, 3_600_000, null)
      const linked = yield* channels.create(ann.id, { name: "News", visibility: "private", handle: null } as never)
      yield* channels.link(ann.id, {
        channelId: linked.channel.id,
        groupId: group.id,
        sectionId: null,
        topicIds: null,
      })
      const other = yield* groupWith(["zed"])
      const before = yield* inside(group.id)
      const zeds = yield* inside(other.group.id)
      const [annSees, benSees] = [yield* listen(ann.id), yield* listen(ben.id)]
      const reads = (who: Person) =>
        Effect.gen(function* () {
          const rpc = yield* as(who)
          const [session] = yield* sql<{ id: SessionId }>`SELECT id FROM sessions WHERE person_id = ${who.id} LIMIT 1`
          const { ticket } = yield* media.ticket(who.id, session!.id)
          const ok = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
            self.pipe(
              Effect.as("ok"),
              Effect.catch((e) => Effect.succeed(e._tag)),
            )
          const messages = yield* MessageService
          return {
            home: (yield* rpc["home.list"]()).some((r) => r.type === "group" && r.group.id === group.id),
            get: yield* ok(groups.get(who.id, group.id)),
            members: yield* ok(groups.members(who.id, group.id)),
            page: yield* ok(rpc["groups.memberPage"]({ groupId: group.id, query: "", after: null, limit: 10 })),
            invites: yield* ok(rpc["groups.invites"]({ groupId: group.id, after: null, limit: 10 })),
            photo: yield* ok(groups.photo(who.id, group.id)),
            roles: yield* ok(rpc["roles.list"]({ groupId: group.id })),
            conversation: yield* ok((yield* ConversationService).get(who.id, cid)),
            list: yield* ok(messages.list(who.id, cid, null, 10)),
            search: yield* ok(messages.search(who.id, cid, "needle", 10)),
            thread: yield* ok(messages.thread(who.id, old.id, null, 10)),
            pinned: yield* ok(rpc["messages.pinned"]({ conversationId: cid, threadRootId: null })),
            file: (yield* media.open(ticket, file.id)) === null ? "null" : "ok",
            story: yield* ok(stories.view(who.id, story.id)),
            pack: yield* ok(stickers.pack(who.id, pack.id)),
            channel: yield* ok(channels.get(who.id, linked.channel.id)),
          }
        })
      const everything = yield* reads(ben)
      expect(new Set(Object.values(everything))).toEqual(new Set([true, "ok"]))
      expect((yield* inbox.list(ben.id, null, 10)).some((i) => i.messageId === old.id)).toBe(true)

      yield* annRpc["groups.delete"]({ groupId: group.id })
      for (const seen of [annSees, benSees])
        expect(
          yield* eventually(
            Effect.sync(() => seen.map((e) => e._tag)),
            (t) => t.includes("HomeRowRemoved"),
          ),
        ).toContain("HomeRowRemoved")
      expect(Object.entries(yield* reads(ben)).filter(([, v]) => v === "ok" || v === true)).toEqual([])
      // Ann wrote the file and owns the channel; the rest is gone for them too.
      expect(
        Object.entries(yield* reads(ann))
          .filter(([, v]) => v === "ok" || v === true)
          .map(([k]) => k),
      ).toEqual(["file", "channel"])
      expect(yield* inbox.list(ben.id, null, 10)).toEqual([])
      expect((yield* stickers.library(ben.id)).groupPacks).toEqual([])
      expect(yield* tag(send(ann.id, cid, "anyone?"))).not.toBe("ok")
      const eve = yield* person("eve")
      for (const who of [eve, ben]) expect(yield* tag(groups.join(who.id, link.code))).toBe("NotFound")
      expect(yield* tag(groups.previewInvite(link.code))).toBe("NotFound")
      for (const change of [
        groups.update(ann.id, group.id, "x"),
        groups.createInvite(ann.id, group.id, 60_000, null),
        groups.createRoom(ann.id, group.id, "x", null, null, null),
        groups.leave(ben.id, group.id),
        benRpc["groups.addPeople"]({ groupId: group.id, personIds: [eve.id] }),
        (yield* RoleService).transferOwnership(ann.id, group.id, ben.id),
      ] as ReadonlyArray<Effect.Effect<unknown, { readonly _tag: string }>>)
        expect(yield* tag(change)).toBe("NotFound")
      // Nobody else's Group moved.
      expect(yield* inside(other.group.id)).toEqual(zeds)

      expect(yield* annRpc["groups.restore"]({ groupId: group.id })).toMatchObject({ id: group.id, name: "Team" })
      expect(yield* inside(group.id)).toEqual(before)
      expect(yield* reads(ben)).toEqual(everything)
      // The private room stayed private.
      expect((yield* groups.get(cy.id, group.id)).rooms.map((r) => r.room.id)).not.toContain(secret.id)
      expect((yield* inbox.list(ben.id, null, 10)).some((i) => i.messageId === old.id)).toBe(true)
      expect(benSees.at(-1)).toMatchObject({ _tag: "HomeRowUpserted", row: { group: { id: group.id } } })
      yield* groups.join(eve.id, link.code)
      expect(yield* count("parked_rows", "deleted_group_id", group.id)).toBe(0)
      expect(yield* (yield* GroupDeletion).list(ann.id)).toEqual([])
    }),
  )

  it.effect("its Bots stop, start nothing, and answer nobody through it", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const groups = yield* GroupService
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const ben = yield* person("ben")
      const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      const hook = yield* connect(w.owner.id, group.id, room.id, "webhook")
      // The Group's members may use the Bot anywhere.
      yield* sql`UPDATE bots SET guest_access = 'groups', use_access = 'members' WHERE id = ${w.bot.id}`
      yield* sql`INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, by, created_at)
                 VALUES (${w.bot.id}, 'group', ${group.id}, 'trusted', ${w.owner.id}, 1)`
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest", null)).toBe("trusted")
      yield* send(ben.id, room.conversationId, `@${w.bot.handle} one`)
      yield* send(ben.id, room.conversationId, `@${w.bot.handle} two`)
      yield* waitFor(turnStates(w.bot.id), (s) => s.length === 2)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )

      yield* (yield* as(w.owner))["groups.delete"]({ groupId: group.id })
      yield* waitFor(turnStates(w.bot.id), (s) => s.every((x) => x === "stopped"))
      expect(yield* turnStates(w.bot.id)).toEqual(["stopped", "stopped"])
      yield* until(
        () => w.fake.commands.filter((c) => c._tag === "Stop").length,
        (k) => k === 1,
      )
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest", null)).toBe("none")
      const inbox = yield* OutsideInbox
      expect(
        yield* tag(inbox.receive(hook.id, { externalId: "x", name: "X", text: "hello?", threadKey: "x" } as never)),
      ).toBe("NotFound")

      yield* (yield* as(w.owner))["groups.restore"]({ groupId: group.id })
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest", null)).toBe("trusted")
      yield* send(ben.id, room.conversationId, `@${w.bot.handle} three`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
    }),
  )

  it.effect(
    "a Bot moved elsewhere meanwhile doesn't come back; a room it had, and someone who left the server neither",
    () =>
      Effect.gen(function* () {
        const w = yield* botWorld()
        const groups = yield* GroupService
        const deletion = yield* GroupDeletion
        const sql = yield* SqlClient.SqlClient
        const { group } = yield* groups.create(w.owner.id, "Team", "general", [])
        yield* groups.addBot(w.owner.id, group.id, w.bot.id)
        yield* deletion.remove(w.owner.id, group.id)
        yield* sql`UPDATE bots SET kind = 'me', chat_access = 'owner', guest_access = 'off' WHERE id = ${w.bot.id}`
        yield* deletion.restore(w.owner.id, group.id)
        const back = yield* inside(group.id)
        expect(back.members.map((m) => (m as { memberId: string }).memberId)).toEqual([w.owner.id])
        expect(back.participants).toHaveLength(1)
      }),
  )

  it.effect("what people chose for summaries, and the Bot's settings for them, come back", () =>
    Effect.gen(function* () {
      const w = yield* summaryWorld()
      const sql = yield* SqlClient.SqlClient
      const deletion = yield* GroupDeletion
      yield* sql`INSERT INTO summary_choices (person_id, group_id, topics, now_line, daily_story)
                 VALUES (${w.cat.id}, ${w.group.id}, false, true, true)`
      const before = yield* inside(w.group.id)
      yield* deletion.remove(w.ann.id, w.group.id)
      yield* deletion.restore(w.ann.id, w.group.id)
      expect(yield* inside(w.group.id)).toEqual(before)
      // Leaving still forgets them.
      yield* w.groups.leave(w.cat.id, w.group.id)
      expect(yield* count("summary_choices", "person_id", w.cat.id)).toBe(0)
    }),
  )

  it.effect("of a delete and joins at the same time, nobody is left in a deleted Group", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["ann"])
      const { code } = yield* groups.createInvite(owner.id, group.id, 3_600_000, null)
      const joiners = yield* Effect.forEach(["a1", "a2", "a3", "a4"], person)
      yield* Effect.all(
        [
          ...joiners.slice(0, 2).map((p) => Effect.result(groups.join(p.id, code))),
          Effect.asVoid((yield* GroupDeletion).remove(owner.id, group.id)),
          ...joiners.slice(2).map((p) => Effect.result(groups.join(p.id, code))),
        ],
        { concurrency: "unbounded" },
      )
      const left = yield* inside(group.id)
      expect([left.members, left.participants]).toEqual([[], []])
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("removing deleted Groups for good", (it) => {
  it.effect("30 days to the millisecond: until then it can come back, from then on it is removed", () =>
    Effect.gen(function* () {
      const deletion = yield* GroupDeletion
      const { owner, group } = yield* groupWith(["ann"])
      yield* deletion.remove(owner.id, group.id)
      yield* deletedAgo(group.id, DELETED_GROUP_MS - 1)
      expect(yield* purgeGroups()).toBe(0)
      expect(yield* deletion.list(owner.id)).toHaveLength(1)
      yield* deletion.restore(owner.id, group.id)

      yield* deletion.remove(owner.id, group.id)
      yield* deletedAgo(group.id, DELETED_GROUP_MS)
      expect(yield* deletion.list(owner.id)).toEqual([])
      expect(yield* tag(deletion.restore(owner.id, group.id))).toBe("NotFound")
      expect(yield* count("groups", "id", group.id)).toBe(1)
      expect(yield* purgeGroups()).toBe(1)
      expect(yield* count("groups", "id", group.id)).toBe(0)
      expect(yield* purgeGroups()).toBe(0)
    }),
  )

  it.effect("it takes all of that Group and nothing of any other", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const deletion = yield* GroupDeletion
      const groups = yield* GroupService
      const media = yield* MediaService
      const files = yield* MediaStore
      const photos = yield* PhotoStore
      const make = (name: string) =>
        Effect.gen(function* () {
          const w = yield* groupWith([name, "ben"], ["general", "random"])
          const [owner, ben] = w.people as [Person, Person]
          yield* groups.setPhoto(owner.id, w.group.id, PHOTO)
          const own = yield* media.upload(owner.id, "image/png", PNG, { name: "own" })
          const attach = (mediaId: MediaId, cid: (typeof w.rooms)[number]["conversationId"]) =>
            send(owner.id, cid, "", { content: { _tag: "media", items: [{ _tag: "upload", mediaId }] } })
          yield* attach(own.id, w.rooms[1]!.conversationId)
          const root = yield* send(owner.id, w.rooms[0]!.conversationId, `hi @${ben.handle}`)
          yield* send(ben.id, w.rooms[0]!.conversationId, "re", { threadRootId: root.id, replyToId: root.id })
          yield* groups.createInvite(owner.id, w.group.id, 3_600_000, null)
          return { ...w, owner, ben, own, attach }
        })
      const [doomed, recent, alive] = [yield* make("doomed"), yield* make("recent"), yield* make("alive")]
      // A file that is in a Group that stays, too.
      const shared = yield* media.upload(doomed.owner.id, "image/png", PNG, { name: "shared" })
      yield* doomed.attach(shared.id, doomed.rooms[0]!.conversationId)
      yield* sql`INSERT INTO message_media (message_id, media_id)
                 SELECT id, ${shared.id} FROM messages WHERE conversation_id = ${alive.rooms[0]!.conversationId} LIMIT 1`
      yield* deletion.remove(doomed.owner.id, doomed.group.id)
      yield* deletion.remove(recent.owner.id, recent.group.id)
      yield* deletedAgo(doomed.group.id, DELETED_GROUP_MS + 1)
      yield* deletedAgo(recent.group.id, DELETED_GROUP_MS - 60_000)

      /** Every row of the database that names one of these Groups, their rooms or conversations, by table. */
      const rowsOf = (w: typeof doomed) =>
        Effect.gen(function* () {
          const ids = [w.group.id, ...w.rooms.flatMap((r) => [r.id, r.conversationId])] as ReadonlyArray<string>
          const tables = yield* sql<{ name: string }>`
            SELECT table_name AS name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT LIKE 'cluster%' ORDER BY 1`
          const found: Record<string, number> = {}
          for (const { name } of tables) {
            const [row] = yield* sql<{ n: number }>`
              SELECT count(*)::int AS n FROM ${sql(name)} t
              WHERE EXISTS (SELECT 1 FROM unnest(${ids}::text[]) id WHERE strpos(to_jsonb(t)::text, id) > 0)`
            if (row!.n > 0) found[name] = row!.n
          }
          return found
        })
      const [recentRows, aliveRows] = [yield* rowsOf(recent), yield* rowsOf(alive)]
      expect((yield* rowsOf(doomed))["messages"]).toBeGreaterThan(0)

      // Asked for by name, a Group that isn't over, or was never deleted, stays whole.
      const cutoff = (yield* now) - DELETED_GROUP_MS
      expect(yield* purgeGroup(alive.group.id, cutoff)).toBe(false)
      expect(yield* purgeGroup(recent.group.id, cutoff)).toBe(false)
      expect(yield* purgeGroups()).toBe(1)

      expect(yield* rowsOf(doomed)).toEqual({})
      expect(yield* rowsOf(recent)).toEqual(recentRows)
      expect(yield* rowsOf(alive)).toEqual(aliveRows)
      const kept = (w: typeof doomed) =>
        Effect.gen(function* () {
          return [
            (yield* photos.get(`groups/${w.group.id}`)) !== null,
            (yield* files.open(w.own.id)) !== null,
            (yield* count("media", "id", w.own.id)) === 1,
          ]
        })
      expect(yield* kept(doomed)).toEqual([false, false, false])
      expect(yield* kept(recent)).toEqual([true, true, true])
      expect(yield* kept(alive)).toEqual([true, true, true])
      expect(yield* count("media", "id", shared.id)).toBe(1)
      yield* deletion.restore(recent.owner.id, recent.group.id)
      expect((yield* groups.get(recent.ben.id, recent.group.id)).rooms).toHaveLength(2)
    }),
  )
})

const workspace = { ...OPEN_SETTINGS, rules: WORKSPACE_RULES }

it.layer(makeTestApp(PhotoStore.layerMemory, { owner: workspace }), { timeout: 120_000 })("a workspace", (it) => {
  it.effect("its Group can't be deleted, nor removed by the job, whatever the table says", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const groups = yield* GroupService
      yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES ('p_o', 'person', 'own', 'Own', 'red')`
      yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_o', 'o@a.a', 'x', 1)`
      const owner = "p_o" as Person["id"]
      const home = yield* groups.createHome(owner, "Acme")
      yield* (yield* Workspace).claim(owner, home)
      const deletion = yield* GroupDeletion
      expect(yield* Effect.flip(deletion.remove(owner, home))).toMatchObject({
        _tag: "Forbidden",
        message: "A workspace's Group can't be deleted",
      })
      expect(yield* deletion.list(owner)).toEqual([])
      yield* sql`INSERT INTO deleted_groups (deleted_group_id, deleted_at) VALUES (${home}, 1)`
      expect(yield* purgeGroups()).toBe(0)
      expect(yield* count("groups", "id", home)).toBe(1)
    }),
  )
})

it.effect(
  "a server that becomes a workspace picks no deleted Group, and refuses to start on one",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDatabaseUrl
      const start = (homeGroupId: GroupId | null) =>
        Workspace.pipe(
          Effect.flatMap((w) => w.homeGroupId),
          Effect.provide(Layer.fresh(testAppOn(url, PhotoStore.layerMemory, { owner: { ...workspace, homeGroupId } }))),
        )
      const made = yield* Effect.gen(function* () {
        const { person: ann } = yield* signedUp("ann")
        const groups = yield* GroupService
        const [gone, stays] = [
          (yield* groups.create(ann.id, "Gone", "general", [])).group.id,
          (yield* groups.create(ann.id, "Stays", "general", [])).group.id,
        ]
        yield* (yield* GroupDeletion).remove(ann.id, gone)
        return { gone, stays }
      }).pipe(Effect.provide(testAppOn(url, PhotoStore.layerMemory)))
      expect(String(yield* Effect.flip(start(made.gone)))).toContain("was deleted")
      expect(yield* start(null)).toBe(made.stays)
    }).pipe(Effect.scoped),
  120_000,
)
