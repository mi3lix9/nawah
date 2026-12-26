import { it } from "@effect/vitest"
import {
  Invalid,
  MAX_FOLDERS,
  MAX_PINNED,
  MUTE_FOREVER,
  NotFound,
  type ChatRef,
  type FolderDraft,
  type FolderId,
  type HomeRow,
  type Person,
} from "@nawah/contracts"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { flush, groupWith, listen, person, send, TestApp } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { now } from "../util.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { FolderService } from "./FolderService.ts"

const draft = (over: Partial<FolderDraft> = {}): FolderDraft => ({
  name: "Work",
  emoji: null,
  types: { contacts: false, nonContacts: false, groups: false, bots: false, channels: false },
  include: [],
  exclude: [],
  excludeRead: false,
  excludeMuted: false,
  pinned: [],
  channels: [],
  ...over,
})

const conv = (id: string) => ({ _tag: "Conversation", id }) as ChatRef
const grp = (id: string) => ({ _tag: "Group", id }) as ChatRef

/** A 1:1 chat between two people; returns its ChatRef. */
const chatWith = (me: Person, other: Person) =>
  Effect.gen(function* () {
    const c = yield* (yield* ConversationService).openInvitedChat(me.id, other.id)
    return conv(c.id)
  })

const folders = Effect.service(FolderService)
const rowOf = (me: Person, chat: ChatRef) =>
  Effect.gen(function* () {
    const rows = yield* (yield* ConversationService).home(me.id)
    return rows.find((r: HomeRow) =>
      chat._tag === "Group"
        ? r.type === "group" && r.group.id === chat.id
        : r.type === "conversation" && r.conversation.id === chat.id,
    )!
  })

