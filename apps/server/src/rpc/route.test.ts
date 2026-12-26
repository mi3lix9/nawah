import { it } from "@effect/vitest"
import { MUTE_FOREVER } from "@nawah/contracts"
import { Effect, Exit, Fiber, Stream } from "effect"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { connect } from "../../scripts/client.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { eventually, flush, send, signedUp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"

it.layer(Server, { timeout: 60_000 })("the /rpc socket follows its session", (it) => {
  it.effect("signing out closes the person's open socket: its stream ends and its next call fails", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const auth = yield* AuthService
        const ann = yield* signedUp("ann")
        const client = yield* connect(url, ann.token)
        expect((yield* client["me.get"]({})).person.id).toBe(ann.person.id)
        // A live stream only ends when the server closes the socket (the vitest timeout catches a socket that stays open).
        const live = yield* client["events.subscribe"]().pipe(Stream.runDrain, Effect.forkScoped)

        yield* auth.signOut(ann.token)
        yield* Fiber.await(live)
        expect(Exit.isFailure(yield* Effect.exit(client["me.get"]({})))).toBe(true)
      }),
    ),
  )

  it.effect("search in every chat, levels, thread mutes and invite links answer on the socket", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const [ann, ben] = [yield* signedUp("ann"), yield* signedUp("ben")]
        const client = yield* connect(url, ann.token)
        const theirs = yield* connect(url, ben.token)
        const code = yield* client["people.inviteCode"]({})
        expect((yield* theirs["people.previewInvite"]({ code })).displayName).toBe("ann")
        const chat = yield* theirs["people.openInvite"]({ code })
        const root = yield* send(ben.person.id, chat.id, "a needle in the haystack")
        yield* send(ann.person.id, chat.id, "found", { threadRootId: root.id })
        const page = yield* client["messages.searchAll"]({ query: "needle", limit: 10 })
        expect(page.hits).toMatchObject([{ message: { id: root.id }, withId: ben.person.id }])
        yield* client["chats.setLevel"]({ chat: { _tag: "Conversation", id: chat.id }, level: "mentions" })
        yield* client["chats.mute"]({ chat: { _tag: "Thread", id: root.id }, until: MUTE_FOREVER })
        expect((yield* client["home.list"]({}))[0]).toMatchObject({ level: "mentions", unread: true })
        expect((yield* client["threads.list"]({ rootMessageId: root.id, beforeSeq: null, limit: 10 })).mutedUntil).toBe(
          MUTE_FOREVER,
        )
      }),
    ),
  )

  it.effect(
    "a person's message over 8000 characters is refused at decode; the bot-html limit does not reach them",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const url = yield* baseUrl
          const ann = yield* signedUp("long")
          const { room } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [])
          const client = yield* connect(url, ann.token)
          const refused = yield* Effect.exit(
            client["messages.send"]({
              conversationId: room.conversationId,
              body: "x".repeat(8001),
              clientId: "client-long-1",
              threadRootId: null,
              alsoSentToRoom: false,
              replyToId: null,
            }),
          )
          expect(Exit.isFailure(refused)).toBe(true)
        }),
      ),
  )

  it.effect("a socket may heartbeat as 8 clients, not 9", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("hb")
        const client = yield* connect(url, ann.token)
        for (let i = 0; i < 8; i++) yield* client["me.heartbeat"]({ clientId: `tab-${i}`, idle: false })
        // A known client keeps beating.
        yield* client["me.heartbeat"]({ clientId: "tab-0", idle: true })
        const error = yield* Effect.flip(client["me.heartbeat"]({ clientId: "tab-8", idle: false }))
        expect(error).toMatchObject({ _tag: "Invalid" })
      }),
    ),
  )

  it.effect("conversations.markAllDelivered over the socket delivers my rooms and nobody else's", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("ann")
        const ben = yield* signedUp("ben")
        const { room } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [ben.person.id])
        yield* send(ann.person.id, room.conversationId, "hi")
        const client = yield* connect(url, ben.token)
        yield* client["conversations.markAllDelivered"]({})
        const seen = yield* (yield* ConversationService).get(ann.person.id, room.conversationId)
        expect(seen.receipts.find((r) => (r.memberId as string) === ben.person.id)).toMatchObject({
          deliveredSeq: 1,
          readSeq: 0,
        })
      }),
    ),
  )

  it.effect("an out-of-range beforeSeq is refused at decode and never reaches SQL; the socket stays usable", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("big")
        const client = yield* connect(url, ann.token)
        // Decoding comes before any handler, so the conversation need not exist.
        const conversationId = "c_none" as never
        const exit = yield* Effect.exit(client["messages.list"]({ conversationId, beforeSeq: 1e10, limit: 10 }))
        expect(Exit.isFailure(exit) && String(exit.cause)).toContain("beforeSeq")
        expect((yield* client["me.get"]({})).person.id).toBe(ann.person.id)
      }),
    ),
  )

  it.effect("only a socket that asks for stickers.changes hears of stickers; Group calls tell members' apps", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const [ann, ben, cy] = [yield* signedUp("ann"), yield* signedUp("ben"), yield* signedUp("cy")]
        const { group } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [ben.person.id])
        const asAnn = yield* connect(url, ann.token)
        const asBen = yield* connect(url, ben.token)
        const asCy = yield* connect(url, cy.token)
        const heard: Array<string> = []
        const events: Array<string> = []
        const on = (name: string, client: typeof asAnn) =>
          client["stickers.changes"]().pipe(
            Stream.runForEach((x) => Effect.sync(() => void heard.push(`${name} ${x}`))),
            Effect.forkScoped,
          )
        yield* on("ann", asAnn)
        yield* on("cy", asCy)
        // Ben's app is from before stickers: it only asks for events.
        yield* asBen["events.subscribe"]().pipe(
          Stream.runForEach((e) => Effect.sync(() => void events.push(e._tag))),
          Effect.forkScoped,
        )
        yield* Effect.all([asAnn["me.get"]({}), asBen["me.get"]({}), asCy["me.get"]({})])
        yield* Effect.promise(() => Bun.sleep(100))

        yield* asAnn["stickers.createPack"]({ name: "G", share: "private", groupId: group.id })
        yield* eventually(
          Effect.sync(() => heard.length),
          (n) => n >= 1,
        )
        expect(heard).toEqual(["ann changed"])
        const invite = yield* asAnn["groups.createInvite"]({ groupId: group.id, expiresInMs: 3_600_000, maxUses: null })
        yield* asCy["groups.join"]({ code: invite.code })
        yield* eventually(
          Effect.sync(() => heard.length),
          (n) => n >= 2,
        )
        expect(heard).toEqual(["ann changed", "cy changed"])
        expect((yield* asCy["stickers.library"]({})).groupPacks).toHaveLength(1)

        const role = yield* asAnn["roles.create"]({
          groupId: group.id,
          name: "Art",
          color: null,
          permissions: ["ManageStickers"],
          mentionable: false,
          hoist: false,
        })
        const next = (change: Effect.Effect<unknown, unknown>, who: string) =>
          Effect.gen(function* () {
            heard.length = 0
            yield* change
            yield* flush
            yield* TestClock.adjust("2 seconds")
            yield* flush
            yield* TestClock.adjust("2 seconds")
            yield* eventually(
              Effect.sync(() => heard),
              (h) => h.includes(`${who} changed`),
            )
            expect(heard).toContain(`${who} changed`)
          })
        const target = { groupId: group.id, memberId: cy.person.id as never, roleId: role.id }
        yield* next(asAnn["roles.assign"](target), "cy")
        yield* next(asAnn["roles.update"]({ roleId: role.id, permissions: [] }), "cy")
        yield* next(asAnn["roles.update"]({ roleId: role.id, permissions: ["ManageStickers"] }), "cy")
        yield* next(asAnn["roles.unassign"](target), "cy")
        yield* asAnn["roles.assign"](target)
        yield* next(asAnn["roles.delete"]({ roleId: role.id }), "cy")
        yield* next(asAnn["groups.update"]({ groupId: group.id, name: "New" }), "cy")
        yield* next(asAnn["groups.transferOwnership"]({ groupId: group.id, personId: cy.person.id }), "cy")
        yield* next(asAnn["groups.leave"]({ groupId: group.id }), "ann")

        expect(events).toContain("GroupChanged")
        expect(events.filter((e) => /sticker/i.test(e))).toEqual([])
      }),
    ),
  )
})
