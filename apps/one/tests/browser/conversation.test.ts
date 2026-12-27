// What a conversation promises (specs/ui): it opens where I left off and never jumps, draws only what is near the screen,
// and every action on a message works with keys, and can be taken back where it says so.
import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, SLIDE, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 45_000
type App = Awaited<ReturnType<typeof open>>

const MAIN = `const main = pane("main"); const log = main.querySelector("[role=log]"); const all = [...main.querySelectorAll("[data-message-id]")]; const msgWith = (t) => all.find((e) => e.textContent.includes(t));`
const inChat = <A>(app: App, body: string) => app.read<A>(`${MAIN} ${body}`)
const focus = (app: App) =>
  app.read<string>(
    'const e = document.activeElement; return e.isContentEditable ? "composer:" + e.textContent : (e.getAttribute("aria-label") ?? e.textContent)',
  )
const openChat = async (app: App, name: string) => {
  await app.tap(name)
  await sleep(SLIDE)
  await until("the messages", () =>
    inChat<boolean>(app, 'return all.length > 0 && getComputedStyle(log).opacity !== "0"'),
  )
}
const type = (app: App, text: string) => app.view.cdp("Input.insertText", { text })
const shiftTab = (app: App) => app.view.press("Tab", { modifiers: ["Shift"] })
/** Puts the focus on a message with the keyboard: from the composer back into the list, to its end, then up to it. */
const goTo = async (app: App, words: string) => {
  await app.read('pane("main").querySelector("[contenteditable]").focus()')
  for (let i = 0; i < 12 && !(await app.read<boolean>("return document.activeElement.dataset.stop !== undefined")); i++)
    await shiftTab(app)
  for (let was = ""; was !== (await focus(app));) {
    was = await focus(app)
    await app.key("ArrowDown")
  }
  for (let i = 0; i < 20 && !(await focus(app)).includes(words); i++) await app.key("ArrowUp")
  expect(await focus(app)).toContain(words)
}

/** The menu has the focus, so its letters work. */
const menuReady = (app: App) =>
  until("the menu", () => app.read<boolean>('return document.activeElement.closest("[data-surface]") !== null'))

test(
  "a long chat opens at the first unread message, stays there, and draws only what is near",
  async () => {
    const app = await open("/?long=3000", 390, 844)
    await openChat(app, "Zahraa Ali")
    const line = () =>
      inChat<number>(
        app,
        'return Math.round(main.querySelector("[data-unread]").getBoundingClientRect().top - main.querySelector("[data-topbar]").getBoundingClientRect().bottom)',
      )
    const at = await line()
    expect(at).toBeGreaterThanOrEqual(0)
    expect(at).toBeLessThan(60)
    await app.read(
      '(() => { const d = nawahFake; const c = [...d.conversations.values()].find((x) => x.kind === "chat" && d.participants.get(x.id).has("p_zahraa")).id; d.emit({ _tag: "MessageUpserted", message: d.insertMessage({ conversationId: c, authorId: "p_zahraa", body: "One more" }) }) })()',
    )
    await sleep(1200)
    expect(Math.abs((await line()) - at)).toBeLessThanOrEqual(1)
    expect(await inChat<number>(app, "return all.length")).toBeLessThan(200)
    // The way back says how many are below, and leads there.
    await until("the way back", () => app.read<boolean>('return document.querySelector("[data-jump]") !== null'))
    await app.read('document.querySelector("[data-jump]").click()')
    await comes(
      () => inChat<boolean>(app, 'return msgWith("One more")?.getBoundingClientRect().bottom < innerHeight'),
      true,
    )
  },
  LONG,
)

test(
  "on a phone four times slower it still opens at the first unread message",
  async () => {
    const app = await open("/?long=3000", 390, 844)
    await app.view.cdp("Emulation.setCPUThrottlingRate", { rate: 4 })
    await openChat(app, "Zahraa Ali")
    const under = await inChat<number>(
      app,
      'return Math.round((main.querySelector("[data-unread]")?.getBoundingClientRect().top ?? -999) - main.querySelector("[data-topbar]").getBoundingClientRect().bottom)',
    )
    expect(under).toBeGreaterThanOrEqual(0)
    expect(under).toBeLessThan(60)
  },
  LONG,
)

test(
  "the message I read stays on top when the window changes",
  async () => {
    const app = await open("/?long=600", 390, 844)
    await openChat(app, "Zahraa Ali")
    const top = (id?: string) =>
      inChat<{ id: string; y: number } | null>(
        app,
        `const bar = main.querySelector("[data-topbar]").getBoundingClientRect().bottom; const e = ${id ? `all.find((x) => x.dataset.messageId === "${id}")` : "all.find((x) => x.getBoundingClientRect().top > bar)"}; return e ? { id: e.dataset.messageId, y: e.getBoundingClientRect().top - bar } : null`,
      )
    const was = (await top())!
    for (const [w, h] of [
      [1024, 768],
      [390, 844],
    ] as const) {
      await app.resize(w, h)
      await sleep(SLIDE)
      const now = await top(was.id)
      expect(now).not.toBeNull()
      expect(Math.abs(now!.y - was.y)).toBeLessThan(30)
    }
  },
  LONG,
)

