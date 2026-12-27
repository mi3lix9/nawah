import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
/** Long enough for a sheet to come or go. */
const SHEET = 900
type App = Awaited<ReturnType<typeof open>>

const OPENERS = [
  "Sheet with a field",
  "Sheet beside its button",
  "Sheet",
  "Long sheet",
  "Full sheet",
  "Ask first",
  "Menu",
  "Right click me",
]
const PHONES = [
  [320, 640],
  [390, 844],
  [844, 390],
  [1440, 900],
] as const

/** What is wrong with where the notice is: nothing, or a word on each thing it covers or that lost its place. */
const wrong = (app: App) =>
  app.read<string>(`
    const pill = document.querySelector("[data-notice]"), sheet = document.querySelector("[data-surface]")
    if (!pill) return "no notice"
    if (!sheet) return "nothing open"
    const tall = visualViewport.height, p = box(pill), out = []
    if (p.x < 0 || p.y < 0 || p.x + p.w > innerWidth || p.y + p.h > tall) out.push("the notice is off the screen: " + JSON.stringify(p))
    for (const b of pill.querySelectorAll("button")) {
      const r = box(b)
      if (!b.contains(document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2))) out.push("the notice's " + (b.ariaLabel ?? b.textContent) + " is covered")
      if (b.closest("[inert]")) out.push("the notice is out of the keyboard's reach")
    }
    const scroller = [...sheet.querySelectorAll("*")].find((e) => getComputedStyle(e).overflowY === "auto"), s = box(scroller), all = box(sheet)
    for (const b of sheet.querySelectorAll("button:not(.sr-only), input")) {
      if (pill.contains(b)) continue
      const r = box(b), name = b.ariaLabel ?? b.textContent, inside = scroller.contains(b)
      // Of what scrolls, the part that shows.
      const top = inside ? Math.max(r.y, s.y) : r.y, end = inside ? Math.min(r.y + r.h, s.y + s.h) : r.y + r.h
      if (top < end && r.x < p.x + p.w && p.x < r.x + r.w && top < p.y + p.h && p.y < end) out.push("it covers " + name)
      if (!inside && (r.y < all.y - 1 || r.y + r.h > Math.min(tall, all.y + all.h) + 1)) out.push(name + " is cut off")
    }
    return out.join("; ")
  `)

const show = async (app: App, opener: string) => {
  // Clear of the notice, which stands over the foot of the page until something is open.
  await app.read(`named(${JSON.stringify(opener)}).scrollIntoView({ block: "center" })`)
  if (opener !== "Right click me") return app.tap(opener)
  const at = await app.read<{ x: number; y: number }>(
    'const e = named("Right click me"); const r = box(e); return { x: r.x + 60, y: r.y + r.h / 2 }',
  )
  for (const type of ["mousePressed", "mouseReleased"])
    await app.view.cdp("Input.dispatchMouseEvent", { type, ...at, button: "right", buttons: 2, clickCount: 1 })
}

for (const [width, height] of PHONES)
  test.concurrent(
    `${width} × ${height}: a notice covers nothing of what is open, and can be pressed there`,
    async () => {
      const app = await open("/kit", width, height)
      const bad: string[] = []
      for (const opener of OPENERS) {
        await app.tap("Delete with Undo")
        await show(app, opener)
        await until("it to open", () => app.read<boolean>('return document.querySelector("[data-surface]") !== null'))
        await sleep(SHEET)
        const said = await wrong(app)
        if (said) bad.push(`${opener}: ${said}`)
        await app.tap("Undo").catch(async () => bad.push(`${opener}: Undo can't be pressed: ${await wrong(app)}`))
        await app.key("Escape")
        await app.key("Escape")
        await comes(() => app.read<number>('return document.querySelectorAll("[data-surface]").length'), 0)
      }
      expect(bad).toEqual([])
    },
    LONG,
  )

/** Chrome has no keyboard of its own here: the visible part of the window gets shorter, as it does on a phone. */
const KEYBOARD = (h: number) => `
  Object.defineProperty(visualViewport, "height", { configurable: true, get: () => innerHeight - ${h} })
  visualViewport.dispatchEvent(new Event("resize"))
`

for (const [width, height, keyboard] of [
  [320, 640, 260],
  [390, 844, 336],
  [844, 390, 200],
] as const)
  test.concurrent(
    `${width} × ${height}: nor with the keyboard up`,
    async () => {
      const app = await open("/kit", width, height)
      const bad: string[] = []
      for (const [opener, field] of [
        ["Sheet with a field", true],
        ["Sheet", false],
      ] as const) {
        await app.tap("Delete with Undo")
        await show(app, opener)
        await sleep(SHEET)
        if (!field) await app.read('document.querySelector("[data-surface] input").focus()')
        await app.read(KEYBOARD(keyboard))
        await sleep(SHEET)
        const said = await wrong(app)
        if (said) bad.push(`${opener}: ${said}`)
        await app.tap("Undo").catch(async () => bad.push(`${opener}: Undo can't be pressed: ${await wrong(app)}`))
        await app.read(KEYBOARD(0))
        await app.key("Escape")
        await comes(() => app.read<number>('return document.querySelectorAll("[data-surface]").length'), 0)
      }
      expect(bad).toEqual([])
    },
    LONG,
  )

test(
  "Tab reaches the notice in a sheet, its clock stops there, and the focus goes back once the sheet closes",
  async () => {
    const app = await open("/kit", 390, 844)
    const name = () => app.read<string>("return document.activeElement.ariaLabel ?? document.activeElement.textContent")
    await app.tap("Delete with Undo")
    await app.tap("Ask first")
    await comes(name, "Cancel")
    for (let i = 0; i < 4 && (await name()) !== "Undo"; i++) await app.key("Tab")
    expect(await name()).toBe("Undo")
    // A mouse that passes over it and leaves takes nothing from the keyboard.
    const at = await app.read<{ x: number; y: number }>('return box(document.querySelector("[data-notice]"))')
    for (const y of [at.y + 20, 20]) {
      await app.view.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x + 20, y })
      await sleep(60)
    }
    await sleep(6500)
    expect(await app.has("Undo")).toBe(true)
    await app.key("Escape")
    await comes(name, "Ask first")
    // Nobody holds it any more: its time goes on, and what it held happens.
    await comes(() => app.read<string>('return document.querySelector("[data-last]").dataset.last'), "committed")
  },
  LONG,
)
