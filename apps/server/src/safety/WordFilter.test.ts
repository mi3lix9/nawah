import { it } from "@effect/vitest"
import {
  FAILURES,
  OPEN_RULES,
  type BotId,
  type ChannelRow,
  type Message,
  type MessageId,
  type Person,
  type PersonId,
  type StoryHours,
  type TurnEvent,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, until } from "../../test/bots.ts"
import { groupWith, makeTestApp, person, send, TestApp } from "../../test/support.ts"
import { Admission } from "../auth/Admission.ts"
import { AuthService } from "../auth/AuthService.ts"
import { BotService } from "../bots/BotService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ProfileService } from "../people/ProfileService.ts"
import { type PostStory, StoryService } from "../stories/StoryService.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { WordFilter } from "./WordFilter.ts"

/** A word of Nawah's own list. */
const BAD = "p0rn"
const RULES = { _tag: "AgainstRules", message: FAILURES["against-rules"] }

let n = 0
const makeChannel = (owner: Person, visibility: "public" | "private" = "public") =>
  Effect.flatMap(Effect.service(ChannelService), (channels) =>
    channels.create(owner.id, {
      name: "News",
      handle: visibility === "public" ? `wf_${n++}_${Math.random().toString(36).slice(2, 6)}` : null,
      about: null,
      visibility,
    }),
  )
const settingsOf = ({ channel: c }: ChannelRow) => ({
  channelId: c.id,
  name: c.name,
  handle: c.handle,
  about: c.about,
  visibility: c.visibility,
  signPosts: c.signPosts,
  comments: c.comments,
})
const story = (over: Partial<PostStory>): PostStory => ({
  groupId: null,
  content: { _tag: "text", text: "hello", background: 2 },
  caption: "",
  audience: { _tag: "contacts", except: [] },
  hours: 24 as StoryHours,
  keepOnProfile: false,
  allowSaving: true,
  ...over,
})

