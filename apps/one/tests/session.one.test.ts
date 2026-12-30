import { FakeDb, layerFake } from "@nawah/client/fake"
import { askDraft, openAskBox, withAskDraft } from "@nawah/client"
import { OPEN_RULES } from "@nawah/contracts"
import { ManagedRuntime } from "effect"
import { expect, test } from "one/test"
import { makeSession } from "../src/session/session.ts"

const wait = (ms: number) => new Promise<void>((r) => setTimeout(() => r(), ms))

test("a session that ended leaves no private question to the next one, and sends nothing more", async () => {
  const db = new FakeDb()
  db.delay = 0.05
  const live = ManagedRuntime.make(layerFake(db))
  const runtime = live as never
  // The client outlives a session, as in the provider: the next account signs in on the same one.
  const start = () =>
    makeSession({
      accountId: "me",
      runtime,
      onEnded: () => {},
      visible: () => true,
      info: { app: "nawah", name: null, rules: OPEN_RULES, needsSetup: false, accountDeletion: false },
      onInfo: () => {},
      prefs: { read: () => null, write: () => {} },
    })
  const room = [...db.rooms.values()].find((r) => r.groupId === "g_product")!.conversationId
  const bot = { conversationId: room, botId: "b_team", botName: "Team Bot", ownerId: "p_omar", ownerName: "Omar" }

  const old = start()
  await old.summariesKnown
  await wait(300)
  old.update((s) => withAskDraft(openAskBox(s, bot), room, "my secret"))
  expect(old.getState().store.followUps.box?.botId).toBe("b_team")
  old.followUps.ask(bot, "another secret")
  await old.dispose()

  const next = start()
  await next.summariesKnown
  await wait(300)
  expect(next.getState().store.followUps).toEqual({ box: null, closed: null, drafts: {}, pending: [] })
  expect(askDraft(next.getState().store, room)).toBe("")
  // The old one's words and calls end with it.
  const asked = db.summaries.list(room).length
  old.followUps.ask(bot, "too late")
  const refused = await old.call("me.get", {}).then(
    () => false,
    () => true,
  )
  await wait(50)
  expect(refused).toBe(true)
  expect(db.summaries.list(room).length).toBe(asked)
  await next.dispose()
  await live.dispose()
})
