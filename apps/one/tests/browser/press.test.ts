// What can be pressed answers at once: it gives or tints under the finger. And what a phone feels.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

const mouse = (app: App, type: string, x: number, y: number, buttons = 1) =>
  app.view.cdp("Input.dispatchMouseEvent", { type, x, y, button: buttons ? "left" : "none", buttons, clickCount: 1 })

/** How it looks at rest and while it is held down (then let go of elsewhere, so nothing opens). */
const held = async (app: App, css: string, wait = 500) => {
  // The first one a finger reaches.
  const at = await until(css, () =>
    app.read<{ x: number; y: number } | null>(
      `for (const e of document.querySelectorAll(${JSON.stringify(css)})) { const r = box(e), x = r.x + r.w / 2, y = r.y + r.h / 2; if (seen(e) && e.contains(document.elementFromPoint(x, y))) { document.querySelector("[data-held]")?.removeAttribute("data-held"); e.setAttribute("data-held", ""); return { x, y } } } return null`,
    ),
  )
  const now = () =>
    app.read<string>(
      'const e = document.querySelector("[data-held]"); const s = getComputedStyle(e); return s.backgroundColor + s.scale + s.transform + s.opacity',
    )
  await mouse(app, "mouseMoved", at.x, at.y, 0)
  await sleep(wait)
  const rest = await now()
  await mouse(app, "mousePressed", at.x, at.y)
  await sleep(40)
  const down = await now()
  await mouse(app, "mouseMoved", 2, 2)
  await mouse(app, "mouseReleased", 2, 2)
  await sleep(100)
  return { css, answers: down !== rest }
}

test(
  "the tabs, the chats, what waits for me, and what is in a message give under the finger",
  async () => {
    const lists = await open("/", 390, 844)
    await sleep(SLIDE)
    for (const css of ['nav a[href="/contacts"]', '[data-pane=list] a[href^="/c/"]', 'a[href="/inbox"]'])
      expect(await held(lists, css)).toEqual({ css, answers: true })
    const room = await open("/g/g_team", 390, 844)
    const general = "[data-pane=rooms] nav a[href*='/r/']"
    expect(await held(room, general)).toEqual({ css: general, answers: true })
    await room.tap("general")
    await sleep(SLIDE)
    const path = await room.read<string>("return location.href.split('?')[0]")
    for (const css of [
      "[data-pin-line] > button",
      "button.mention",
      "[data-notice=pinned] [role=button]",
      "button[data-sender-open][aria-label]",
      "[data-replies]",
    ]) {
      // A mouse that rests on a mention gets their card, which may lie over it.
      expect(await held(room, css, css === "button.mention" ? 120 : 500)).toEqual({ css, answers: true })
      // In a message a press let go of elsewhere still opens what was pressed.
      await room.view.navigate(`${path}?fake=1`)
      await sleep(SLIDE)
    }
  },
  LONG,
)

test(
  "in a Bot's answer the line over its steps and Change give under the finger",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Atlas")
    await app.tap("New Thread")
    await sleep(SLIDE)
    await app.read('pane("main").querySelector("[role=textbox]").focus()')
    await app.type("check the site")
    await app.tap("Send")
    const steps = "[data-turn] > button:not(:disabled)"
    await until("the steps", () => app.read<boolean>(`return document.querySelector("${steps}") !== null`))
    await until("the question", () => app.has("Allow once"))
    await sleep(SLIDE)
    await app.read('named("Change")?.setAttribute("data-change", "")')
    for (const css of [steps, "[data-change]"]) expect(await held(app, css)).toEqual({ css, answers: true })
  },
  LONG,
)

test(
  "a phone buzzes for the main button, another tab and before deleting, not for opening a chat",
  async () => {
    const app = await open("/", 390, 844)
    await app.read("globalThis.nawahHaptics = []")
    const felt = () => app.read<string>("return globalThis.nawahHaptics.join()")
    await app.tap("Contacts")
    await comes(felt, "select")
    await app.tap("Chats")
    await comes(felt, "select,select")
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    expect(await felt()).toBe("select,select")
    await app.read("globalThis.nawahHaptics = []; history.back()")
    await sleep(SLIDE)
    await app.tap("New Chat, Group or Bot")
    await sleep(SLIDE)
    expect(await felt()).toBe("")
    await app.view.navigate(`${await app.read<string>("return location.origin")}/g/g_team/settings?fake=1`)
    await until("the page", () => app.has("Delete Group"))
    await app.read("globalThis.nawahHaptics = []")
    await app.tap("Delete Group")
    await comes(felt, "warning")
    await app.tap("Cancel")
    expect(await felt()).toBe("warning")
    // The main button of a form.
    await app.view.navigate(`${await app.read<string>("return location.origin")}/g/g_team/settings/roles?fake=1`)
    await until("the page", () => app.has("New role"))
    await app.read("globalThis.nawahHaptics = []")
    await app.tap("New role")
    await comes(felt, "select")
  },
  LONG,
)

test(
  "a quoted story in a message gives under the finger",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Mama")
    await sleep(SLIDE)
    const css = '[data-pane=main] [data-message-id] button[aria-label^="My story"]'
    expect(await held(app, css)).toEqual({ css, answers: true })
  },
  LONG,
)
