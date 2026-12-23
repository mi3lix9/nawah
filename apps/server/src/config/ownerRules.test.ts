import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import {
  CAPABILITY_MODE_CAP,
  OPEN_RULES,
  type AutomationDraft,
  type BotId,
  type RuntimeMode,
  type ServerRules,
  type StoryHours,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { NAWAH_TEMPLATES } from "@nawah/templates/nawah"
import { Clock, Effect, Layer } from "effect"
import { HttpRouter } from "effect/http"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, makeConnector, fakeConnector, turnStates, until, waitFor } from "../../test/bots.ts"
import { baseUrl } from "../../test/httpServer.ts"
import { flush, groupWith, makeTestApp, person, send, signedUp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { ApprovalService } from "../bots/ApprovalService.ts"
import { Bot } from "../bots/Bot.ts"
import { BotPlaces } from "../bots/BotPlaces.ts"
import { BotService } from "../bots/BotService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { ConnectionService } from "../connections/ConnectionService.ts"
import { ConnectionRoutes } from "../connections/routes.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { PageMetas } from "../links/PageMetas.ts"
import { syncBot } from "../connectors/online.ts"
import { MediaService } from "../media/MediaService.ts"
import { MediaRoutes } from "../media/routes.ts"
import { StoryService, type PostStory } from "../stories/StoryService.ts"
import { TemplateBots } from "../templates/TemplateBots.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { OPEN_SETTINGS } from "./ownerSettings.ts"

const appWith = (rules: Partial<ServerRules>) =>
  makeTestApp(PhotoStore.layerMemory, { owner: { ...OPEN_SETTINGS, rules: { ...OPEN_RULES, ...rules } } })

const serverWith = (rules: Partial<ServerRules>) =>
  HttpRouter.serve(Layer.mergeAll(ConnectionRoutes, MediaRoutes)).pipe(
    Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
    Layer.provideMerge(appWith(rules)),
  )

const forbidden = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(Effect.asVoid(self)).pipe(Effect.map((e) => e as { _tag: string; message: string }))

const story: PostStory = {
  content: { _tag: "text", text: "hello", background: 1 },
  caption: "",
  audience: { _tag: "contacts", except: [] },
  groupId: null,
  hours: 24 as StoryHours,
  keepOnProfile: false,
  allowSaving: true,
}

const channelDraft = { name: "News", handle: null, about: null, visibility: "private" as const }

const upload = (token: string, bytes: number) =>
  Effect.flatMap(baseUrl, (url) =>
    Effect.promise(async () => {
      const res = await fetch(`${url}/api/media`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/octet-stream",
          "x-nawah-media": JSON.stringify({ name: "blob" }),
        },
        body: new Uint8Array(bytes),
      })
      return { status: res.status, json: (await res.json()) as { message?: string } }
    }),
  )

/** A webhook and a web chat Connection stored from before they were turned off; their two inbound requests. */
const inbound = (groupId: string, roomId: string, ownerId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    for (const [id, kind] of [
      ["cn_hook", "webhook"],
      ["cn_chat", "web-chat"],
    ])
      yield* sql`INSERT INTO connections (id, group_id, room_id, kind, name, enabled, hook_key, created_by, created_at)
                 VALUES (${id}, ${groupId}, ${roomId}, ${kind}, 'Old', true, 'key', ${ownerId}, 1)`
    const url = yield* baseUrl
    return yield* Effect.promise(() =>
      Promise.all([
        fetch(`${url}/api/hooks/connections/cn_hook/key`, {
          method: "POST",
          body: JSON.stringify({ from: "u1", text: "hi" }),
        }).then((r) => r.status),
        fetch(`${url}/api/chat/cn_chat/messages`, { method: "POST", body: JSON.stringify({ text: "hi" }) }).then(
          (r) => r.status,
        ),
      ]),
    )
  })

