import { it } from "@effect/vitest"
import type { PrivateMessage } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { hear, item, summaryWorld, type SummaryWorld } from "../../test/summaries.ts"
import { flush, TestApp } from "../../test/support.ts"
import { SummaryChanges } from "./SummaryChanges.ts"

const listFor = (w: SummaryWorld) => w.catRpc["privateMessages.list"]({ conversationId: w.cid })
const titles = (m: PrivateMessage | undefined) =>
  m?.content._tag === "topics" ? m.content.items.map((i) => i.title) : null
const left = (w: SummaryWorld) =>
  w.sql<{ n: number }>`
    SELECT (SELECT count(*) FROM readings WHERE conversation_id = ${w.cid})::int
         + (SELECT count(*) FROM reading_items WHERE conversation_id = ${w.cid})::int
         + (SELECT count(*) FROM private_messages WHERE conversation_id = ${w.cid})::int AS n`.pipe(
    Effect.map((r) => r[0]!.n),
  )
/** Two items and Cat's topics about them. */
const topicsWorld = Effect.gen(function* () {
  const w = yield* summaryWorld()
  const said = yield* w.talk(10)
  yield* w.reading([item([said[0]!.id], { title: "One" }), item([said[1]!.id], { title: "Two" })], "Two things")
  const [message] = yield* listFor(w)
  expect(titles(message)).toEqual(["One", "Two"])
  const heard = yield* hear(w.cat.id)
  return { ...w, said, message: message!, heard }
})

it.layer(TestApp, { timeout: 240_000 })("What summaries said goes with its source", (it) => {
  it.effect("deleting or editing a message takes its items and the Now line, and tells people at once", () =>
    Effect.gen(function* () {
      const w = yield* topicsWorld
      yield* w.remove(w.ann, w.said[0]!.id)
      yield* flush
      const update = w.heard.find((e) => e._tag === "PrivateMessageUpserted")
      expect(update?._tag === "PrivateMessageUpserted" && titles(update.message)).toEqual(["Two"])
      expect(w.heard).toContainEqual({ _tag: "NowLineChanged", conversationId: w.cid, line: null })
      expect(yield* w.catRpc["summaries.nowLines"]()).toEqual([])
      yield* w.edit(w.ben, w.said[1]!.id, "something else")
      yield* flush
      expect(w.heard).toContainEqual({ _tag: "PrivateMessageRemoved", id: w.message.id, conversationId: w.cid })
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("a reaction, a reply or an edit of another room's message changes nothing", () =>
    Effect.gen(function* () {
      const w = yield* topicsWorld
      yield* w.say(w.ben, "a reply", w.said[0]!.id)
      yield* w.sql`UPDATE messages SET reply_count = reply_count + 1 WHERE id = ${w.said[0]!.id}`
      yield* (yield* SummaryChanges).drain
      expect(titles((yield* listFor(w))[0])).toEqual(["One", "Two"])
    }),
  )

  it.effect("messages deleted by age, for good, take their items with them", () =>
    Effect.gen(function* () {
      const w = yield* topicsWorld
      yield* w.sql`DELETE FROM messages WHERE conversation_id = ${w.cid}`
      yield* (yield* SummaryChanges).drain
      yield* flush
      expect(yield* w.sql`SELECT 1 FROM reading_items WHERE conversation_id = ${w.cid}`).toEqual([])
      expect(yield* w.sql`SELECT 1 FROM readings WHERE conversation_id = ${w.cid} AND now_line IS NOT NULL`).toEqual([])
      expect(w.heard).toContainEqual({ _tag: "PrivateMessageRemoved", id: w.message.id, conversationId: w.cid })
    }),
  )

  it.effect("turning summaries off takes everything in the Group", () =>
    Effect.gen(function* () {
      const w = yield* topicsWorld
      const patch = { enabled: false }
      yield* w.annRpc["summaries.setGroupSettings"]({ botId: w.bot.id, groupId: w.group.id, patch })
      yield* flush
      expect(yield* left(w)).toBe(0)
      expect(w.heard).toContainEqual({ _tag: "PrivateMessageRemoved", id: w.message.id, conversationId: w.cid })
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("removing the Bot does too, and it starts off when it returns", () =>
    Effect.gen(function* () {
      const w = yield* topicsWorld
      yield* w.groups.removeMember(w.ann.id, w.group.id, w.bot.id as never)
      expect(yield* left(w)).toBe(0)
      expect(yield* w.catRpc["summaries.mine"]({ groupId: w.group.id })).toBeNull()
      yield* w.groups.addBot(w.ann.id, w.group.id, w.bot.id)
      expect(yield* w.annRpc["summaries.groupSettings"]({ botId: w.bot.id })).toMatchObject([
        { enabled: false, minMessages: 30 },
      ])
      expect(yield* listFor(w)).toEqual([])
    }),
  )

  it.effect("deleting the Group or the Bot leaves no rows behind", () =>
    Effect.gen(function* () {
      const one = yield* topicsWorld
      yield* one.sql`DELETE FROM accounts WHERE id = ${one.bot.id}`
      expect(yield* left(one)).toBe(0)
      const two = yield* topicsWorld
      yield* two.sql`DELETE FROM rooms WHERE group_id = ${two.group.id}`
      yield* two.sql`DELETE FROM groups WHERE id = ${two.group.id}`
      expect(yield* left(two)).toBe(0)
    }),
  )
})
