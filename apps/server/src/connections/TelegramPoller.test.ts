import { it } from "@effect/vitest"
import { Effect } from "effect"
import { expect } from "vitest"
import { connect, connectionsApp } from "../../test/connections.ts"
import { until } from "../../test/bots.ts"
import { groupWith } from "../../test/support.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { pollOnce } from "./TelegramPoller.ts"

const app = connectionsApp()

const update = (id: number, chatId: number, text: string, from: Record<string, unknown> = {}) => ({
  update_id: id,
  message: { message_id: id, chat: { id: chatId }, from: { id: chatId, first_name: "Omar", ...from }, text },
})

it.layer(app.layer, { timeout: 120_000 })("TelegramPoller", (it) => {
  it.effect("pollOnce stores each chat's messages in its Thread and moves the offset past them", () =>
    Effect.gen(function* () {
      const connections = yield* ConnectionService
      const messages = yield* MessageService
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(owner.id, group.id, room!.id, "telegram", { secret: "55:tg" })
      // A new Connection wakes the poller, which polls once (its next poll waits on the frozen test clock).
      const background = () => app.outside.calls.filter((r) => (r.json as { timeout?: number }).timeout === 25)
      yield* until(
        () => background().length,
        (n) => n === 1,
      )
      app.outside.updates.push(
        update(10, 500, "hi", { username: "omar" }),
        update(11, 500, "are you there?"),
        // Other bots and empty messages are skipped, but still read past.
        update(12, 600, "beep", { is_bot: true }),
        { update_id: 13 },
      )
      expect(yield* pollOnce(c.id, 0)).toBe(4)
      const mine = () => app.outside.calls.filter((r) => (r.json as { timeout?: number }).timeout === 0)
      const poll = mine().at(-1)!
      expect(poll.url).toMatch(/\/bot55:tg\/getUpdates$/)
      expect(poll.json).toMatchObject({ offset: 0, timeout: 0 })

      const main = yield* messages.list(owner.id, room!.conversationId, null, 50)
      expect(main.map((m) => [m.body, m.via])).toEqual([["hi", "telegram"]])
      const { replies } = yield* messages.thread(owner.id, main[0]!.id, null, 50)
      expect(replies.map((r) => r.body)).toEqual(["are you there?"])
      const contacts = yield* connections.contacts(owner.id, room!.id)
      expect(contacts.map((x) => [x.name, x.address])).toEqual([["Omar", "@omar"]])

      // The next poll asks from after the last update.
      expect(yield* pollOnce(c.id, 0)).toBe(0)
      expect(mine().at(-1)!.json).toMatchObject({ offset: 14 })

      // A failing poll shows on the Connection.
      app.outside.fail = "the service answered 502"
      expect(yield* pollOnce(c.id, 0)).toBe(-1)
      app.outside.fail = null
      expect((yield* connections.list(owner.id, group.id))[0]!.lastError).toContain("502")
      yield* pollOnce(c.id, 0)
      expect((yield* connections.list(owner.id, group.id))[0]!.lastError).toBeNull()
    }),
  )
})