/** Who can download a file posted in a public channel: its uploader, a subscriber, and someone who only reads it. */
const channelMediaReaders = (key: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const media = yield* MediaService
    const auth = yield* AuthService
    const [poster, subscriber, reader] = [yield* signedUp("poster"), yield* signedUp("sub"), yield* signedUp("reader")]
    const file = yield* media.upload(poster.person.id, "text/plain", new Uint8Array([1, 2, 3]), { name: "a" } as never)
    const [ch, c, m] = [`ch_${key}`, `c_${key}`, `m_${key}`]
    yield* sql`INSERT INTO conversations (id, kind, channel_id, created_at) VALUES (${c}, 'channel', ${ch}, 1)`
    yield* sql`INSERT INTO channels (id, conversation_id, name, handle, visibility, created_at)
               VALUES (${ch}, ${c}, 'Files', ${key}, 'public', 1)`
    yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES (${c}, ${subscriber.person.id})`
    yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
               VALUES (${m}, ${c}, 1, ${poster.person.id}, 'text', '', 1)`
    yield* sql`INSERT INTO message_media (message_id, media_id) VALUES (${m}, ${file.id})`
    return yield* Effect.forEach([poster, subscriber, reader], (who) =>
      Effect.gen(function* () {
        const [session] = yield* auth.sessions(who.person.id, "" as never)
        const { ticket } = yield* media.ticket(who.person.id, session!.id)
        return (yield* media.open(ticket, file.id)) !== null
      }),
    )
  })

