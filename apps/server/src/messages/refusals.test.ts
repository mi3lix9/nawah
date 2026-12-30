import { it } from "@effect/vitest"
import { type BotId, FAILURES, OPEN_RULES, type Person, type StoryHours } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { makeTestApp, person, send } from "../../test/support.ts"
import { Admission } from "../auth/Admission.ts"
import { BotService } from "../bots/BotService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { BotConsent } from "../consent/BotConsent.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { StoryService } from "../stories/StoryService.ts"
import { MessageService } from "./MessageService.ts"

// What is refused first when more than one rule says no: the policies (`rpc/handlers.ts`, policies.test.ts), permission, the
// question about a Bot, the words. Each says what to do next, so the later one is no use before the earlier one is settled.

/** A word of Nawah's own list. */
const BAD = "p0rn"
const why = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => {
    const { code, _tag } = e as { code?: string; _tag: string }
    return code ?? _tag
  })

/** Ann's public Channel with her Bot in it, and Ben, who hasn't been asked about the Bot. */
const channelWorld = Effect.gen(function* () {
  const w = yield* botWorld()
  const channels = yield* ChannelService
  const ben = yield* person("ben")
  const { channel } = yield* channels.create(w.owner.id, {
    name: "News",
    handle: `news_${Math.random().toString(36).slice(2, 8)}`,
    about: null,
    visibility: "public",
  })
  yield* channels.addBot(w.owner.id, channel.id, w.bot.id as BotId)
  yield* (yield* SqlClient.SqlClient)`UPDATE bots SET use_access = 'members', chat_access = 'everyone' WHERE id = ${w.bot.id}`
  const place = channel.conversationId
  const root = yield* send(w.owner.id, place, "A good post")
  yield* channels.join(ben.id, { channelId: channel.id, code: null, showIn: "chats", topics: null })
  return { ...w, ben, channel, place, root, at: { threadRootId: root.id } }
})
const allow = (who: Person, botId: string, company: string) =>
  Effect.flatMap(BotConsent, (c) => c.set(who.id, { _tag: "bot", botId: botId as BotId }, [company], true))

