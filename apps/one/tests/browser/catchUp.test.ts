import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"
import { focus, onServer } from "./talk.ts"

afterAll(stop)
const LONG = 150_000
const RULES = encodeURIComponent('{"createGroups":"everyone"}')
type App = Awaited<ReturnType<typeof open>>

const start = async (width = 390, height = 844, more = "", kept: Readonly<Record<string, string>> = {}) => {
  const app = await open(`/?workspace&rules=${RULES}${more}`, width, height, undefined, kept)
  // Every Group's Rooms are known.
  await until("the circles", async () => (await circles(app)).length >= 5)
  await sleep(500)
  return app
}
const circles = (app: App) =>
  app.read<ReadonlyArray<string>>(
    'return [...document.querySelectorAll("[data-catch-up] [role=listitem] button")].map((b) => b.firstChild.textContent)',
  )
const page = (app: App) =>
  app.read<string>('return document.querySelector("[data-catch-page]")?.dataset.catchPage ?? "closed"')
const pageSays = (app: App, words: string) =>
  app.read<boolean>(
    `return document.querySelector("[data-catch-page]")?.textContent.includes(${JSON.stringify(words)}) ?? false`,
  )
/** Up to where the server has each conversation read. */
const marks = (app: App) =>
  onServer<string>(app, "return JSON.stringify([...d.participants].map(([id, who]) => [id, who.get(d.meId) ?? 0]))")
const markOf = async (app: App, id: string) => new Map(JSON.parse(await marks(app)) as Array<[string, number]>).get(id)
const isOpen = async (app: App) => (await page(app)) !== "closed" && (await page(app)) !== ""
const opened = async (app: App, name = "Catch up on") => {
  await app.tap(name)
  await until("the messages", () =>
    app.read<boolean>('return document.querySelector("[data-catch-page] [data-message-id]") !== null'),
  )
  await sleep(400)
}

test(
  "opening, Keep unread, going back and closing leave everything as unread as it was",
  async () => {
    const app = await start()
    const [before, had] = [await marks(app), await circles(app)]
    await opened(app)
    await sleep(600)
    expect(await marks(app)).toBe(before)
    const first = await page(app)
    await app.tap("Keep unread")
    await comes(async () => (await page(app)) !== first, true)
    await app.tap("Previous")
    await comes(() => page(app), first)
    await app.key("Escape")
    await comes(() => page(app), "closed")
    expect(await marks(app)).toBe(before)
    expect(await circles(app)).toEqual(had)
  },
  LONG,
)

test(
  "Next marks as read, and the end says how many were kept",
  async () => {
    const app = await start()
    await opened(app, "Hussein Al-Hakim,")
    const chat = await page(app)
    const before = await markOf(app, chat)
    await app.tap("Next")
    await comes(async () => (await markOf(app, chat))! > before!, true)
    await comes(async () => (await circles(app)).some((c) => c.startsWith("Hussein")), false)
    await app.tap("Keep unread")
    for (let i = 0; i < 20 && (await isOpen(app)); i++) {
      await app.tap("Next")
      await sleep(150)
    }
    await comes(() => pageSays(app, "You're all caught up"), true)
    await comes(() => pageSays(app, "1 kept unread"), true)
    // The button is where it was, and so is the focus.
    await comes(() => focus(app), "Done")
    await app.tap("Done")
    await comes(() => page(app), "closed")
    await comes(async () => (await circles(app)).length, 2)
  },
  LONG,
)

test(
  "a reply goes to the chat, marks it as read and goes on; one that fails stays written",
  async () => {
    const app = await start()
    await opened(app, "Hussein Al-Hakim,")
    const chat = await page(app)
    await app.read(`document.querySelector("[data-surface] input[aria-label^='Reply to Hussein']").focus()`)
    await app.type("On my way")
    await onServer(app, 'd.trouble.fail.add("messages.send")')
    await app.key("Enter")
    await sleep(600)
    expect(await page(app)).toBe(chat)
    expect(await app.read<string>('return document.querySelector("[data-surface] input").value')).toBe("On my way")
    await onServer(app, "d.trouble.fail.clear()")
    await app.tap("Send")
    await comes(async () => (await page(app)) !== chat, true)
    const said = `return d.messages.get("${chat}").filter((m) => m.body === "On my way").length`
    expect(await onServer<number>(app, said)).toBe(1)
    await comes(async () => (await circles(app)).some((c) => c.startsWith("Hussein")), false)
  },
  LONG,
)

