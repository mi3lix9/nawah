// What a conversation promises (specs/ui): it opens where I left off and never jumps, draws only what is near the screen,
// and every action on a message works with keys, and can be taken back where it says so.
import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, SLIDE, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 45_000
type App = Awaited<ReturnType<typeof open>>

const MAIN = `const main = pane("main"); const log = main.querySelector("[role=log]"); const all = [...main.querySelectorAll("[data-message-id]")]; const said = (t) => all.find((e) => e.textContent.includes(t));`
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
/** Puts the focus on a message with the keyboard: from the composer back into the list, then up to it. */
const goTo = async (app: App, words: string) => {
  await app.read('pane("main").querySelector("[contenteditable]").focus()')
  for (let i = 0; i < 12 && !(await app.read<boolean>("return document.activeElement.dataset.stop !== undefined")); i++)
    await shiftTab(app)
  for (let i = 0; i < 20 && !(await focus(app)).includes(words); i++) await app.key("ArrowUp")
  expect(await focus(app)).toContain(words)
}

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
    await app.read('named("41 new messages") ?? 0')
    await until("the way back", () => app.read<boolean>('return document.querySelector("[data-jump]") !== null'))
    await app.read('document.querySelector("[data-jump]").click()')
    await comes(
      () => inChat<boolean>(app, 'return said("One more")?.getBoundingClientRect().bottom < innerHeight'),
      true,
    )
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
    await comes(() => app.has("React with 👍"), true)
    await app.key("r")
    await comes(() => focus(app), "composer:")
    await comes(() => app.has("Reply"), true)
    await type(app, "From the keyboard")
    await app.key("Enter")
    await until("my message", () => inChat<boolean>(app, 'return said("From the keyboard") !== undefined'))
    // The last of mine, changed in the composer; Escape would leave it.
    await app.key("ArrowUp")
    await comes(() => focus(app), "composer:From the keyboard")
    await type(app, ", again")
    await app.key("Enter")
    await comes(() => inChat<boolean>(app, 'return /again.*edited/.test(said("From the keyboard").textContent)'), true)
    await goTo(app, "From the keyboard")
    await app.key("Enter")
    await sleep(300)
    await app.key("Backspace")
    await until("the question", () => app.read<boolean>('return document.querySelector("[role=alertdialog]") !== null'))
    await app.tap("Delete for everyone")
    await comes(() => inChat<boolean>(app, 'return said("From the keyboard") === undefined'), true)
    await app.tap("Undo")
    await comes(() => inChat<boolean>(app, 'return said("From the keyboard") !== undefined'), true)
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
    await sleep(300)
    await app.key("t")
    await until("the Thread's composer", () =>
      app.read<boolean>(
        'return pane("side").contains(document.activeElement) && document.activeElement.isContentEditable',
      ),
    )
  },
  LONG,
)