it.layer(TestApp, { timeout: 120_000 })("the filter in public places", (it) => {
  it.effect("a Channel's posts and comments, new, edited and forwarded; the good ones pass", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const chat = yield* conversations.openChat(ann.id, ben.id)
      const said = yield* send(ann.id, chat.id, BAD)
      for (const visibility of ["public", "private"] as const) {
        const row = yield* makeChannel(ann, visibility)
        const place = row.channel.conversationId
        expect(yield* Effect.flip(send(ann.id, place, `Free ${BAD}`))).toMatchObject(RULES)
        const post = yield* send(ann.id, place, "Essex and Scunthorpe")
        const comment = { threadRootId: post.id }
        expect(yield* Effect.flip(send(ann.id, place, BAD, comment))).toMatchObject(RULES)
        const poll = {
          _tag: "poll" as const,
          poll: {
            question: "Which?",
            options: [
              { id: "a", text: "This" },
              { id: "b", text: BAD },
            ],
            multiple: false,
            anonymous: false,
          },
        }
        expect(yield* Effect.flip(send(ann.id, place, "", { content: poll }))).toMatchObject(RULES)
        const client = yield* Conversation.client
        const edit = (body: string) => client(place).Edit({ actor: ann.id, messageId: post.id, body })
        expect(yield* Effect.flip(edit(BAD))).toMatchObject(RULES)
        expect((yield* messages.thread(ann.id, post.id, null, 5)).root.body).toBe("Essex and Scunthorpe")
        expect((yield* edit("Sussex")).body).toBe("Sussex")
        expect(yield* Effect.flip(messages.rename(ann.id, post.id, BAD))).toMatchObject(RULES)
        yield* messages.setThreadTitleFromT3(post.id, BAD)
        expect((yield* messages.thread(ann.id, post.id, null, 5)).root.threadTitle).toBeNull()
        expect(yield* Effect.flip(messages.forward(ann.id, [said.id], place, false, `f${n++}`))).toMatchObject(RULES)
        // Nothing of the refused ones was kept.
        expect((yield* messages.list(ann.id, place, null, 10)).map((m) => m.body)).toEqual(["Sussex"])
      }
    }),
  )

  it.effect("never what people say in Chats, Rooms and their Threads", () =>
    Effect.gen(function* () {
      const conversations = yield* ConversationService
      const { people, rooms } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const chat = yield* conversations.openChat(ann.id, ben.id)
      const client = yield* Conversation.client
      for (const place of [chat.id, rooms[0]!.conversationId]) {
        const m = yield* send(ann.id, place, BAD)
        expect(m.body).toBe(BAD)
        expect((yield* send(ann.id, place, BAD, { threadRootId: m.id })).body).toBe(BAD)
        const edited = yield* client(place).Edit({ actor: ann.id, messageId: m.id, body: `${BAD} again` })
        expect(edited.body).toBe(`${BAD} again`)
      }
    }),
  )

  it.effect("a person's name and handle; an old name that is banned now doesn't stop a new handle", () =>
    Effect.gen(function* () {
      const profile = yield* ProfileService
      const sql = yield* SqlClient.SqlClient
      const ann = yield* person("ann")
      expect(yield* Effect.flip(profile.update(ann.id, BAD))).toMatchObject(RULES)
      expect(yield* Effect.flip(profile.update(ann.id, "Ann", "porn_ann"))).toMatchObject(RULES)
      yield* sql`UPDATE accounts SET display_name = ${BAD} WHERE id = ${ann.id}`
      const handle = `ann_${Math.random().toString(36).slice(2, 7)}`
      expect(yield* profile.update(ann.id, BAD, handle)).toMatchObject({ handle, displayName: BAD })
    }),
  )

  it.effect("sign-up names the field; a handle made from a bad email address is a plain one", () =>
    Effect.gen(function* () {
      const admission = yield* Admission
      const req = (over: object) => ({
        email: `s${n++}@test.dev`,
        password: "correct horse",
        displayName: "Sam",
        ...over,
      })
      const refused = { _tag: "Refused", message: FAILURES["against-rules"] }
      expect(yield* Effect.flip(admission.signUp(req({ displayName: BAD })))).toMatchObject({
        ...refused,
        field: "displayName",
      })
      expect(yield* Effect.flip(admission.signUp(req({ handle: "the_porn" })))).toMatchObject({
        ...refused,
        field: "handle",
      })
      const auth = yield* AuthService
      const { person: made } = yield* auth.signUp({
        email: "porn@test.dev",
        password: "correct horse",
        displayName: "سامي",
      })
      expect(made.handle).toMatch(/^user/)
    }),
  )

  it.effect("a Group's name, new and changed; its Rooms' names are its own", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["ann"])
      expect(yield* Effect.flip(groups.create(owner.id, BAD, "general", []))).toMatchObject(RULES)
      expect(yield* Effect.flip(groups.update(owner.id, group.id, BAD))).toMatchObject(RULES)
      expect((yield* groups.update(owner.id, group.id, "Niger River")).name).toBe("Niger River")
      expect((yield* groups.createRoom(owner.id, group.id, "porn", null, null, null)).name).toBe("porn")
    }),
  )

  it.effect("a public Channel's name, handle and description; a private one's when it turns public", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const sql = yield* SqlClient.SqlClient
      const ann = yield* person("ann")
      const make = (over: object) =>
        channels.create(ann.id, { name: "A", handle: `h_${n++}_wf`, about: null, visibility: "public", ...over })
      expect(yield* Effect.flip(make({ name: BAD }))).toMatchObject(RULES)
      expect(yield* Effect.flip(make({ handle: "porn_daily" }))).toMatchObject(RULES)
      expect(yield* Effect.flip(make({ about: `All about ${BAD}` }))).toMatchObject(RULES)

      const hidden = yield* make({ name: BAD, handle: null, visibility: "private" })
      const open = { ...settingsOf(hidden), visibility: "public" as const, handle: `h_${n++}_wf` }
      expect(yield* Effect.flip(channels.update(ann.id, open))).toMatchObject(RULES)
      const shown = yield* channels.update(ann.id, { ...open, name: "Good" })
      expect(shown.visibility).toBe("public")

      // Banned after it was written: other settings still change, the text itself doesn't get worse.
      yield* sql`UPDATE channels SET about = ${BAD} WHERE id = ${hidden.channel.id}`
      const now = { ...open, name: "Good", about: BAD }
      expect((yield* channels.update(ann.id, { ...now, comments: false })).comments).toBe(false)
      expect(yield* Effect.flip(channels.update(ann.id, { ...now, about: `${BAD}!` }))).toMatchObject(RULES)
    }),
  )

  it.effect("a Story's text and caption", () =>
    Effect.gen(function* () {
      const stories = yield* StoryService
      const ann = yield* person("ann")
      const text = { _tag: "text" as const, text: BAD, background: 2 }
      expect(yield* Effect.flip(stories.post(ann.id, story({ content: text })))).toMatchObject(RULES)
      expect(yield* Effect.flip(stories.post(ann.id, story({ caption: BAD })))).toMatchObject(RULES)
      expect((yield* stories.post(ann.id, story({}))).content).toMatchObject({ text: "hello" })
    }),
  )

  it.effect("a Bot's name; its posts like a person's; a reply that is being written is held back", () =>
    Effect.gen(function* () {
      const bots = yield* BotService
      const channels = yield* ChannelService
      const messages = yield* MessageService
      const { owner, bot, fake } = yield* botWorld()
      expect(yield* Effect.flip(bots.update(owner.id, bot.id, { displayName: BAD }))).toMatchObject(RULES)

      const row = yield* makeChannel(owner)
      yield* channels.addBot(owner.id, row.channel.id, bot.id as BotId)
      const place = row.channel.conversationId
      const say = (body: string) =>
        messages.send({
          conversationId: place,
          authorId: bot.id,
          body,
          clientId: null,
          threadRootId: null,
          alsoSentToRoom: false,
        })
      expect(yield* Effect.flip(say(BAD))).toMatchObject(RULES)
      const post = yield* say("A good post")
      yield* send(owner.id, place, `@${bot.handle} go on`, { threadRootId: post.id })
      yield* until(
        () => fake.starts().length,
        (c) => c === 1,
      )
      yield* fake.emit(bot.id, (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: `Here: ${BAD}` }))
      let reply: Message | undefined
      for (let i = 0; i < 150 && (reply === undefined || reply.streaming); i++) {
        yield* Effect.promise(() => Bun.sleep(20))
        reply = (yield* messages.thread(owner.id, post.id, null, 20)).replies.find((r) => r.kind === "bot-reply")
      }
      expect(reply?.body ?? "").not.toContain(BAD)

      // A reply on screen already: what breaks the rules never joins it, and its end says why.
      const writing = yield* messages.send({
        conversationId: place,
        authorId: bot.id,
        body: "",
        clientId: null,
        threadRootId: post.id,
        alsoSentToRoom: false,
        kind: "bot-reply",
        streaming: true,
      })
      const now = Effect.map(messages.thread(owner.id, post.id, null, 20), (t) =>
        t.replies.find((r) => r.id === writing.id),
      )
      yield* messages.setBody(writing.id, "So far so good", true)
      yield* messages.setBody(writing.id, `So far so good, ${BAD}`, true)
      expect(yield* now).toMatchObject({ body: "So far so good", streaming: true })
      yield* messages.setBody(writing.id, `So far so good, ${BAD}`, false)
      expect(yield* now).toMatchObject({ body: "Stopped: this reply breaks the server's rules.", streaming: false })
    }),
  )
})