test(
  "with keys alone: reply, react, change and delete a message, and take the delete back",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await goTo(app, "Wadi Hanifa")
    await app.key("Enter")
    await menuReady(app)
    await app.key("r")
    await comes(() => focus(app), "composer:")
    await comes(() => app.has("Reply"), true)
    await type(app, "From the keyboard")
    await app.key("Enter")
    await until("my message", () => inChat<boolean>(app, 'return msgWith("From the keyboard") !== undefined'))
    // The last of mine, changed in the composer; Escape would leave it.
    await app.key("ArrowUp")
    await comes(() => focus(app), "composer:From the keyboard")
    await type(app, ", again")
    await app.key("Enter")
    await comes(
      () => inChat<boolean>(app, 'return /again.*edited/.test(msgWith("From the keyboard").textContent)'),
      true,
    )
    // The composer is mine again, empty.
    await comes(() => focus(app), "composer:")
    await goTo(app, "From the keyboard")
    await app.key("Enter")
    await menuReady(app)
    await app.key("Backspace")
    await app.tap("Delete for everyone")
    await comes(() => inChat<boolean>(app, 'return msgWith("From the keyboard") === undefined'), true)
    await app.tap("Undo")
    await comes(() => inChat<boolean>(app, 'return msgWith("From the keyboard") !== undefined'), true)
  },
  LONG,
)

test(
  "Reply in Thread opens the Thread ready to type",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await goTo(app, "Pushed the fix")
    await app.key("Enter")
    await menuReady(app)
    await app.key("t")
    await until("the Thread's composer", () =>
      app.read<boolean>(
        'return pane("side").contains(document.activeElement) && document.activeElement.isContentEditable',
      ),
    )
  },
  LONG,
)

/** Opens the menu of the message with these words by keys, and picks what starts with `item`. */
const pick = async (app: App, words: string, ...items: ReadonlyArray<string>) => {
  await goTo(app, words)
  await app.key("Enter")
  for (const item of items) await app.pick(item)
}

test(
  "a message of somebody else can go only for me, and comes back with Undo",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await pick(app, "Wadi Hanifa", "Delete")
    await until("the question", () => app.has("Delete only for me"))
    // Not mine, and nobody manages a Chat.
    expect(await app.has("Delete for everyone")).toBe(false)
    await app.tap("Delete only for me")
    await comes(() => inChat<boolean>(app, 'return msgWith("Wadi Hanifa") === undefined'), true)
    await app.tap("Undo")
    await comes(() => inChat<boolean>(app, 'return msgWith("Wadi Hanifa") !== undefined'), true)
    await pick(app, "Wadi Hanifa", "Delete")
    await app.tap("Delete only for me")
    await app.tap("Close")
    await comes(
      () =>
        app.read<boolean>(
          'const m = [...nawahFake.messages.values()].flat().find((x) => x.body.startsWith("Wadi Hanifa")); return m.deletedAt === null && nawahFake.hidden.has(m.id)',
        ),
      true,
    )
  },
  LONG,
)

test(
  "somebody who asks to chat: no composer until I accept, then I can write at once",
  async () => {
    const app = await open("/", 390, 844)
    await app.read('nawahFake.receiveRequest("p_mahdi", "Can I ask about the book club?")')
    // The card over the list, then the person in it.
    await app.tap("1 person wants to chat")
    await openChat(app, "Mahdi")
    expect(await inChat<boolean>(app, 'return main.querySelector("[contenteditable]") === null')).toBe(true)
    // Its one message, and what its menu has.
    await app.read('pane("main").querySelector("[data-stop]").focus()')
    await app.key("Enter")
    await sleep(500)
    // Nothing answers it before that: no reactions, no reply.
    expect(await app.has("React with 👍")).toBe(false)
    expect(await app.has("Reply")).toBe(false)
    await app.key("Escape")
    await sleep(500)
    await app.tap("Accept")
    await comes(() => focus(app), "composer:")
  },
  LONG,
)

test(
  "a request I turn down leaves with its chat",
  async () => {
    const app = await open("/", 1440, 900)
    await app.read('nawahFake.receiveRequest("p_mahdi", "Can I ask about the book club?")')
    // The card over the list, then the person in it.
    await app.tap("1 person wants to chat")
    await openChat(app, "Mahdi")
    await app.read(
      '[...pane("main").querySelectorAll("[data-gate] button")].find((b) => b.textContent === "Delete").click()',
    )
    await until("the question", () => app.read<boolean>('return document.querySelector("[role=alertdialog]") !== null'))
    await app.read(
      '[...document.querySelectorAll("[role=alertdialog] button")].find((b) => b.textContent === "Delete").click()',
    )
    await comes(() => app.has("Mahdi"), false)
  },
  LONG,
)

test(
  "one Thread is muted from its own menu, and heard again",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Nawah Team")
    const root = await app.read<string>(
      'return [...nawahFake.messages.values()].flat().find((m) => m.body.startsWith("Plan for this week")).id',
    )
    await app.read(
      `history.pushState({}, "", location.pathname + "?thread=${root}&fake=1"); dispatchEvent(new PopStateEvent("popstate"))`,
    )
    await sleep(SLIDE)
    const muted = () => app.read<boolean>('return pane("side").querySelector("[aria-label=Muted]") !== null')
    const choose = async (...names: ReadonlyArray<string>) => {
      await app.tap("Thread actions")
      for (const name of names) await app.pick(name)
    }
    await choose("Mute", "For 8 hours")
    await comes(muted, true)
    expect(await app.read<boolean>(`return nawahFake.thread("${root}").mutedUntil > Date.now()`)).toBe(true)
    await sleep(SLIDE)
    await choose("Unmute")
    await comes(muted, false)
  },
  LONG,
)
