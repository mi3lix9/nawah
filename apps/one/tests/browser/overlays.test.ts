import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
/** Long enough for a sheet to come or go. */
const SHEET = 900
type App = Awaited<ReturnType<typeof open>>

const surfaces = (app: App) => app.read<number>('return document.querySelectorAll("[data-surface]").length')
const top = (app: App) =>
  app.read<number>('return Math.round(document.querySelector("[data-surface]").getBoundingClientRect().top)')
const focus = (app: App) =>
  app.read<string>(
    'const e = document.activeElement; return e === document.body ? "nothing" : (e.getAttribute("aria-label") ?? e.textContent)',
  )
const touch = (app: App, type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
  app.view.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
const middle = (app: App, name: string) =>
  until(name, () =>
    app.read<{ x: number; y: number } | null>(
      `const e = named(${JSON.stringify(name)}); if (!e) return null; const r = box(e); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }`,
    ),
  )

/** Right-clicks a message until its menu is there: while the chat still arrives a message isn't yet where it will be, and a
 *  press before it listens is lost. `spot`: where in its box `b` to press. */
const menuOfMessage = (app: App, spot: string) =>
  until("the menu", async () => {
    const at = await app.read<{ x: number; y: number } | null>(
      `const e = [...document.querySelectorAll("[data-pane=main] [data-bubble]")].findLast((e) => seen(e) && box(e).y > 100 && box(e).y + box(e).h < 700); if (!e) return null; const b = box(e); return ${spot}`,
    )
    if (!at) return false
    for (const type of ["mousePressed", "mouseReleased"])
      await app.view.cdp("Input.dispatchMouseEvent", { type, ...at, button: "right", buttons: 2, clickCount: 1 })
    for (const end = Date.now() + 2000; Date.now() < end && (await surfaces(app)) === 0;) await sleep(40)
    return (await surfaces(app)) > 0
  })

test(
  "a long press opens the menu, letting go picks nothing, and it closes",
  async () => {
    const app = await open("/kit", 390, 844)
    // The page draws its buttons a moment before it listens to a finger on them.
    await sleep(SHEET)
    const at = await middle(app, "Right click me")
    // One's recognizer starts a moment after the page shows, and a press before that is lost: then it is pressed again.
    await until("the menu", async () => {
      await touch(app, "touchStart", at.x, at.y)
      for (const end = Date.now() + 2000; Date.now() < end && (await surfaces(app)) === 0;) await sleep(40)
      await touch(app, "touchEnd")
      return (await surfaces(app)) > 0
    })
    await sleep(SHEET)
    expect(await surfaces(app)).toBe(1)
    await comes(() => app.read<string>('return document.querySelector("[data-last]").dataset.last'), "—")
    await app.key("Escape")
    await comes(() => surfaces(app), 0)
  },
  LONG,
)

test(
  "a sheet follows the finger, and a resize in the middle of it doesn't strand it",
  async () => {
    const app = await open("/kit", 390, 844)
    await app.tap("Long sheet")
    await comes(() => surfaces(app), 1)
    await sleep(SHEET)
    const rest = await top(app)
    await touch(app, "touchStart", 195, 500)
    // Slowly: a flick would close it, and the speed is remembered for a moment after the finger rests.
    for (let y = 510; y <= 600; y += 10) {
      await touch(app, "touchMove", 195, y)
      await sleep(40)
    }
    await sleep(100)
    expect(await top(app)).toBeGreaterThan(rest + 40)
    await app.resize(394, 844)
    await sleep(100)
    // At rest before it lifts, so that it is no flick, which would close the sheet.
    for (const y of [604, 602, 600]) {
      await touch(app, "touchMove", 195, y)
      await sleep(60)
    }
    await touch(app, "touchEnd")
    await comes(() => top(app), rest)
  },
  LONG,
)

test(
  "Escape clears the search first, then closes the sheet and gives the focus back",
  async () => {
    const app = await open("/kit", 390, 844)
    await app.tap("Sheet with a field")
    await comes(() => focus(app), "Name or handle")
    await app.view.type("sam")
    const value = () => app.read<string>('return document.querySelector("[data-surface] input").value')
    await comes(value, "sam")
    await app.key("Escape")
    await comes(value, "")
    await sleep(SHEET)
    expect(await surfaces(app)).toBe(1)
    await app.key("Escape")
    await comes(() => surfaces(app), 0)
    await comes(() => focus(app), "Sheet with a field")
  },
  LONG,
)

test(
  "a sheet opened from a menu has the keyboard, once the menu is gone too",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Product team, Group")
    await sleep(SHEET)
    await menuOfMessage(app, "{ x: b.x + 20, y: b.y + 20 }")
    await app.pick("More")
    await app.pick("Forward")
    await sleep(SHEET)
    expect(await surfaces(app)).toBe(1)
    expect(await app.read<boolean>('return !!document.activeElement.closest("[data-surface]")')).toBe(true)
  },
  LONG,
)