it.layer(TestApp, { timeout: 120_000 })("FolderService", (it) => {
  it.effect("creates folders up to the limit, in order, and publishes FoldersChanged", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const me = yield* person("ann")
      const seen = yield* listen(me.id)
      const a = yield* svc.create(me.id, draft({ name: "A" }))
      yield* flush
      expect(seen.at(-1)).toMatchObject({ _tag: "FoldersChanged", state: { folders: [{ id: a.id, name: "A" }] } })
      for (let i = 1; i < MAX_FOLDERS; i++) yield* svc.create(me.id, draft({ name: `F${i}` }))
      const err = yield* svc.create(me.id, draft({ name: "Z" })).pipe(Effect.flip)
      expect(err).toBeInstanceOf(Invalid)
      expect((yield* svc.get(me.id)).folders).toHaveLength(MAX_FOLDERS)
    }),
  )

  it.effect("every chat in a draft must be on my home list", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const [me, ben, cy] = yield* Effect.all([person("me"), person("ben"), person("cy")])
      const mine = yield* chatWith(me, ben)
      const theirs = yield* chatWith(ben, cy)
      const { group, rooms } = yield* groupWith(["gus", "hal"])
      yield* svc.create(me.id, draft({ include: [mine] }))
      for (const bad of [theirs, conv(rooms[0]!.conversationId), grp(group.id), conv("c_nope")]) {
        const e = yield* svc.create(me.id, draft({ include: [bad] })).pipe(Effect.flip)
        expect(e).toBeInstanceOf(Invalid)
      }
      const f = yield* svc.create(me.id, draft({ name: "ok" }))
      expect(yield* svc.update(me.id, f.id, draft({ exclude: [theirs] })).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect(yield* svc.pin(me.id, null, theirs, true).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect(yield* svc.pin(me.id, f.id, theirs, true).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect(yield* svc.setChat(me.id, f.id, theirs, true).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      expect(yield* svc.mute(me.id, theirs, MUTE_FOREVER).pipe(Effect.flip)).toBeInstanceOf(Invalid)
    }),
  )

  it.effect("saving dedupes, and include and pins win over exclude", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const [me, ben, cy, dee] = yield* Effect.all([person("me"), person("ben"), person("cy"), person("dee")])
      const [a, b, c] = [yield* chatWith(me, ben), yield* chatWith(me, cy), yield* chatWith(me, dee)]
      const f = yield* svc.create(me.id, draft({ include: [a, a, b], exclude: [a, b, c, c], pinned: [b] }))
      expect(f.include).toEqual([a, b])
      expect(f.exclude).toEqual([c])
      expect(f.pinned).toEqual([b])
    }),
  )

  it.effect("a folder that is not mine is NotFound", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const [me, other] = yield* Effect.all([person("me"), person("other")])
      const f = yield* svc.create(other.id, draft())
      expect(yield* svc.update(me.id, f.id, draft()).pipe(Effect.flip)).toBeInstanceOf(NotFound)
      expect(yield* svc.remove(me.id, f.id).pipe(Effect.flip)).toBeInstanceOf(NotFound)
      expect(yield* svc.pin(me.id, f.id, conv("c_x"), false).pipe(Effect.flip)).toBeInstanceOf(NotFound)
      expect(yield* svc.reorderPins(me.id, f.id, []).pipe(Effect.flip)).toBeInstanceOf(NotFound)
      const mine = yield* svc.create(me.id, draft())
      expect((yield* svc.get(other.id)).folders.map((x) => x.id)).toEqual([f.id])
      expect((yield* svc.get(me.id)).folders.map((x) => x.id)).toEqual([mine.id])
    }),
  )

  it.effect("reads drop chats I can no longer see", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const { people, group } = yield* groupWith(["gus", "hal"])
      const hal = people[1]!
      const ben = yield* person("ben")
      const chat = yield* chatWith(hal, ben)
      yield* svc.create(hal.id, draft({ include: [grp(group.id), chat] }))
      yield* svc.pin(hal.id, null, grp(group.id), true)
      yield* (yield* GroupService).leave(hal.id, group.id)
      const s = yield* svc.get(hal.id)
      expect(s.folders[0]!.include).toEqual([chat])
      expect(s.pinned).toEqual([])
    }),
  )

  it.effect("setChat adds to include and out of exclude; removing excludes only what the types would match", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const contacts = yield* Effect.service(ContactsService)
      const [me, ben, cy] = yield* Effect.all([person("me"), person("ben"), person("cy")])
      yield* contacts.add(me.id, ben.id, undefined)
      const friend = yield* chatWith(me, ben)
      const stranger = yield* chatWith(me, cy)
      const f = yield* svc.create(
        me.id,
        draft({
          types: { contacts: true, nonContacts: false, groups: false, bots: false, channels: false },
          exclude: [stranger],
        }),
      )
      const added = yield* svc.setChat(me.id, f.id, stranger, true)
      expect(added.include).toEqual([stranger])
      expect(added.exclude).toEqual([])
      // Contacts match types: removing the friend excludes them.
      const out = yield* svc.setChat(me.id, f.id, friend, false)
      expect(out.exclude).toEqual([friend])
      // Non-contacts don't: removing the stranger just drops the include.
      const out2 = yield* svc.setChat(me.id, f.id, stranger, false)
      expect(out2.include).toEqual([])
      expect(out2.exclude).toEqual([friend])
      // Removing also unpins.
      yield* svc.pin(me.id, f.id, stranger, true)
      expect((yield* svc.setChat(me.id, f.id, stranger, false)).pinned).toEqual([])
    }),
  )

  it.effect("pin puts the chat on top, counts as include, and All chats holds at most MAX_PINNED", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const me = yield* person("me")
      const others = yield* Effect.all(Array.from({ length: MAX_PINNED + 1 }, (_, i) => person(`o${i}`)))
      const chats = yield* Effect.forEach(others, (o) => chatWith(me, o))
      const f = yield* svc.create(me.id, draft())
      yield* svc.pin(me.id, f.id, chats[0]!, true)
      const s = yield* svc.pin(me.id, f.id, chats[1]!, true)
      expect(s.folders[0]!.pinned).toEqual([chats[1], chats[0]])
      expect(s.folders[0]!.include).toEqual([chats[1], chats[0]])
      expect((yield* svc.pin(me.id, f.id, chats[0]!, false)).folders[0]!.pinned).toEqual([chats[1]])

      for (const c of chats.slice(0, MAX_PINNED)) yield* svc.pin(me.id, null, c, true)
      const over = yield* svc.pin(me.id, null, chats[MAX_PINNED]!, true).pipe(Effect.flip)
      expect(over).toBeInstanceOf(Invalid)
      // Pinning again moves it to the top without counting twice.
      const again = yield* svc.pin(me.id, null, chats[0]!, true)
      expect(again.pinned[0]).toEqual(chats[0])
      expect(again.pinned).toHaveLength(MAX_PINNED)
      expect((yield* svc.pin(me.id, null, chats[0]!, false)).pinned).toHaveLength(MAX_PINNED - 1)
    }),
  )

  it.effect("reorderPins must be a permutation of the current pins", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const [me, a, b, c] = yield* Effect.all([person("me"), person("a"), person("b"), person("c")])
      const [x, y, z] = [yield* chatWith(me, a), yield* chatWith(me, b), yield* chatWith(me, c)]
      for (const ch of [x, y, z]) yield* svc.pin(me.id, null, ch, true)
      expect((yield* svc.get(me.id)).pinned).toEqual([z, y, x])
      expect((yield* svc.reorderPins(me.id, null, [x, y, z])).pinned).toEqual([x, y, z])
      for (const bad of [
        [x, y],
        [x, y, z, z],
        [x, x, y],
        [x, y, conv("c_nope")],
      ])
        expect(yield* svc.reorderPins(me.id, null, bad).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      const f = yield* svc.create(me.id, draft())
      yield* svc.pin(me.id, f.id, x, true)
      yield* svc.pin(me.id, f.id, y, true)
      expect((yield* svc.reorderPins(me.id, f.id, [x, y])).folders[0]!.pinned).toEqual([x, y])
      expect(yield* svc.reorderPins(me.id, f.id, [x]).pipe(Effect.flip)).toBeInstanceOf(Invalid)
    }),
  )

  it.effect("reorder lists every folder exactly once", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const me = yield* person("me")
      const [a, b, c] = [
        yield* svc.create(me.id, draft({ name: "a" })),
        yield* svc.create(me.id, draft({ name: "b" })),
        yield* svc.create(me.id, draft({ name: "c" })),
      ]
      yield* svc.reorder(me.id, [c.id, a.id, b.id])
      expect((yield* svc.get(me.id)).folders.map((f) => f.name)).toEqual(["c", "a", "b"])
      for (const bad of [
        [a.id, b.id],
        [a.id, a.id, b.id],
        [a.id, b.id, c.id, c.id],
        [a.id, b.id, "fo_x" as FolderId],
      ])
        expect(yield* svc.reorder(me.id, bad).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      yield* svc.remove(me.id, a.id)
      expect((yield* svc.get(me.id)).folders.map((f) => f.name)).toEqual(["c", "b"])
    }),
  )

  it.effect("mute sets mutedUntil on the home row, pushes it, and expires", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const [me, ben] = yield* Effect.all([person("me"), person("ben")])
      const { people, group } = yield* groupWith(["gus"])
      const chat = yield* chatWith(me, ben)
      const seen = yield* listen(me.id)
      expect(((yield* rowOf(me, chat)) as { mutedUntil: number | null }).mutedUntil).toBeNull()

      const at = yield* now
      const until = at + 60_000
      yield* svc.mute(me.id, chat, until)
      yield* flush
      const up = seen.filter((e) => e._tag === "HomeRowUpserted").at(-1)
      expect(up).toMatchObject({ row: { type: "conversation", mutedUntil: until } })
      expect(yield* rowOf(me, chat)).toMatchObject({ mutedUntil: until })
      // Only mine: the other side is not muted.
      expect(yield* rowOf(ben, chat)).toMatchObject({ mutedUntil: null })

      // Not in the past; forever is fine; again replaces.
      expect(yield* svc.mute(me.id, chat, at).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      yield* svc.mute(me.id, chat, MUTE_FOREVER)
      expect(yield* rowOf(me, chat)).toMatchObject({ mutedUntil: MUTE_FOREVER })
      yield* svc.mute(me.id, chat, null)
      expect(yield* rowOf(me, chat)).toMatchObject({ mutedUntil: null })

      // A Group mutes as a whole, for its members only, and the mute runs out.
      const groups = yield* GroupService
      const invite = yield* groups.createInvite(people[0]!.id, group.id, 3_600_000, null)
      yield* groups.join(me.id, invite.code)
      const g = grp(group.id)
      yield* svc.mute(me.id, g, at + 1000)
      expect(yield* rowOf(me, g)).toMatchObject({ mutedUntil: at + 1000 })
      expect(yield* rowOf(people[0]!, g)).toMatchObject({ mutedUntil: null })
      yield* TestClock.adjust("2 seconds")
      expect(yield* rowOf(me, g)).toMatchObject({ mutedUntil: null })
    }),
  )

  it.effect("mute doesn't touch unread state", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const [me, ben] = yield* Effect.all([person("me"), person("ben")])
      const chat = yield* chatWith(me, ben)
      yield* svc.mute(me.id, chat, MUTE_FOREVER)
      const row = (yield* rowOf(me, chat)) as { unread: boolean; mentioned: boolean }
      expect(row.unread).toBe(false)
    }),
  )

  it.effect("a Room mutes and has a level of its own, told by its Group's row", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const groups = yield* GroupService
      const { people, group, rooms } = yield* groupWith(["ann", "ben", "cat"], ["general", "random"])
      const [ann, ben, cat] = people as [Person, Person, Person]
      const [general, random] = [conv(rooms[0]!.conversationId), conv(rooms[1]!.conversationId)]
      const seen = yield* listen(ben.id)
      const row = Effect.map(rowOf(ben, grp(group.id)), (r) => r as Extract<HomeRow, { type: "group" }>)
      for (const r of rooms) yield* send(ann.id, r.conversationId, "news")
      expect(yield* row).toMatchObject({ unreadRooms: 2, badgeRooms: 2, level: "all", roomNotify: [] })

      const until = (yield* now) + 60_000
      yield* svc.mute(ben.id, random, until)
      yield* flush
      const roomNotify = [{ conversationId: random.id, level: null, mutedUntil: until }]
      expect(seen.filter((e) => e._tag === "HomeRowUpserted").at(-1)).toMatchObject({
        row: { type: "group", roomNotify },
      })
      expect(yield* row).toMatchObject({ unreadRooms: 2, badgeRooms: 1, mutedUntil: null })
      expect((yield* groups.get(ben.id, group.id)).rooms.map((r) => r.mutedUntil)).toEqual([null, until])

      // The Group says "mentions": the Rooms follow, but the one with a level of its own.
      yield* svc.setLevel(ben.id, grp(group.id), "mentions")
      expect(yield* row).toMatchObject({ level: "mentions", unreadRooms: 2, badgeRooms: 0 })
      yield* svc.setLevel(ben.id, general, "all")
      expect(yield* row).toMatchObject({ badgeRooms: 1 })
      expect((yield* groups.get(ben.id, group.id)).rooms.map((r) => r.level)).toEqual(["all", null])
      yield* TestClock.adjust("2 minutes")
      yield* send(ann.id, rooms[1]!.conversationId, `@${ben.handle} look`)
      expect(yield* row).toMatchObject({ badgeRooms: 2, mentioned: true })
      yield* svc.setLevel(ben.id, random, "nothing")
      expect(yield* row).toMatchObject({ unreadRooms: 2, badgeRooms: 1 })
      yield* svc.setLevel(ben.id, random, null)
      yield* svc.setLevel(ben.id, grp(group.id), null)
      expect(yield* row).toMatchObject({ level: "all", badgeRooms: 2 })
      // Only mine.
      expect(yield* rowOf(cat, grp(group.id))).toMatchObject({ level: "all", badgeRooms: 2 })
    }),
  )

  it.effect("a level or mute only for what is mine: not a Room I can't see, a stranger's chat, or a Channel", () =>
    Effect.gen(function* () {
      const svc = yield* folders
      const groups = yield* GroupService
      const { people, group } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const cat = yield* person("cat")
      const secret = yield* groups.createRoom(ann.id, group.id, "secret", null, null, null, {
        roleIds: [],
        memberIds: [],
      })
      const { channel } = yield* (yield* ChannelService).create(ann.id, {
        name: "News",
        handle: null,
        about: null,
        visibility: "private",
      })
      for (const [who, ref] of [
        [ben, conv(secret.conversationId)],
        [cat, grp(group.id)],
        [cat, yield* chatWith(ann, ben)],
        [ann, conv(channel.conversationId)],
        [ann, conv("c_none")],
      ] as const) {
        expect(yield* svc.setLevel(who.id, ref, "nothing").pipe(Effect.flip)).toBeInstanceOf(Invalid)
        expect(yield* svc.mute(who.id, ref, MUTE_FOREVER).pipe(Effect.flip)).toBeInstanceOf(Invalid)
      }
      // A Room still can't be pinned or put in a folder: only its Group is on the home list.
      const room = conv(secret.conversationId)
      yield* svc.mute(ann.id, room, MUTE_FOREVER)
      expect(yield* svc.pin(ann.id, null, room, true).pipe(Effect.flip)).toBeInstanceOf(Invalid)
    }),
  )
})
