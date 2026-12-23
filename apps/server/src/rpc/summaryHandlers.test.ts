import { it } from "@effect/vitest"
import type { SummaryEvent } from "@nawah/contracts"
import { Effect, Stream } from "effect"
import { expect } from "vitest"
import { connect } from "../../scripts/client.ts"
import { until, waitFor } from "../../test/bots.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { hear, item, summaryWorld, type SummaryWorld } from "../../test/summaries.ts"
import { flush, signedUp } from "../../test/support.ts"
import { T3_THREAD_HEADER } from "../mcp/routes.ts"

it.layer(Server, { timeout: 120_000 })("SummaryRpcs on the app's socket", (it) => {
  it.effect("the parts that aren't built refuse with a clear error, and the rest of the socket goes on", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const ann = yield* signedUp("ann")
        const client = yield* connect(url, ann.token)
        for (const call of [
          client["readsForMe.get"]({}),
          client["readsForMe.readers"]({ conversationId: "c_x" as never }),
          client["dailyStory.get"]({}),
          client["dailyStory.settings"]({}),
          client["bots.channelPlaces"]({ botId: "b_x" as never }),
          client["channelStories.list"]({}),
        ] as ReadonlyArray<Effect.Effect<unknown, { readonly _tag: string }>>)
          expect(yield* Effect.flip(call)).toMatchObject({
            _tag: "Invalid",
            message: "Not available on this server yet",
          })
        expect(yield* client["summaries.nowLines"]({})).toEqual([])
        expect((yield* client["me.get"]({})).person.id).toBe(ann.person.id)
      }),
    ),
  )

  it.effect("what passes my mute is kept, told to my other devices, and refused for a chat that isn't mine", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const w = yield* summaryWorld()
        const eve = yield* signedUp("eve")
        const { code } = yield* w.groups.createInvite(w.ann.id, w.group.id, 3_600_000, null)
        const client = yield* connect(url, eve.token)
        const chat = { _tag: "Group", id: w.group.id } as const
        expect((yield* Effect.flip(client["muteExceptions.get"]({ chat })))._tag).toBe("Invalid")
        yield* w.groups.join(eve.person.id, code)
        expect(yield* client["muteExceptions.get"]({ chat })).toEqual({
          chat,
          mentions: true,
          aboutMe: false,
          words: "",
        })
        const heard = yield* hear(eve.person.id)
        const mine = { chat, mentions: false, aboutMe: true, words: "budget" }
        expect(yield* client["muteExceptions.set"](mine)).toEqual(mine)
        expect(yield* client["muteExceptions.get"]({ chat })).toEqual(mine)
        expect(heard).toEqual([{ _tag: "Changed", what: "mute-exceptions" }])
      }),
    ),
  )

  it.effect("a private message goes to its person's socket and to nobody else's", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const w = yield* summaryWorld()
        const [eve, dan] = [yield* signedUp("eve"), yield* signedUp("dan")]
        for (const { person } of [eve, dan]) {
          const invite = yield* w.groups.createInvite(w.ann.id, w.group.id, 3_600_000, null)
          yield* w.groups.join(person.id, invite.code)
        }
        // The clock jumps in here, so it comes before the sockets and their pings.
        const said = yield* w.talk(10)
        yield* w.reading([item([said[0]!.id])], "Line")
        const [eves, dans] = [yield* connect(url, eve.token), yield* connect(url, dan.token)]
        const collect = (client: typeof eves) =>
          Effect.gen(function* () {
            const seen: Array<SummaryEvent> = []
            yield* client["summaries.subscribe"]().pipe(
              Stream.runForEach((e) => Effect.sync(() => void seen.push(e))),
              Effect.forkScoped,
            )
            // Saving nothing tells my own devices: once it arrives, the stream is open.
            yield* waitFor(
              Effect.andThen(
                client["summaries.setMine"]({ groupId: w.group.id, patch: {} }),
                Effect.sync(() => seen.length),
              ),
              (n) => n > 0,
            )
            return seen
          })
        const [evesSeen, dansSeen] = [yield* collect(eves), yield* collect(dans)]
        const [message] = yield* eves["privateMessages.list"]({ conversationId: w.cid })
        yield* until(
          () => evesSeen.filter((e) => e._tag === "PrivateMessageUpserted").length,
          (n) => n === 1,
        )
        expect(dansSeen.filter((e) => e._tag !== "Changed")).toEqual([])
        expect(yield* Effect.flip(dans["privateMessages.close"]({ id: message!.id }))).toMatchObject({
          _tag: "NotFound",
        })
      }),
    ),
  )

  it.effect("who joins a Group that a Bot reads hears of it at once; of one without, nothing", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const read = yield* summaryWorld()
        const unread = yield* summaryWorld({ enabled: false })
        const eve = yield* signedUp("eve")
        const heard = yield* hear(eve.person.id)
        const client = yield* connect(url, eve.token)
        const join = (w: SummaryWorld) =>
          Effect.gen(function* () {
            const { code } = yield* w.groups.createInvite(w.ann.id, w.group.id, 3_600_000, null)
            yield* client["groups.join"]({ code })
            yield* flush
          })
        yield* join(unread)
        expect(heard).toEqual([])
        yield* join(read)
        expect(heard).toEqual([{ _tag: "Changed", what: "group-settings" }])
      }),
    ),
  )

  it.effect("who leaves a Group hears at once that its summaries are gone", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = yield* baseUrl
        const w = yield* summaryWorld()
        const eve = yield* signedUp("eve")
        const { code } = yield* w.groups.createInvite(w.ann.id, w.group.id, 3_600_000, null)
        yield* w.groups.join(eve.person.id, code)
        const said = yield* w.talk(10)
        yield* w.reading([item([said[0]!.id])])
        const client = yield* connect(url, eve.token)
        const [message] = yield* client["privateMessages.list"]({ conversationId: w.cid })
        const heard = yield* hear(eve.person.id)
        yield* client["groups.leave"]({ groupId: w.group.id })
        yield* flush
        expect(heard).toContainEqual({ _tag: "PrivateMessageRemoved", id: message!.id, conversationId: w.cid })
        expect(heard).toContainEqual({ _tag: "NowLineChanged", conversationId: w.cid, line: null })
        expect((yield* Effect.flip(client["privateMessages.list"]({ conversationId: w.cid })))._tag).toBe("Forbidden")
      }),
    ),
  )

  it.effect("a reading can't upload a file", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const w = yield* summaryWorld()
      yield* w.talk(10)
      const r = yield* w.read
      const upload = (thread: string) =>
        Effect.promise(() =>
          fetch(`${url}/api/media`, {
            method: "POST",
            headers: { authorization: `Bearer ${w.token}`, [T3_THREAD_HEADER]: thread },
            body: "secret",
          }).then((res) => res.status),
        )
      expect(yield* upload(r.t3)).toBe(401)
      yield* w.publish()
      // A turn someone sees gets further: it is only missing the file's description.
      const reply = yield* w.nextStart(w.say(w.ann, `@${w.bot.handle} hi`))
      expect(yield* upload(reply.t3)).toBe(400)
    }),
  )
})