test(
  "a reply to a Bot I haven't allowed asks first: Not now keeps it, Allow sends it and goes on",
  async () => {
    const app = await start(390, 844, "&unasked")
    // Somebody writes in a Room with Hussein's Bot, and mentions me.
    const room = await onServer<string>(
      app,
      `const bot = [...d.bots.values()].find((b) => b.handle === "reviewer")
       const c = [...d.conversations.values()].find((x) => x.kind === "room" && x.groupId === "g_team" && d.participants.get(x.id).has(bot.id))
       const me = d.people.get(d.meId)
       say(c, "p_hussein", "@" + me.handle + " shall we ask the Bot?", { mentions: [{ memberId: d.meId, start: 0, end: me.handle.length + 1 }] })
       return c.id`,
    )
    await opened(app)
    for (let i = 0; i < 20 && (await page(app)) !== room; i++) {
      await app.tap("Keep unread")
      await sleep(150)
    }
    expect(await page(app)).toBe(room)
    const said = () =>
      onServer<number>(app, `return d.messages.get("${room}").filter((m) => m.body === "@reviewer please look").length`)
    const asked = () => app.read<boolean>('return document.querySelector("[data-consent=group]") !== null')
    const written = () => app.read<string>('return document.querySelector("[data-surface] form input").value')
    await app.read('document.querySelector("[data-surface] form input").focus()')
    await app.type("@reviewer please look")
    await app.tap("Send")
    await comes(asked, true)
    await app.tap("Not now")
    await comes(asked, false)
    expect([await said(), await written(), await page(app)]).toEqual([0, "@reviewer please look", room])
    await app.tap("Send")
    await comes(asked, true)
    await app.tap("Allow")
    await comes(said, 1)
    await comes(async () => (await page(app)) !== room, true)
  },
  LONG,
)

test(
  "what arrives meanwhile changes no order, and a conversation that goes says so",
  async () => {
    const app = await start()
    await opened(app)
    const first = await page(app)
    const count = await app.read<string>(
      'return document.querySelector("[data-surface] [aria-live=polite]").textContent',
    )
    // Somebody else writes, and would be the first circle.
    const had = (await circles(app)).length
    await onServer(
      app,
      `const quiet = d.homeRows().find((r) => r.type === "conversation" && r.conversation.kind === "chat" && !r.unread && !r.conversation.request && r.lastMessage)
       say(quiet.conversation, quiet.members.people[0].person.id, "One more thing")`,
    )
    await comes(async () => (await circles(app)).length, had + 1)
    expect(await page(app)).toBe(first)
    expect(
      await app.read<string>('return document.querySelector("[data-surface] [aria-live=polite]").textContent'),
    ).toBe(count)
    const group = await onServer<string>(app, `return d.conversations.get("${first}").groupId`)
    await onServer(app, `d.emit({ _tag: "HomeRowRemoved", groupId: "${group}", conversationId: null })`)
    await comes(() => pageSays(app, "You can't open this Room"), true)
    await comes(() => app.has("Keep unread"), false)
    await app.tap("Next")
    await comes(async () => (await page(app)) !== first, true)
  },
  LONG,
)

test(
  "messages that don't load say so and try again; skipped, they stay unread",
  async () => {
    const app = await start(390, 844, "&fail=conversations.get")
    const before = await marks(app)
    await app.tap("Catch up on")
    await comes(() => pageSays(app, "The messages didn't load"), true)
    await onServer(app, "d.trouble.fail.clear()")
    await app.tap("Try again")
    await until("the messages", () =>
      app.read<boolean>('return document.querySelector("[data-catch-page] [data-message-id]") !== null'),
    )
    expect(await marks(app)).toBe(before)
    await app.key("Escape")
    await comes(() => page(app), "closed")
    await onServer(app, 'd.trouble.fail.add("conversations.markRead")')
    // The server doesn't take the mark: it stays unread, and says so.
    await opened(app)
    const refused = await page(app)
    await app.tap("Next")
    await comes(() => app.read<boolean>('return document.body.textContent.includes("stays unread")'), true)
    expect(await marks(app)).toBe(before)
    expect(await page(app)).not.toBe(refused)
  },
  LONG,
)

test(
  "the arrows move, mirrored in Arabic; the focus stays inside and goes back to the circle",
  async () => {
    for (const [on, back, kept] of [
      ["ArrowRight", "ArrowLeft", {}],
      ["ArrowLeft", "ArrowRight", { "nawah.locale": "ar" }],
    ] as const) {
      const app = await start(1280, 800, "", kept)
      await app.read('document.querySelectorAll("[data-catch-up] button")[2].focus()')
      const from = await focus(app)
      await app.key("Enter")
      await until("it", () => isOpen(app))
      await sleep(500)
      const first = await page(app)
      await app.key(on)
      await comes(async () => (await page(app)) !== first, true)
      await app.key(back)
      await comes(() => page(app), first)
      for (let i = 0; i < 12; i++) {
        await app.key("Tab")
        expect(
          await app.read<boolean>('return document.querySelector("[data-surface]").contains(document.activeElement)'),
        ).toBe(true)
      }
      await app.key("Escape")
      await comes(() => page(app), "closed")
      // The first was read by the arrow: what stands nearest to its circle has the focus.
      await comes(
        () => app.read<boolean>('return document.querySelector("[data-pane=list]").contains(document.activeElement)'),
        true,
      )
      expect(from).not.toBe("")
    }
  },
  LONG,
)

