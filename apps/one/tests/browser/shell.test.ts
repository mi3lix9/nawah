import { afterAll, expect, test } from "bun:test"
import { open, sleep, SLIDE, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 30_000
type App = Awaited<ReturnType<typeof open>>

const openRoom = async (app: App) => {
  await app.tap("Nawah Team, Group")
  await sleep(SLIDE)
  if (!(await app.has("Hide the chat list"))) {
    await app.tap("#general")
    await sleep(SLIDE)
  }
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
    expect(await reachable(app)).toBe(true)
    expect(await app.read<number>('return pane("main").querySelector("[data-grip]").offsetWidth')).toBe(20)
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
    expect(await app.read<number>('return pane("main").querySelectorAll("[data-message-id]").length')).toBe(0)
    expect((await app.box("list")).x).toBe(0)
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
    expect(await app.has("Alshaikh Family, Group, 1 room with unread messages")).toBe(true)
    // Uncovered, it is.
    await app.tap("Close")
    await sleep(SLIDE)
    expect(await app.has("Alshaikh Family, Group, 1 room with unread messages")).toBe(false)
  },
  LONG,
)

test(
  "the gap beside the list sets its width, by mouse and by keys, and keeps the keyboard",
  async () => {
    const app = await open("/", 1440, 900)
    await openRoom(app)
    expect(await listWidth(app)).toBe(350)
    const list = await app.box("list")
    await app.drag([list.x + list.w + 4, 450], -40)
    expect(await listWidth(app)).toBe(310)
    await app.read("document.querySelector('[aria-label=\"Resize the chat list\"]').focus()")
    for (let i = 0; i < 3; i++) await app.key("ArrowRight")
    expect(await listWidth(app)).toBe(370)
    expect((await app.box("list")).w).toBe(370)
  },
  LONG,
)

test(
  "the gap beside a Thread sets its width, and the conversation keeps its 400",
  async () => {
    const app = await open("/", 1440, 900)
    await openRoom(app)
    await app.tap("1 reply· Standup time")
    await sleep(SLIDE)
    const side = await app.box("side")
    expect(side.w).toBe(360)
    await app.drag([side.x - 4, 450], -60)
    expect((await app.box("side")).w).toBe(420)
    await app.read("document.querySelector('[aria-label=\"Resize the thread\"]').focus()")
    for (let i = 0; i < 2; i++) await app.key("ArrowRight")
    expect((await app.box("side")).w).toBe(380)
    await app.drag([(await app.box("side")).x - 4, 450], -900)
    expect((await app.box("main")).w).toBe(400)
    expect(await app.has("Hide the chat list")).toBe(true)
  },
  LONG,
)

test(
  "Escape ends a selection before it leaves the chat",
  async () => {
    const app = await open("/", 390, 844)
    await openRoom(app)
    // Its menu, by the right button.
    await app.read(
      'const m = named("1 reply").closest("li").querySelector("div[class*=rounded-xl]"); const r = box(m); m.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.x + 20, clientY: r.y + 20 }))',
    )
    await app.tap("Select")
    await until("the selection", () => app.has("Cancel selection"))
    const path = await app.path()
    await app.key("Escape")
    expect(await app.has("Cancel selection")).toBe(false)
    expect(await app.path()).toBe(path)
    await app.key("Escape")
    await sleep(SLIDE)
    expect(await app.path()).toBe("/g/g_team")
  },
  LONG,
)

test(
  "Members opened in a narrow window close with one press in a wide one",
  async () => {
    const app = await open("/", 1024, 768)
    await openRoom(app)
    await app.tap("Members, 8")
    await sleep(SLIDE)
    expect(await app.path()).toContain("side=members")
    await app.resize(1440, 900)
    await sleep(400)
    await app.tap("Members, 8")
    await sleep(SLIDE)
    expect(await app.path()).not.toContain("side=")
    expect(await app.has("Hide members")).toBe(false)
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
    expect(await app.box("list")).toMatchObject({ x: 8, w: 60 })
    expect((await app.box("main")).x).toBe(68)
    await app.tap("Atlas, Bot")
    await sleep(SLIDE)
    expect(await app.has("Show the chat list")).toBe(true)
    await app.tap("Show the chat list")
    await sleep(SLIDE)
    expect((await app.box("list")).w).toBe(350)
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
    expect(await app.read<number>("return history.length")).toBe(entries)
  },
  LONG,
)

test(
  "a member's card stands beside the side pane, however wide that is",
  async () => {
    // A short window has a side pane of 320.
    const app = await open("/", 1440, 450)
    await openRoom(app)
    await app.read('pane("side").querySelectorAll("[data-member]")[1].click()')
    await sleep(700)
    const card = await app.read<number>(
      'const c = document.querySelector("[data-members-scrim] + [role=dialog]"); return pane("side").getBoundingClientRect().x - c.getBoundingClientRect().right',
    )
    expect(Math.round(card)).toBe(8)
  },
  LONG,
)