it.layer(makeTestApp(PhotoStore.layerMemory, { consent: "asked" }), { timeout: 120_000 })(
  "what is refused first",
  (it) => {
    it.effect("a comment: permission, then the Bot's question, then the words", () =>
      Effect.gen(function* () {
        const w = yield* channelWorld
        const ask = `@${w.bot.handle} ${BAD}`
        // Only an admin posts: that comes before the Bot and the words.
        expect(yield* Effect.flip(send(w.ben.id, w.place, ask))).toMatchObject({
          _tag: "Forbidden",
          message: "Only the channel's admins can post",
        })
        expect(yield* why(send(w.ben.id, w.place, ask, w.at))).toBe("bot-consent")
        expect(yield* why(send(w.ben.id, w.place, BAD, w.at))).toBe("AgainstRules")
        yield* allow(w.ben, w.bot.id, `owner:${w.owner.id}`)
        expect(yield* why(send(w.ben.id, w.place, ask, w.at))).toBe("AgainstRules")
        expect((yield* send(w.ben.id, w.place, `@${w.bot.handle} good`, w.at)).body).toContain("good")
        // The Bot's owner is never asked; the words are theirs to mind too.
        expect(yield* why(send(w.owner.id, w.place, ask, w.at))).toBe("AgainstRules")
      }),
    )

    it.effect("an edit: whose it is, then the words", () =>
      Effect.gen(function* () {
        const w = yield* channelWorld
        const messages = yield* MessageService
        expect(yield* why(messages.edit(w.ben.id, w.root.id, BAD))).toBe("Forbidden")
        expect(yield* why(messages.edit(w.owner.id, w.root.id, BAD))).toBe("AgainstRules")
      }),
    )

    it.effect("a forward into a Channel: permission, then the words, of all of it before the first copy", () =>
      Effect.gen(function* () {
        const w = yield* channelWorld
        const messages = yield* MessageService
        const groups = yield* GroupService
        const { room } = yield* groups.create(w.owner.id, "Team", "general", [w.ben.id])
        const from = [
          yield* send(w.owner.id, room.conversationId, "fine"),
          yield* send(w.owner.id, room.conversationId, BAD),
        ].map((m) => m.id)
        const count = Effect.map(messages.list(w.owner.id, w.place, null, 50), (all) => all.length)
        const before = yield* count
        expect(yield* why(messages.forward(w.ben.id, from, w.place, false, "fwd-ben"))).toBe("Forbidden")
        expect(yield* why(messages.forward(w.owner.id, from, w.place, false, "fwd-ann"))).toBe("AgainstRules")
        expect(yield* count).toBe(before)
        // Into a Bot Chat only the question counts: nobody looks at the words of a chat.
        const chat = yield* (yield* BotService).openChat(w.ben.id, w.bot.id)
        expect(yield* why(messages.forward(w.ben.id, from, chat.id, false, "fwd-bot"))).toBe("bot-consent")
        yield* allow(w.ben, w.bot.id, `owner:${w.owner.id}`)
        expect(yield* messages.forward(w.ben.id, from, chat.id, false, "fwd-bot-2")).toHaveLength(2)
      }),
    )

    it.effect("a Group's Story: permission, then the words", () =>
      Effect.gen(function* () {
        const w = yield* channelWorld
        const stories = yield* StoryService
        const { group } = yield* (yield* GroupService).create(w.owner.id, "Team", "general", [w.ben.id])
        const story = {
          groupId: group.id,
          content: { _tag: "text", text: BAD, background: 1 },
          caption: "",
          audience: null,
          hours: 24 as StoryHours,
          keepOnProfile: false,
          allowSaving: true,
        } as never
        expect(yield* why(stories.post(w.ben.id, story))).toBe("Forbidden")
        expect(yield* why(stories.post(w.owner.id, story))).toBe("AgainstRules")
      }),
    )

    it.effect("deleting a Bot takes the answers people gave about it, and nobody else's", () =>
      Effect.gen(function* () {
        const [w, other] = [yield* channelWorld, yield* channelWorld]
        const sql = yield* SqlClient.SqlClient
        yield* allow(w.ben, w.bot.id, `owner:${w.owner.id}`)
        yield* allow(other.ben, other.bot.id, `owner:${other.owner.id}`)
        yield* (yield* BotService).remove(w.owner.id, w.bot.id)
        const left = yield* sql<{ botId: string }>`
        SELECT bot_id FROM ai_consents WHERE bot_id IN (${w.bot.id}, ${other.bot.id})`
        expect(left.map((r) => r.botId)).toEqual([other.bot.id])
      }),
    )
  },
)

it.layer(
  makeTestApp(PhotoStore.layerMemory, {
    owner: {
      ...OPEN_SETTINGS,
      rules: { ...OPEN_RULES, signUp: "invite" },
      policies: { version: "1.1", notice: null, facts: {} as never },
    },
  }),
  { timeout: 120_000 },
)("signing up", (it) => {
  it.effect("the policies, then the way in, then the words of the name", () =>
    Effect.gen(function* () {
      const { signUp } = yield* Admission
      const groups = yield* GroupService
      const ann = yield* person("ann")
      const { group } = yield* groups.create(ann.id, "Team", "general", [])
      const { code } = yield* groups.createInvite(ann.id, group.id, 3_600_000, null)
      const who = { email: "bad@test.dev", password: "correct horse", displayName: BAD }
      const agreed = { version: "1.1", oldEnough: true as const }
      const refused = (extra: object) => Effect.flip(signUp({ ...who, ...extra }))
      expect((yield* refused({}))["field" as never]).toBeUndefined()
      expect(yield* refused({ agreed })).toMatchObject({ field: "inviteCode" })
      expect(yield* refused({ agreed, inviteCode: code })).toMatchObject({
        field: "displayName",
        message: FAILURES["against-rules"],
      })
      expect((yield* signUp({ ...who, displayName: "Good", agreed, inviteCode: code })).person.displayName).toBe("Good")
    }),
  )
})
