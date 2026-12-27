import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, SLIDE, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 30_000
type App = Awaited<ReturnType<typeof open>>

const openRoom = async (app: App) => {
  await app.tap("Nawah Team, Group")
  await sleep(SLIDE)
  if (!(await app.has("Hide the chat list"))) {
    // The icon is part of the row's text, and hidden from a screen reader.
    await app.tap("💬general")
    await sleep(SLIDE)
  }
  await until("the messages", () =>
    app.read<boolean>('return pane("main").querySelector("[data-message-id]") !== null'),
  )
}
/** What is under the middle of the window: the conversation, not the edge that a finger pulls it back by. */
const reachable = (app: App) =>
  app.read<boolean>(
    'const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return pane("main").contains(e) && !e.closest("[data-grip]")',
  )
const listWidth = (app: App) =>
  app.read<number>("return Number(document.querySelector('[aria-label=\"Resize the chat list\"]')?.ariaValueNow)")

test(
  "a resize while a chat slides in leaves it usable",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Atlas, Bot")
    await sleep(120)
    await app.resize(420, 844)
    await sleep(SLIDE)
    await comes(() => reachable(app), true)
    await comes(() => app.read<number>('return pane("main").querySelector("[data-grip]").offsetWidth'), 20)
  },
  LONG,
)

test(
  "a resize while a chat slides away lets go of it, and the list stands in its place",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.tap("Back")
    await sleep(120)
    await app.resize(420, 844)
    await sleep(SLIDE)
    await comes(() => app.read<number>('return pane("main").querySelectorAll("[data-message-id]").length'), 0)
    await comes(async () => (await app.box("list")).x, 0)
  },
  LONG,
)

test(
  "a chat under its side pane isn't read: it stays unread in the list",
  async () => {
    // 700 wide: the list, and the Threads over the conversation.
    const app = await open("/g/g_family?side=threads", 700, 840)
    await until("the chat to load", () =>
      app.read<boolean>('return pane("main").querySelector("[data-message-id]") !== null'),
    )
    await sleep(SLIDE)
    await comes(() => app.has("Alshaikh Family, Group, 1 room with unread messages"), true)
    // Uncovered, it is.
    await app.tap("Close")
    await sleep(SLIDE)
    await comes(() => app.has("Alshaikh Family, Group, 1 room with unread messages"), false)
  },
  LONG,
)

test(
  "the gap beside the list sets its width, by mouse and by keys, and keeps the keyboard",
  async () => {
    const app = await open("/", 1440, 900)
    await openRoom(app)
    await comes(() => listWidth(app), 350)
    const list = await app.box("list")
    await app.drag([list.x + list.w + 4, 450], -40)
    await comes(() => listWidth(app), 310)
    await app.read("document.querySelector('[aria-label=\"Resize the chat list\"]').focus()")
    for (let i = 0; i < 3; i++) await app.key("ArrowRight")
    await comes(() => listWidth(app), 370)
    await comes(async () => (await app.box("list")).w, 370)
  },
  LONG,
)

test(
  "the gap beside a Thread sets its width, and the conversation keeps its 400",
  async () => {
    const app = await open("/", 1440, 900)
    await openRoom(app)
    await app.tap("1 reply · Standup time")
    await sleep(SLIDE)
    await comes(async () => (await app.box("side")).w, 360)
    const side = await app.box("side")
    await app.drag([side.x - 4, 450], -60)
    await comes(async () => (await app.box("side")).w, 420)
    await until("the thread", () =>
      app.read<boolean>("document.querySelector('[aria-label=\"Resize the thread\"]').focus(); return true"),
    )
    for (let i = 0; i < 2; i++) await app.key("ArrowRight")
    await comes(async () => (await app.box("side")).w, 380)
    await app.drag([(await app.box("side")).x - 4, 450], -900)
    await comes(async () => (await app.box("main")).w, 400)
    await comes(() => app.has("Hide the chat list"), true)
  },
  LONG,
)

test(
  "Escape ends a selection before it leaves the chat",
  async () => {
    const app = await open("/", 390, 844)
    await openRoom(app)
    await until("the message", () => app.has("1 reply"))
    // Its menu, by the right button.
    await app.read(
      'const m = named("1 reply").closest("[data-bubble]"); const r = box(m); m.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.x + 20, clientY: r.y + 20 }))',
    )
    await app.pick("More")
    await app.pick("Select")
    await until("the selection", () => app.has("Cancel selection"))
    const path = await app.path()
    await app.key("Escape")
    await comes(() => app.has("Cancel selection"), false)
    await comes(() => app.path(), path)
    await app.key("Escape")
    await sleep(SLIDE)
    await comes(() => app.path(), "/g/g_team")
  },
  LONG,
)

test(
  "Members opened in a narrow window close with one press in a wide one",
  async () => {
    const app = await open("/", 1024, 768)
    await openRoom(app)
    await app.tap("More about this chat")
    await app.pick("Members, 8")
    await sleep(SLIDE)
    await comes(async () => (await app.path()).includes("side=members"), true)
    await app.resize(1440, 900)
    await sleep(400)
    await app.tap("More about this chat")
    await app.pick("Members, 8")
    await sleep(SLIDE)
    await comes(async () => (await app.path()).includes("side="), false)
    await comes(() => app.has("Hide members"), false)
  },
  LONG,
)

test(
  "a closed list leaves the strip of chat photos, which still opens chats",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.tap("Hide the chat list")
    await sleep(SLIDE)
    await comes(async () => (await app.box("list")).w, 60)
    await comes(async () => (await app.box("list")).x, 8)
    await comes(async () => (await app.box("main")).x, 68)
    await app.tap("Atlas, Bot")
    await sleep(SLIDE)
    await comes(() => app.has("Show the chat list"), true)
    await app.tap("Show the chat list")
    await sleep(SLIDE)
    await comes(async () => (await app.box("list")).w, 350)
  },
  LONG,
)

test(
  "a tap on the open tab goes to the top of its list, and adds nothing to the history",
  async () => {
    const app = await open("/", 844, 390)
    const scrolled = 'const n = pane("list").querySelector("nav[aria-label=Chats]");'
    await app.read(`${scrolled} n.scrollTop = 300`)
    expect(await app.read<number>(`${scrolled} return n.scrollTop`)).toBeGreaterThan(200)
    const entries = await app.read<number>("return history.length")
    await app.tap("Chats, ")
    await until("the top", () => app.read<boolean>(`${scrolled} return n.scrollTop === 0`))
    await comes(() => app.read<number>("return history.length"), entries)
  },
  LONG,
)

test(
  "a member's card stands beside the side pane, however wide that is",
  async () => {
    // A short window has a side pane of 320.
    const app = await open("/", 1440, 450)
    await openRoom(app)
    await until("the members", () =>
      app.read<boolean>('const m = pane("side").querySelectorAll("[data-member]")[1]; m.click(); return true'),
    )
    await until("the card", () =>
      app.read<boolean>('return document.querySelector("[data-members-scrim] + [role=dialog]") !== null'),
    )
    await comes(
      () =>
        app.read<number>(
          'const c = document.querySelector("[data-members-scrim] + [role=dialog]"); return Math.round(pane("side").getBoundingClientRect().x - c.getBoundingClientRect().right)',
        ),
      8,
    )
  },
  LONG,
)