it.layer(
  makeTestApp(PhotoStore.layerMemory, {
    owner: { ...OPEN_SETTINGS, rules: OPEN_RULES, setupCode: "let-me-in-now" },
  }),
  { timeout: 120_000 },
)("the owner's words and links", (it) => {
  it.effect("an open server with a setup code gets an owner, and only they see and change the list", () =>
    Effect.gen(function* () {
      const filter = yield* WordFilter
      const workspace = yield* Workspace
      const admission = yield* Admission
      expect(yield* workspace.needsSetup).toBe(true)
      const sign = (name: string, setupCode?: string) =>
        Effect.map(
          admission.signUp({
            email: `${name}@test.dev`,
            password: "correct horse",
            displayName: name,
            ...(setupCode ? { setupCode } : {}),
          }),
          (s) => s.person,
        )
      // Without the code people come in as before, and own nothing.
      const ben = yield* sign("ben")
      const ann = yield* sign("ann", "let-me-in-now")
      expect(yield* workspace.mine(ann.id)).toMatchObject({ owner: true, canCreateGroups: true })

      const stranger = [ben.id, "p_nobody" as PersonId]
      for (const id of stranger) {
        expect((yield* Effect.flip(filter.list(id)))._tag).toBe("Forbidden")
        expect((yield* Effect.flip(filter.add(id, "word")))._tag).toBe("Forbidden")
        expect((yield* Effect.flip(filter.remove(id, "fw_1")))._tag).toBe("Forbidden")
      }

      const row = yield* makeChannel(ann)
      const place = row.channel.conversationId
      yield* send(ann.id, place, "قمار and https://bad.example/x")
      const word = yield* filter.add(ann.id, "  القِمـار ")
      expect(word).toMatchObject({ text: "القِمـار", link: false })
      const link = yield* filter.add(ann.id, "https://bad.example/")
      expect(link.link).toBe(true)
      // The same word written another way is the same one.
      expect((yield* filter.add(ann.id, "القمار")).id).toBe(word.id)
      expect((yield* filter.list(ann.id)).map((w) => w.id).sort()).toEqual([word.id, link.id].sort())
      expect(yield* Effect.flip(filter.add(ann.id, "!"))).toMatchObject({ code: "filter-too-short" })

      expect(yield* Effect.flip(send(ann.id, place, "حكم القمار"))).toMatchObject(RULES)
      expect(yield* Effect.flip(send(ann.id, place, "shop.bad.example"))).toMatchObject(RULES)
      yield* filter.remove(ann.id, word.id)
      expect((yield* send(ann.id, place, "حكم القمار")).id as MessageId).toBeDefined()
      expect(yield* Effect.flip(send(ann.id, place, "bad.example"))).toMatchObject(RULES)
    }),
  )
})
