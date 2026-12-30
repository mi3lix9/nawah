import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import {
  Conversation,
  DEFAULT_FEED_PREFS,
  FeedPrefs,
  FolderDraft,
  showsInChats,
  showsInFeed,
  BeforeSeq,
  RoomName,
  RoomTopic,
  ClientId,
  findMentionTokens,
  Handle,
  normalizeHandle,
  LiveEvent,
  MessageBody,
  NawahRpcs,
  ConnectorRpcs,
  Bot,
  BotSkill,
  Recipe,
  BotRunner,
  BOT_TEMPLATES,
  Connector,
  connectCommand,
  ConnectorCommand,
  runsFromNpm,
  BotGrant,
  BotRequest,
  DEFAULT_LEVEL_CAPS,
  InboxItem,
  stricterMode,
  ConversationMembers,
  Message,
  Room,
  RoomTagName,
  GroupEvent,
  PinnedMessage,
} from "../src/index.ts"

describe("the command that connects a computer", () => {
  it("runs from a clone of the repo until the connector is on npm, and the app can tell which", () => {
    const [clone, npm] = [false, true].map((on) => connectCommand("https://nawah.test", "AAAA-BBBB-CCCC", on))
    expect(clone).toBe("bun packages/connector/src/bin.ts connect https://nawah.test AAAA-BBBB-CCCC")
    expect(npm).toBe("npx -y nawah-connector@latest connect https://nawah.test AAAA-BBBB-CCCC")
    expect([clone!, npm!].map(runsFromNpm)).toEqual([false, true])
  })
})