it.layer(serverWith({ channels: false, stories: false, connections: false, maxFileMb: 1 }), { timeout: 120_000 })(
  "owner rules: off",
  (it) => {
    it.effect("channels: nothing to make, join, open, post to or share; what is stored stays", () =>
      Effect.gen(function* () {
        const channels = yield* ChannelService
        const sql = yield* SqlClient.SqlClient
        const ann = yield* person("ann")
        // A public channel from before the setting.
        yield* sql`INSERT INTO conversations (id, kind, channel_id, created_at) VALUES ('c_old', 'channel', 'ch_old', 1)`
        yield* sql`INSERT INTO channels (id, conversation_id, name, handle, visibility, created_at)
                   VALUES ('ch_old', 'c_old', 'Old', 'oldnews', 'public', 1)`
        yield* sql`INSERT INTO channel_members (channel_id, member_id, role, show_in, joined_at)
                   VALUES ('ch_old', ${ann.id}, 'owner', 'both', 1)`
        yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES ('c_old', ${ann.id})`
        const id = "ch_old" as never

        const refused = yield* Effect.forEach(
          [
            forbidden(channels.create(ann.id, channelDraft)),
            forbidden(channels.join(ann.id, { channelId: id, code: null, showIn: "both", topics: null })),
            forbidden(channels.resolve(ann.id, "oldnews")),
            forbidden(channels.previewInvite(ann.id, "code")),
            forbidden(channels.get(ann.id, id)),
            forbidden(channels.link(ann.id, { channelId: id, groupId: "g" as never, sectionId: null, topicIds: null })),
            forbidden(send(ann.id, "c_old" as never, "post")),
          ],
          (e) => e,
        )
        expect(refused.map((e) => e.message)).toEqual(refused.map(() => "Channels are off on this server"))
        expect(yield* channels.mine(ann.id)).toEqual([])
        expect(yield* channels.feedPosts(ann.id, null, null, null, 20)).toEqual([])
        expect(yield* (yield* PageMetas).card("/ch/ch_old")).toBeNull()
        expect(yield* sql`SELECT 1 FROM channels`).toHaveLength(1)
      }),
    )

    it.effect("channels: an automation that posted to one is skipped, and its Bot goes on working", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const automations = yield* AutomationService
        const { owner, bot, chat, fake } = yield* botWorld("mention", { runtimeMode: "auto", model: null })
        yield* sql`INSERT INTO conversations (id, kind, channel_id, created_at) VALUES ('c_auto', 'channel', 'ch_auto', 1)`
        yield* sql`INSERT INTO channels (id, conversation_id, name, visibility, created_at) VALUES ('ch_auto', 'c_auto', 'Old', 'private', 1)`
        yield* sql`INSERT INTO channel_members (channel_id, member_id, role, show_in, joined_at) VALUES ('ch_auto', ${bot.id}, 'admin', 'both', 1)`
        yield* sql`INSERT INTO participants (conversation_id, member_id) VALUES ('c_auto', ${bot.id})`
        const a = yield* automations.save(owner.id, bot.id, null, {
          name: "Post",
          enabled: true,
          when: { _tag: "webhook" },
          prompt: "Go",
          target: { _tag: "bot-chat" },
          activeHours: null,
          timeZone: "UTC",
          thread: "fresh",
          skipIfNothingNew: false,
        })
        // As it was saved while Channels were on.
        yield* sql`UPDATE automations SET target_json = '{"_tag":"conversation","conversationId":"c_auto"}'::jsonb WHERE id = ${a.id}`
        yield* automations.queueRun(a.id, { reason: "Webhook" })
        yield* schedulerRound
        yield* waitFor(
          sql<{ outcome: string }>`SELECT outcome FROM automation_runs WHERE automation_id = ${a.id}`,
          (r) => r[0]?.outcome === "skipped",
        )
        yield* send(owner.id, chat.id, "still there?")
        yield* until(
          () => fake.starts().length,
          (n) => n === 1,
        )
      }),
    )

    it.effect("channels: a file posted in one is only its uploader's to download", () =>
      Effect.gen(function* () {
        expect(yield* channelMediaReaders("filesoff")).toEqual([true, false, false])
      }),
    )

    it.effect("stories: posting is refused and the lists are empty", () =>
      Effect.gen(function* () {
        const stories = yield* StoryService
        const ann = yield* person("ann")
        expect((yield* forbidden(stories.post(ann.id, story))).message).toBe("Stories are off on this server")
        for (const tried of [
          forbidden(stories.react(ann.id, "st" as never, "🔥")),
          forbidden(stories.view(ann.id, "st" as never)),
          forbidden(stories.keep(ann.id, "st" as never, true)),
          forbidden(stories.reply(ann.id, "st" as never, "hi", "client-1234")),
        ])
          expect((yield* tried)._tag).toBe("Forbidden")
        expect((yield* stories.feed(ann.id)).mine.stories).toEqual([])
        expect(yield* stories.archive(ann.id, 0, 10)).toEqual([])
        expect(yield* stories.profile(ann.id, { _tag: "person", personId: ann.id }, 0, 10)).toEqual([])
      }),
    )

    it.effect("connections: none listed, saved or answered", () =>
      Effect.gen(function* () {
        const connections = yield* ConnectionService
        const {
          owner,
          group,
          rooms: [room],
        } = yield* groupWith(["ann"])
        const draft = { kind: "webhook" as const, name: "Orders", roomId: room!.id, enabled: true }
        expect((yield* forbidden(connections.save(owner.id, group.id, null, draft))).message).toBe(
          "Connections are off on this server",
        )
        expect(yield* inbound(group.id, room!.id, owner.id)).toEqual([404, 404])
        expect(yield* connections.list(owner.id, group.id)).toEqual([])
      }),
    )

    it.effect("files: over the limit is refused with the limit, up to it goes through", () =>
      Effect.gen(function* () {
        const { token } = yield* signedUp("ann")
        const big = yield* upload(token, 1024 * 1024 + 1)
        expect(big).toMatchObject({ status: 413, json: { message: "Files can be up to 1 MB" } })
        expect((yield* upload(token, 1024)).status).toBe(201)
      }),
    )
  },
)

it.layer(serverWith({}), { timeout: 120_000 })("owner rules: a server that sets nothing", (it) => {
  it.effect("a public channel's files are anyone's to download", () =>
    Effect.gen(function* () {
      expect(yield* channelMediaReaders("fileson")).toEqual([true, true, true])
    }),
  )

  it.effect("channels, stories, Connections and Bots all work", () =>
    Effect.gen(function* () {
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const channel = yield* (yield* ChannelService).create(owner.id, channelDraft)
      expect((yield* (yield* ChannelService).mine(owner.id)).length).toBe(1)
      const code = yield* (yield* ChannelService).inviteCode(owner.id, channel.channel.id)
      expect(yield* (yield* PageMetas).card(`/cj/${code}`)).not.toBeNull()
      yield* (yield* StoryService).post(owner.id, story)
      expect((yield* (yield* StoryService).feed(owner.id)).mine.stories).toHaveLength(1)
      expect(yield* inbound(group.id, room!.id, owner.id)).toEqual([202, 200])
      expect(yield* (yield* ConnectionService).list(owner.id, group.id)).toHaveLength(2)
      const { bot } = yield* botWorld("mention", { runtimeMode: "full-access", model: null })
      expect(bot.runtimeMode).toBe("full-access")
    }),
  )
})

it.layer(appWith({ createBots: "admins" }), { timeout: 120_000 })("owner rules: createBots", (it) => {
  it.effect("only an admin makes a Bot", () =>
    Effect.gen(function* () {
      expect((yield* forbidden(botWorld())).message).toBe("Only admins can make Bots on this server")
      const sql = yield* SqlClient.SqlClient
      const boss = yield* person("boss")
      expect(yield* (yield* Workspace).claim(boss.id, null)).toBe(true)
      const { connectorId } = yield* makeConnector(boss)
      yield* fakeConnector(connectorId)
      yield* syncBot(connectorId)
      // Nor from a template.
      const { id, digest } = NAWAH_TEMPLATES[0]!
      const input = {
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: "from_template",
        displayName: "Mine",
        replyIn: "mention",
        runtimeMode: "approval-required",
        model: null,
        template: { ref: { _tag: "nawah", id }, digest },
      } as const
      const made = yield* TemplateBots
      expect((yield* forbidden(made.create((yield* person("cat")).id, input))).message).toBe(
        "Only admins can make Bots on this server",
      )
      const bot = yield* (yield* BotService).create(boss.id, {
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: "bossbot",
        displayName: "Boss Bot",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      expect(bot.ownerId).toBe(boss.id)
      expect(yield* sql`SELECT 1 FROM bots`).toHaveLength(1)
    }),
  )
})

const settle = (botId: BotId) =>
  Effect.flatMap(Bot.client, (client) =>
    client(botId).TurnEvent({ event: { _tag: "Text", turnId: "t_none" as TurnId, text: "" } }),
  ).pipe(Effect.orDie, Effect.andThen(flush))

const done =
  (t: string) =>
  (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: t })

/** A Bot made before the cap: its stored mode is full access. */
const uncapped = (botId: BotId, mode: RuntimeMode = "full-access") =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql`UPDATE bots SET runtime_mode = ${mode} WHERE id = ${botId}`,
  )

it.layer(appWith({ botMaxAccess: "auto-accept-edits" }), { timeout: 120_000 })("owner rules: Bot cap", (it) => {
  it.effect("a Bot above the cap isn't made or raised; one from before is capped on the owner's turn", () =>
    Effect.gen(function* () {
      const tooHigh = yield* forbidden(botWorld("mention", { runtimeMode: "full-access", model: null }))
      expect(tooHigh.message).toBe('Bots on this server can run at most in "auto-accept-edits" mode')
      const { owner, bot, chat, fake } = yield* botWorld("mention", { runtimeMode: "approval-required", model: null })
      const bots = yield* BotService
      const change = {
        displayName: "Pony",
        replyIn: bot.replyIn,
        runtimeMode: "auto" as RuntimeMode,
        model: null,
      }
      expect((yield* forbidden(bots.update(owner.id, bot.id, change)))._tag).toBe("Forbidden")
      yield* uncapped(bot.id)
      // Saving what it already has stays possible.
      yield* bots.update(owner.id, bot.id, { ...change, runtimeMode: "full-access" })
      yield* send(owner.id, chat.id, "go")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]).toMatchObject({
        runtimeMode: "auto-accept-edits",
        maxRuntimeMode: "auto-accept-edits",
      })
      // The approval says whose limit it was, and the owner's own rules don't answer above it.
      const approvals = yield* ApprovalService
      yield* approvals.addRule(bot.id, "command", "ls", "exact", owner.id)
      yield* fake.emit(bot.id, (turnId) => ({
        _tag: "ApprovalRequested",
        turnId,
        requestId: "r_cap" as never,
        tool: "command",
        summary: "ls",
        detail: null,
        text: "ls",
        shell: "posix",
      }))
      expect(yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)).toMatchObject([
        { reason: "server-limit", similar: null },
      ])
      // The Group's settings can't raise it either, and its admins see what really runs.
      const { group } = yield* (yield* GroupService).create(owner.id, "Team", "general", [])
      yield* (yield* GroupService).addBot(owner.id, group.id, bot.id)
      const places = yield* BotPlaces
      yield* places.set(owner.id, bot.id, group.id, { mode: "full-access", memberMode: "full-access" })
      expect((yield* places.inGroup(owner.id, group.id))[0]!.modes).toEqual({
        owner: "auto-accept-edits",
        trusted: "auto-accept-edits",
        user: "auto-accept-edits",
      })
    }),
  )

  it.effect("an automation's turn is capped", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const { owner, bot, fake } = yield* botWorld("mention", { runtimeMode: "approval-required", model: null })
      yield* uncapped(bot.id)
      const draft: AutomationDraft = {
        name: "Brief",
        enabled: true,
        when: { _tag: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" },
        prompt: "Today",
        target: { _tag: "bot-chat" },
        activeHours: null,
        timeZone: "UTC",
        thread: "fresh",
        skipIfNothingNew: false,
      }
      const a = yield* automations.save(owner.id, bot.id, null, draft)
      yield* TestClock.adjust(a.nextAt! - (yield* Clock.currentTimeMillis))
      yield* schedulerRound
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]!.runtimeMode).toBe("auto-accept-edits")
    }),
  )

  it.effect("a guest's turn is capped", () =>
    Effect.gen(function* () {
      const { owner, bot, fake } = yield* botWorld("mention", { runtimeMode: "approval-required", model: null })
      yield* uncapped(bot.id)
      // Guests run at the Bot's own mode here, so only the server's cap holds them.
      yield* (yield* BotService).update(owner.id, bot.id, {
        displayName: "Pony",
        replyIn: "mention",
        runtimeMode: "full-access",
        model: null,
        guestAccess: "everyone",
        levelCaps: {
          trusted: { runtimeMode: null, tools: [], turnsPerHour: 60 },
          user: { runtimeMode: null, tools: [], turnsPerHour: 10 },
        },
      })
      const { people, rooms } = yield* groupWith(["cat"])
      yield* send(people[0]!.id, rooms[0]!.conversationId, `@${bot.handle} hello`)
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]!.runtimeMode).toBe("auto-accept-edits")
      yield* fake.emit(bot.id, done("hi"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      yield* settle(bot.id)
    }),
  )
})

it.layer(appWith({ botMaxAccess: "auto" }), { timeout: 120_000 })("owner rules: Bot cap auto", (it) => {
  it.effect('"auto" goes only to a computer that holds the cap, so it can\'t fall back to full access', () =>
    Effect.gen(function* () {
      const { owner, chat, fake, connectorId, bot } = yield* botWorld()
      yield* send(owner.id, chat.id, "one")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]!.runtimeMode).toBe("approval-required")
      yield* fake.emit(bot.id, done("ok"))
      yield* waitFor(turnStates(bot.id), (s) => s.join() === "completed")
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE connectors SET capabilities = ${JSON.stringify([CAPABILITY_MODE_CAP])}::jsonb
                 WHERE id = ${connectorId}`
      yield* send(owner.id, chat.id, "two")
      yield* until(
        () => fake.starts().length,
        (n) => n === 2,
      )
      expect(fake.starts()[1]).toMatchObject({ runtimeMode: "auto", maxRuntimeMode: "auto" })
    }),
  )
})