test(
  "a mouse selects a sheet's words instead of dragging it",
  async () => {
    const app = await open("/kit", 500, 844)
    await app.tap("Sheet beside its button")
    await sleep(SHEET)
    const rest = await top(app)
    const at = await app.read<{ x: number; y: number }>(
      'const r = box(document.querySelector("[data-surface] h2")); return { x: r.x + 10, y: r.y + 8 }',
    )
    const mouse = (type: string, y: number) =>
      app.view.cdp("Input.dispatchMouseEvent", { type, x: at.x, y, button: "left", buttons: 1, clickCount: 1 })
    await mouse("mousePressed", at.y)
    for (let i = 1; i <= 8; i++) await mouse("mouseMoved", at.y + i * 15)
    expect(await top(app)).toBe(rest)
    await mouse("mouseReleased", at.y + 120)
    await sleep(100)
    expect(await surfaces(app)).toBe(1)
    expect(await top(app)).toBe(rest)
  },
  LONG,
)

test(
  "a sheet keeps the focus when another page of it comes, and when its button is busy",
  async () => {
    const app = await open("/g/g_team/settings", 1440, 900)
    const inside = () => app.read<boolean>('return document.activeElement.closest("[data-surface]") !== null')
    await app.tap("Add people")
    await comes(() => surfaces(app), 1)
    await app.tap("Send an invite link")
    await until("the link", () => app.has("Copy"))
    expect(await inside()).toBe(true)

    const mine = await open("/settings/profile", 390, 844)
    await mine.tap("Handle")
    await comes(() => focus(mine), "")
    await mine.read("document.activeElement.select()")
    await mine.type("omar")
    await mine.tap("Save")
    await comes(() => focus(mine), "Save")
  },
  LONG,
)

test(
  "a long menu opens at the picked choice",
  async () => {
    const app = await open("/settings/status-rules", 390, 844)
    await app.tap("Choose a ready one")
    await app.tap("Make my own")
    await app.tap("Starts: ")
    const at = () =>
      app.read<number>(
        `const m = document.querySelector("[data-surface]").getBoundingClientRect(), r = document.querySelector("[data-surface] [aria-checked=true]").getBoundingClientRect(); return r.top > m.top && r.bottom < m.bottom ? 1 : 0`,
      )
    await comes(at, 1)
  },
  LONG,
)

test(
  "a lifted message is back in its place before its menu has left",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await sleep(SHEET)
    await menuOfMessage(app, "{ x: b.x + 20, y: b.y + b.h - 12 }")
    await sleep(SHEET)
    expect(await app.read<number>('return document.querySelectorAll("[data-lifted]").length')).toBe(1)
    const first = await app.read<string>(`
      const there = (s) => document.querySelector(s) !== null
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
      return new Promise((done) => {
        const step = () =>
          !there("[data-lifted]") ? done(there("[data-surface]") ? "message" : "both") : requestAnimationFrame(step)
        requestAnimationFrame(step)
      })`)
    expect(first).toBe("message")
    await comes(() => surfaces(app), 0)
  },
  LONG,
)

test(
  "a menu opens in the same place with and without motion, also where it just fits",
  async () => {
    const top = async (reduce: boolean) => {
      const app = await open("/", 1440, 900)
      await app.view.cdp("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }],
      })
      await sleep(600)
      const at = await app.read<{ x: number; y: number }>('return box(named("Nawah Team"))')
      for (const type of ["mousePressed", "mouseReleased"])
        await app.view.cdp("Input.dispatchMouseEvent", {
          type,
          x: at.x + 180,
          y: at.y + 10,
          button: "right",
          buttons: 2,
          clickCount: 1,
        })
      await until("the menu", () => app.read<boolean>('return document.querySelector("[role=menu]") !== null'))
      await sleep(700)
      return app.read<number>('return Math.round(document.querySelector("[role=menu]").getBoundingClientRect().top)')
    }
    expect(await top(false)).toBe(await top(true))
  },
  LONG,
)

test(
  "a page that opens with something wrong in a field stays at its top",
  async () => {
    const app = await open("/kit", 390, 844)
    await sleep(SHEET)
    expect(await app.read<number>('return document.querySelectorAll("[role=alert]").length')).toBeGreaterThan(0)
    const down = await app.read<number>(
      'return Math.max(...[document.scrollingElement, ...document.querySelectorAll("*")].map((e) => e.scrollTop))',
    )
    expect(down).toBe(0)
  },
  LONG,
)