describe("contracts", () => {
  it("finds mentions at word starts only", () => {
    expect(findMentionTokens("@ali hi (@bot_1) mail@x.io @no")).toEqual([
      { handle: "ali", start: 0, end: 4 },
      { handle: "bot_1", start: 9, end: 15 },
    ])
  })
  it("mentions are case-insensitive: @Ali is ali", () => {
    expect(findMentionTokens("hi @Ali_B")).toEqual([{ handle: "ali_b", start: 3, end: 9 }])
    expect(normalizeHandle(" @Ann_Lee ")).toBe("ann_lee")
  })
  it.effect("rejects bad handles and empty or oversize bodies", () =>
    Effect.gen(function* () {
      for (const bad of ["Al", "ali!", "a".repeat(31)])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(Handle)(bad)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(MessageBody)("")))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(MessageBody)("x".repeat(8001))))._tag).toBe("Failure")
    }),
  )
  it.effect("bounds the heartbeat client id", () =>
    Effect.gen(function* () {
      for (const bad of ["", "c".repeat(65)])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(ClientId)(bad)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(ClientId)("c".repeat(64))))._tag).toBe("Success")
    }),
  )
  it.effect("keeps beforeSeq inside Postgres int4", () =>
    Effect.gen(function* () {
      for (const bad of [1e10, 2_147_483_648, -1, 1.5])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(BeforeSeq)(bad)))._tag, String(bad)).toBe("Failure")
      for (const ok of [null, 0, 2_147_483_647])
        expect((yield* Effect.exit(Schema.decodeUnknownEffect(BeforeSeq)(ok)))._tag, String(ok)).toBe("Success")
    }),
  )
  it.effect("caps room topics at 250 characters, in the Room and in both room payloads", () =>
    Effect.gen(function* () {
      const long = "t".repeat(251)
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(RoomTopic)(long)))._tag).toBe("Failure")
      expect((yield* Effect.exit(Schema.decodeUnknownEffect(RoomTopic)("t".repeat(250))))._tag).toBe("Success")
      const create = Schema.decodeUnknownEffect(NawahRpcs.requests.get("groups.createRoom")!.payloadSchema)
      const update = Schema.decodeUnknownEffect(NawahRpcs.requests.get("groups.updateRoom")!.payloadSchema)
      expect(
        (yield* Effect.exit(create({ groupId: "g_1", name: "ok", sectionId: null, topic: long, icon: null })))._tag,
      ).toBe("Failure")
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: long, icon: null })))._tag).toBe("Failure")
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: "short", icon: "👨‍👩‍👧" })))._tag).toBe(
        "Success",
      )
      // An icon is one emoji, not a sentence, and never empty.
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: null, icon: "x".repeat(17) })))._tag).toBe(
        "Failure",
      )
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: null, icon: "" })))._tag).toBe("Failure")
      // Apps from before icons send none; both calls still decode.
      expect((yield* Effect.exit(update({ roomId: "r_1", name: "ok", topic: null })))._tag).toBe("Success")
      expect((yield* Effect.exit(create({ groupId: "g_1", name: "ok", sectionId: null, topic: null })))._tag).toBe(
        "Success",
      )
    }),
  )
  it.effect("room names take any language and inner spaces, not edge spaces or control characters", () =>
    Effect.gen(function* () {
      const ok = (name: string) => Effect.exit(Schema.decodeUnknownEffect(RoomName)(name))
      for (const good of ["general", "Design Review", "الإدارة العامة", "日本 チーム", "x".repeat(40), "a"])
        expect((yield* ok(good))._tag, good).toBe("Success")
      for (const bad of ["", " lead", "lead ", "a\nb", "a\u0000b", "x".repeat(41)])
        expect((yield* ok(bad))._tag, JSON.stringify(bad)).toBe("Failure")
    }),
  )
  it.effect("round-trips a live event", () =>
    Effect.gen(function* () {
      const ev = { _tag: "Typing", conversationId: "c_1", threadRootId: "m_1", memberId: "p_1" }
      const decoded = yield* Schema.decodeUnknownEffect(LiveEvent)(ev)
      expect(yield* Schema.encodeEffect(LiveEvent)(decoded)).toEqual(ev)
    }),
  )
  it("declares every rpc once", () => {
    expect(NawahRpcs.requests.size).toBeGreaterThan(40)
    expect([...ConnectorRpcs.requests.keys()]).toEqual([
      "connector.hello",
      "connector.commands",
      "connector.result",
      "connector.turnEvent",
    ])
  })

  it("decodes a Bot from a server older than guest mode as guestAccess off", () => {
    // A server deployed before guest mode sends Bots without the key; one such Bot must not fail the whole bootstrap.
    const bot = Schema.decodeUnknownSync(Bot)({
      id: "b_1",
      ownerId: "p_1",
      handle: "jai2",
      displayName: "Jai2",
      connectorId: "k_1",
      t3ProjectId: "proj",
      t3ProjectName: "apps",
      replyIn: "mention-or-reply",
      chatMode: "threads",
      runtimeMode: "approval-required",
      model: null,
      photoUpdatedAt: null,
      createdAt: 1797522998233,
    })
    expect(bot.guestAccess).toBe("off")
  })

  it("decodes a Bot from a server older than Bot access with today's defaults", () => {
    const bot = Schema.decodeUnknownSync(Bot)({
      id: "b_1",
      ownerId: "p_1",
      handle: "jai2",
      displayName: "Jai2",
      connectorId: "k_1",
      t3ProjectId: "proj",
      t3ProjectName: "apps",
      replyIn: "mention",
      chatMode: "threads",
      runtimeMode: "auto",
      model: null,
      photoUpdatedAt: null,
      createdAt: 1,
    })
    expect(bot).toMatchObject({ useAccess: "members", chatAccess: "owner", paused: false, guestAccess: "off" })
    expect(bot.levelCaps).toEqual(DEFAULT_LEVEL_CAPS)
  })

  it("decodes a Bot and a skill from servers and connectors older than templates", () => {
    const bot = Schema.decodeUnknownSync(Bot)({
      id: "b_1",
      ownerId: "p_1",
      handle: "jai2",
      displayName: "Jai2",
      connectorId: "k_1",
      t3ProjectId: "proj",
      t3ProjectName: "apps",
      replyIn: "mention",
      chatMode: "threads",
      runtimeMode: "auto",
      model: null,
      photoUpdatedAt: null,
      createdAt: 1,
    })
    expect(bot.template).toBeNull()
    expect(Schema.decodeUnknownSync(BotSkill)({ name: "review", description: null }).place).toBeNull()
    // An older connector is sent no skills, and an older server sends none.
    expect(Schema.decodeUnknownSync(Recipe)({ version: 1, soul: "", instructions: "" })).not.toHaveProperty("skills")
  })

  it("decodes an Inbox item, a grant and a request from servers that didn't send the newer keys", () => {
    const item = Schema.decodeUnknownSync(InboxItem)({
      id: "i_1",
      personId: "p_1",
      kind: "mention",
      actorId: "p_2",
      conversationId: null,
      messageId: null,
      approvalId: null,
      groupId: null,
      preview: "hi",
      createdAt: 1,
      readAt: null,
    })
    expect(item.requestId).toBeNull()
    expect(
      Schema.decodeUnknownSync(BotGrant)({
        botId: "b_1",
        subjectKind: "group",
        subjectId: "g_1",
        level: "user",
        by: "p_1",
        createdAt: 1,
      }).subjectName,
    ).toBe("")
    expect(
      Schema.decodeUnknownSync(BotRequest)({
        id: "br_1",
        botId: "b_1",
        personId: "p_2",
        conversationId: "c_1",
        triggerMessageId: "m_1",
        state: "open",
        createdAt: 1,
        decidedAt: null,
      }).personName,
    ).toBe("")
  })

  it("decodes a Bot, a Connector and a runner from servers older than runners", () => {
    const bot = Schema.decodeUnknownSync(Bot)({
      id: "b_1",
      ownerId: "p_1",
      handle: "jai2",
      displayName: "Jai2",
      connectorId: "k_1",
      t3ProjectId: "proj",
      t3ProjectName: "apps",
      replyIn: "mention",
      chatMode: "threads",
      runtimeMode: "auto",
      model: null,
      photoUpdatedAt: null,
      createdAt: 1,
    })
    expect(bot).toMatchObject({ soul: "", instructions: "", recipeVersion: 0, runsOn: "owner" })
    const connector = Schema.decodeUnknownSync(Connector)({
      id: "k_1",
      ownerId: "p_1",
      name: "laptop",
      t3Version: "0.1.16",
      online: true,
      lastSeenAt: null,
      createdAt: 1,
    })
    expect(connector.capabilities).toEqual([])
    expect(
      Schema.decodeUnknownSync(BotRunner)({
        botId: "b_1",
        connectorId: "k_1",
        t3ProjectId: null,
        t3ProjectName: null,
        model: null,
        runtimeMode: "auto",
        createdAt: 1,
      }).online,
    ).toBe(false)
  })

  it("an old connector's hello has no capabilities, and an old StartTurn has no recipe", () => {
    const hello = ConnectorRpcs.requests.get("connector.hello")!
    expect(
      Schema.decodeUnknownSync(hello.payloadSchema)({ machineName: "box", t3Version: "1", connectorVersion: "1" }),
    ).toEqual({ machineName: "box", t3Version: "1", connectorVersion: "1" })
    const start = Schema.decodeUnknownSync(ConnectorCommand)({
      _tag: "StartTurn",
      commandId: "c",
      turnId: "t",
      projectId: "proj",
      t3ThreadId: null,
      title: "x",
      text: "hi",
      runtimeMode: "auto",
      model: null,
    })
    expect(start).toMatchObject({ projectId: "proj" })
    expect("recipe" in start).toBe(false)
  })

  it("every template has a name, a mode and a chat mode; Blank is empty", () => {
    expect(BOT_TEMPLATES.map((t) => t.id)).toEqual(["assistant", "coder", "reviewer", "writer", "blank"])
    for (const t of BOT_TEMPLATES) expect(t.name.length).toBeGreaterThan(0)
    expect(BOT_TEMPLATES.find((t) => t.id === "blank")).toMatchObject({ soul: "", instructions: "" })
    for (const t of BOT_TEMPLATES.filter((t) => t.id !== "blank")) expect(t.soul.length).toBeGreaterThan(0)
  })

  it("a turn runs at the stricter of the Bot's mode and a cap's", () => {
    expect(stricterMode("auto", "approval-required")).toBe("approval-required")
    expect(stricterMode("approval-required", "full-access")).toBe("approval-required")
    expect(stricterMode("auto", "auto")).toBe("auto")
  })

  it("decodes conversation members from a server older than guest mode with no guests", () => {
    expect(Schema.decodeUnknownSync(ConversationMembers)({ people: [], bots: [] }).guests).toEqual([])
  })

  it("decodes a Message from a server older than rich messages as content null", () => {
    const msg = Schema.decodeUnknownSync(Message)({
      id: "m_1",
      conversationId: "c_1",
      seq: 1,
      authorId: "p_1",
      kind: "text",
      body: "hi",
      threadRootId: null,
      alsoSentToRoom: false,
      replyTo: null,
      mentions: [],
      reactions: [],
      replyCount: 0,
      lastReplyAt: null,
      threadTitle: null,
      threadClosedAt: null,
      threadClosedBy: null,
      botTurnId: null,
      ref: null,
      streaming: false,
      createdAt: 1,
      editedAt: null,
      deletedAt: null,
    })
    expect(msg.content).toBeNull()
    expect(msg.tags).toEqual([])
    expect(msg.channelId).toBeNull()
    expect(msg.signature).toBeNull()
    expect(msg.views).toBeNull()
  })

  it("decodes payloads from servers older than channels", () => {
    const conv = Schema.decodeUnknownSync(Conversation)({
      id: "c_1",
      kind: "chat",
      roomId: null,
      groupId: null,
      botId: null,
      createdAt: 1,
    })
    expect(conv.channelId).toBeNull()
    const folder = Schema.decodeUnknownSync(FolderDraft)({
      name: "Work",
      emoji: null,
      types: { contacts: true, nonContacts: false, groups: true, bots: false },
      include: [],
      exclude: [],
      excludeRead: false,
      excludeMuted: false,
      pinned: [],
    })
    expect(folder.types.channels).toBe(false)
    expect(folder.channels).toEqual([])
    const changed = Schema.decodeUnknownSync(LiveEvent)({
      _tag: "GroupChanged",
      group: { id: "g_1", name: "G", ownerId: "p_1", photoUpdatedAt: null, createdAt: 1 },
      sections: [],
      rooms: [],
    })
    expect(changed._tag === "GroupChanged" && changed.channelLinks).toEqual([])
  })

  it("feed prefs default: Feed tab after the first channel, ask on join with Feed preselected", () => {
    expect(Schema.decodeUnknownSync(FeedPrefs)(DEFAULT_FEED_PREFS)).toEqual({
      tab: "auto",
      defaultShowIn: "feed",
      askOnJoin: true,
      view: "posts",
      markReadOnScroll: true,
    })
    expect(showsInChats("both") && showsInFeed("both")).toBe(true)
    expect(showsInChats("feed")).toBe(false)
  })

  it("decodes a Room from a server older than room kinds as a chat room with no tags", () => {
    const room = Schema.decodeUnknownSync(Room)({
      id: "r_1",
      groupId: "g_1",
      sectionId: null,
      conversationId: "c_1",
      name: "general",
      topic: null,
      icon: null,
      position: 1,
      kind: "chat",
    })
    expect(room.tags).toEqual([])
  })

  it("room tag names: 1–20 characters, no space at either end", () => {
    const ok = Schema.is(RoomTagName)
    expect(ok("Bug")).toBe(true)
    expect(ok("سؤال")).toBe(true)
    expect(ok(" Bug")).toBe(false)
    expect(ok("")).toBe(false)
    expect(ok("x".repeat(21))).toBe(false)
  })

  it("decodes pins: a pinned message, the pinned notice, and the pin fields, which an older server omits", () => {
    const message = {
      id: "m_1",
      conversationId: "c_1",
      seq: 1,
      authorId: "p_1",
      kind: "text",
      body: "Release checklist",
      threadRootId: null,
      alsoSentToRoom: false,
      replyTo: null,
      mentions: [],
      reactions: [],
      replyCount: 0,
      lastReplyAt: null,
      threadTitle: null,
      threadClosedAt: null,
      threadClosedBy: null,
      botTurnId: null,
      ref: null,
      streaming: false,
      createdAt: 1,
      editedAt: null,
      deletedAt: null,
    }
    // An older server sends no pin fields: they default.
    const old = Schema.decodeUnknownSync(Message)(message)
    expect(old.pinnedAt).toBeNull()
    expect(old.pinnedBy).toBeNull()
    expect(Schema.decodeUnknownSync(Message)({ ...message, pinnedAt: 5, pinnedBy: "p_2" })).toMatchObject({
      pinnedAt: 5,
      pinnedBy: "p_2",
    })
    const pin = Schema.decodeUnknownSync(PinnedMessage)({ message, pinnedAt: 2, pinnedBy: "p_2", onlyForMe: false })
    expect(pin.message.body).toBe("Release checklist")
    expect(
      Schema.decodeUnknownSync(GroupEvent)({
        type: "pinned",
        actor: "p_2",
        message: "m_1",
        excerpt: "Release checklist",
      }),
    ).toMatchObject({ type: "pinned" })
    const item = {
      id: "i_1",
      personId: "p_1",
      kind: "mention",
      actorId: "p_2",
      conversationId: "c_1",
      messageId: "m_1",
      approvalId: null,
      groupId: null,
      preview: "Release checklist",
      createdAt: 1,
      readAt: null,
    }
    // A pin notification is a "mention" older clients decode; `pin` defaults to false from an older server.
    expect(Schema.decodeUnknownSync(InboxItem)(item).pin).toBe(false)
    expect(Schema.decodeUnknownSync(InboxItem)({ ...item, pin: true })).toMatchObject({ kind: "mention", pin: true })
    expect(() => Schema.decodeUnknownSync(InboxItem)({ ...item, kind: "pin" })).toThrow()
    // No live event of its own: older clients can't decode an unknown tag.
    expect(() =>
      Schema.decodeUnknownSync(LiveEvent)({ _tag: "PinsChanged", conversationId: "c_1", threadRootId: null }),
    ).toThrow()
  })
})