test(
  "its name opens the whole conversation",
  async () => {
    const app = await start()
    await opened(app, "Hussein Al-Hakim,")
    const chat = await page(app)
    await app.tap("Open Hussein")
    await comes(() => page(app), "closed")
    await comes(async () => (await app.path()).startsWith(`/c/${chat}`), true)
  },
  LONG,
)

test(
  "nothing new: no row",
  async () => {
    const app = await open("/?workspace", 390, 844)
    await onServer(
      app,
      "for (const [id] of d.participants) if ((d.messages.get(id) ?? []).length) d.markRead(id, 2147483647)",
    )
    await comes(() => app.read<boolean>('return document.querySelector("[data-catch-up]") === null'), true)
  },
  LONG,
)

test(
  "what I'm writing stays in the field while the Bot goes on, and nothing is written to a reply on its way",
  async () => {
    const app = await start()
    await onServer(
      app,
      `const c = d.homeRows().find((r) => r.type === "conversation" && r.members.bots.some((b) => b.bot.displayName === "Atlas"))
       say(c.conversation, c.members.bots[0].bot.id, "The first report")`,
    )
    await comes(async () => (await circles(app)).some((c) => c.startsWith("Atlas")), true)
    await opened(app, "Atlas,")
    const field = (what: string) =>
      app.read<string | boolean>(`return document.querySelector("[data-surface] input")${what}`)
    await app.read('document.querySelector("[data-surface] input").focus()')
    await app.type("do the first one")
    await onServer(
      app,
      `const c = d.homeRows().find((r) => r.type === "conversation" && r.members.bots.some((b) => b.bot.displayName === "Atlas"))
       say(c.conversation, c.members.bots[0].bot.id, "The second report")`,
    )
    await comes(() => pageSays(app, "The second report"), true)
    expect(await field(".value")).toBe("do the first one")
    await onServer(app, 'd.trouble.hold.add("messages.send")')
    await app.key("Enter")
    await comes(() => field(".readOnly"), true)
  },
  LONG,
)

test(
  "a Group that doesn't load stops nothing else, and counts as kept unread",
  async () => {
    const app = await start()
    await onServer(
      app,
      `d.trouble.fail.add("groups.get")
       const row = d.homeRows().find((r) => r.type === "group" && r.group.name === "Book Club")
       d.emit({ _tag: "HomeRowUpserted", row: { ...row, group: { ...row.group, id: "g_new", name: "Brand new" } } })`,
    )
    await comes(async () => (await circles(app)).some((c) => c.startsWith("Brand new")), true)
    await opened(app, "Hussein Al-Hakim,")
    for (let i = 0; i < 20 && (await isOpen(app)); i++) {
      await app.tap("Next")
      await sleep(150)
    }
    await comes(() => pageSays(app, "You're all caught up"), true)
    expect(await pageSays(app, "kept unread")).toBe(true)
  },
  LONG,
)

test(
  "a key held down goes on once, not through all of them",
  async () => {
    const app = await start(1280, 800)
    await opened(app)
    const [first, before] = [await page(app), await marks(app)]
    const held = (key: string, on: string) =>
      app.read(
        `for (let i = 0; i < 20; i++) ${on}.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", repeat: true, bubbles: true, cancelable: true }))`,
      )
    await held("ArrowRight", 'document.querySelector("[data-catch-page]")')
    // The browser presses a button again for each repeat that nobody stops.
    expect(
      await app.read<boolean>(
        'return named("Next").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true }))',
      ),
    ).toBe(false)
    await sleep(400)
    expect(await page(app)).toBe(first)
    expect(await marks(app)).toBe(before)
  },
  LONG,
)

test(
  "a chat comes back as its mute runs out",
  async () => {
    const app = await start()
    const has = async () => (await circles(app)).some((c) => c.startsWith("Hussein"))
    await onServer(
      app,
      `const c = d.homeRows().find((r) => r.type === "conversation" && r.members.people.some((p) => p.person.displayName === "Hussein Al-Hakim") && r.conversation.kind === "chat")
       d.folders.mute({ _tag: "Conversation", id: c.conversation.id }, Date.now() + 4000)`,
    )
    await comes(has, false)
    await comes(has, true)
  },
  LONG,
)
