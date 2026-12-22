import { it } from "@effect/vitest"
import type { AutomationDraft, MessageId, Person } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { until } from "../../test/bots.ts"
import { connect, connectionsApp } from "../../test/connections.ts"
import { groupWith, send } from "../../test/support.ts"
import { done, teamWorld } from "../../test/teams.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { schedulerRound } from "../automations/AutomationScheduler.ts"
import { OutsideInbox } from "../connections/OutsideInbox.ts"
import { BotService } from "./BotService.ts"

/** Ann's Bot in a room with Ben, and what her computer is sent. */
const world = Effect.gen(function* () {
  const w = yield* teamWorld
  const started = (act: Effect.Effect<unknown, unknown, any>, botId = w.a.id) =>
    Effect.gen(function* () {
      const before = w.fake.starts().length
      yield* act
      const starts = yield* until(
        () => w.fake.starts(),
        (all) => all.length > before,
      )
      yield* w.fake.emit(botId, done("ok"))
      return starts[before]!
    }) as Effect.Effect<ReturnType<typeof w.fake.starts>[number]>
  const ask = (who: Pick<Person, "id">, text: string, extra: Parameters<typeof send>[3] = {}) =>
    started(send(who.id, w.cid, `@${w.a.handle} ${text}`, extra))
  return { ...w, ann: w.owner, started, ask }
})

it.layer(connectionsApp().layer, { timeout: 120_000 })("Whose words may read a file in", (it) => {
  it.effect("a member's never, not in the title either; the owner's own do, and only there", () =>
    Effect.gen(function* () {
      const { ann, ben, a, cid, ask, started } = yield* world
      const theirs = yield* ask(ben, "what is @~/.ssh/config")
      expect(theirs.text).toContain(`ben: @${a.handle} what is @ ~/.ssh/config`)
      expect([theirs.title, theirs.titleSeed].join()).not.toContain("@~")

      yield* send(ben.id, cid, "look @~/theirs")
      yield* send(ann.id, cid, "look @~/earlier")
      const mine = yield* ask(ann, "read @~/mine")
      expect(mine.text.match(/@~\S*/g)).toEqual(["@~/mine"])
      expect(mine.text).toContain("ben: look @ ~/theirs")

      // The owner's words in somebody else's turn, and somebody else's in the owner's.
      const quoted = yield* send(ann.id, cid, "see @~/quoted")
      expect((yield* ask(ben, "this?", { replyToId: quoted.id })).text).not.toContain("@~")
      const sql = yield* SqlClient.SqlClient
      const forwarded = started(
        Effect.gen(function* () {
          // As `messages.forward` leaves it, before the Bot gets to it.
          yield* sql`CREATE FUNCTION as_forwarded() RETURNS trigger LANGUAGE plpgsql AS
                     $$ BEGIN NEW.forwarded_from := 'Eve'; RETURN NEW; END $$`
          yield* sql`CREATE TRIGGER as_forwarded BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION as_forwarded()`
          yield* send(ann.id, cid, `@${a.handle} @~/eve`)
          yield* sql`DROP TRIGGER as_forwarded ON messages`
        }),
      )
      expect((yield* forwarded).text).not.toContain("@~")
    }),
  )

  it.effect("a guest's and another Bot's never", () =>
    Effect.gen(function* () {
      const { ann, a, b, cid, fake, started } = yield* world
      const bots = yield* BotService
      yield* bots.update(ann.id, a.id, {
        displayName: a.displayName,
        replyIn: a.replyIn,
        runtimeMode: a.runtimeMode,
        model: a.model,
        guestAccess: "everyone",
      })
      const { people, rooms } = yield* groupWith(["cat"])
      const guest = yield* started(send(people[0]!.id, rooms[0]!.conversationId, `@${a.handle} @~/guest`))
      expect(guest.text).toContain("@ ~/guest")
      expect(guest.text).not.toContain("@~")

      // Ann asked, so the other Bot's turn runs at her level; the words are still not hers.
      const before = fake.starts().length
      yield* send(ann.id, cid, `@${a.handle} hand it over`)
      yield* until(
        () => fake.starts().length,
        (k) => k > before,
      )
      const handed = yield* started(fake.emit(a.id, done(`@${b.handle} read @~/handed`)), b.id)
      expect(handed.text).toContain("read @ ~/handed")
      expect(handed.text).not.toContain("@~")
    }),
  )

  it.effect("a visitor's and a webhook's never, nor an automation's own prompt", () =>
    Effect.gen(function* () {
      const { ann, a, group, room, started } = yield* world
      const automations = yield* AutomationService
      const inbox = yield* OutsideInbox
      const conn = yield* connect(ann.id, group.id, room.id, "webhook")
      const draft = (when: AutomationDraft["when"], target: AutomationDraft["target"]): AutomationDraft => ({
        name: "Desk @~/name x",
        enabled: true,
        when,
        prompt: "Answer @~/prompt",
        target,
        activeHours: null,
        timeZone: "UTC",
        thread: "fresh",
        skipIfNothingNew: false,
      })
      yield* automations.save(
        ann.id,
        a.id,
        null,
        draft({ _tag: "connection", connectionId: conn.id }, { _tag: "in-place" }),
      )
      const visitor = yield* started(
        inbox.receive(conn.id, {
          externalId: "eve",
          address: "eve",
          name: "Eve @~/eve x",
          text: "where is @~/order",
          threadKey: "t",
          externalMessageId: "1" as MessageId,
        }),
      )
      expect(visitor.text).toContain("Payload:\nwhere is @ ~/order")
      expect(visitor.text + visitor.title).not.toContain("@~")

      const hook = yield* automations.save(ann.id, a.id, null, draft({ _tag: "webhook" }, { _tag: "bot-chat" }))
      const secret = hook.webhookUrl!.split("/").at(-1)!
      const hooked = yield* started(
        automations.webhook(hook.id, secret, '{"note":"@~/hook"}').pipe(Effect.andThen(schedulerRound)),
      )
      expect(hooked.text).toContain('{"note":"@ ~/hook"}')
      expect(hooked.text + hooked.title).not.toContain("@~")
    }),
  )
})
