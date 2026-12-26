import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { PersonInvitePreview, personInvitePath } from "./chats.ts"
import { HomeRow } from "./conversation.ts"
import { LiveEvent } from "./events.ts"
import { countsUnread, MUTE_FOREVER, MuteRef } from "./folders.ts"
import { RoomWithUnread } from "./group.ts"
import { ThreadSummary } from "./message.ts"
import { NawahRpcs } from "./rpc.ts"

// What a server from before levels, Room mutes and thread mutes sends: none of the new keys.

const group = { id: "g_1", name: "Team", ownerId: "p_1", photoUpdatedAt: null, createdAt: 1 }
const message = {
  id: "m_1",
  conversationId: "c_1",
  seq: 1,
  authorId: "p_1",
  kind: "text",
  body: "hi",
  threadRootId: null,
  alsoSentToRoom: false,
  replyTo: null,
  forwardedFrom: null,
  deciderId: null,
  content: null,
  mentions: [],
  reactions: [],
  replyCount: 1,
  lastReplyAt: 2,
  threadTitle: null,
  threadClosedAt: null,
  threadClosedBy: null,
  botTurnId: null,
  ref: null,
  streaming: false,
  editedAt: null,
  deletedAt: null,
  createdAt: 1,
}

describe("payloads of a server from before this", () => {
  it.effect("a Chat's and a Group's home row: level all, and nothing said about single Rooms", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(HomeRow)
      const chat = yield* decode({
        type: "conversation",
        conversation: { id: "c_1", kind: "chat", roomId: null, groupId: null, botId: null, createdAt: 1 },
        members: { people: [], bots: [] },
        lastMessage: null,
        unread: true,
        mentioned: false,
      })
      assert.strictEqual(chat.level, "all")
      const row = yield* decode({
        type: "group",
        group,
        unreadRooms: 2,
        mentioned: false,
        singleRoomConversationId: null,
        lastActivityAt: 1,
      })
      assert.strictEqual(row.type, "group")
      if (row.type === "group")
        assert.deepStrictEqual([row.level, row.badgeRooms, row.roomNotify, row.mutedUntil], ["all", null, [], null])
    }),
  )

  it.effect("a Room follows its Group and isn't muted", () =>
    Effect.gen(function* () {
      const room = yield* Schema.decodeUnknownEffect(RoomWithUnread)({
        room: {
          id: "r_1",
          groupId: "g_1",
          sectionId: null,
          conversationId: "c_1",
          name: "general",
          topic: null,
          icon: null,
          position: 1,
          kind: "chat",
        },
        unread: true,
        mentioned: false,
      })
      assert.deepStrictEqual([room.level, room.mutedUntil], [null, null])
    }),
  )

  it.effect("a thread isn't muted: in a list, opened, and in ThreadSubscribed", () =>
    Effect.gen(function* () {
      const listed = yield* Schema.decodeUnknownEffect(ThreadSummary)({ root: message, unread: true, subscribed: true })
      assert.strictEqual(listed.mutedUntil, null)
      const event = yield* Schema.decodeUnknownEffect(LiveEvent)({
        _tag: "ThreadSubscribed",
        conversationId: "c_1",
        rootMessageId: "m_1",
        subscribed: true,
      })
      assert.strictEqual(event._tag === "ThreadSubscribed" && event.mutedUntil, null)
      const opened = yield* Schema.decodeUnknownEffect(NawahRpcs.requests.get("threads.list")!.successSchema)({
        root: message,
        replies: [],
        subscribed: true,
      })
      assert.strictEqual((opened as { mutedUntil: unknown }).mutedUntil, null)
    }),
  )

  it.effect("an invite preview is someone else's unless it says so", () =>
    Effect.gen(function* () {
      const p = yield* Schema.decodeUnknownEffect(PersonInvitePreview)({
        personId: "p_1",
        displayName: "Ann",
        avatarColor: "#fff",
        photoUpdatedAt: null,
      })
      assert.strictEqual(p.mine, false)
    }),
  )
})

describe("chats", () => {
  it.effect("chats.mute still takes what older apps send, and a thread", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(MuteRef)
      for (const ref of [
        { _tag: "Conversation", id: "c_1" },
        { _tag: "Group", id: "g_1" },
        { _tag: "Thread", id: "m_1" },
      ])
        assert.deepStrictEqual(yield* decode(ref), ref as never)
    }),
  )

  it("what counts in a badge, by level and mute", () => {
    const [plain, mention, none] = [
      { unread: true, mentioned: false },
      { unread: true, mentioned: true },
      { unread: false, mentioned: false },
    ]
    const counts = (level: "all" | "mentions" | "nothing", until: number | null = null) =>
      [plain, mention, none].map((s) => countsUnread(s, level, until, 100))
    assert.deepStrictEqual(counts("all"), [true, true, false])
    assert.deepStrictEqual(counts("mentions"), [false, true, false])
    assert.deepStrictEqual(counts("nothing"), [false, false, false])
    assert.deepStrictEqual(counts("all", MUTE_FOREVER), [false, false, false])
    assert.deepStrictEqual(counts("all", 99), [true, true, false])
  })

  it("the link's path", () => assert.strictEqual(personInvitePath("ab/c"), "/u/ab%2Fc"))
})
