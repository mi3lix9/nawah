import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 30_000
type App = Awaited<ReturnType<typeof open>>

const EDITOR = "[data-composer] [data-editor]"
/** Opens the demo's chat with Hussein, its composer ready to type in. */
const chat = async (width = 390, height = 844) => {
  const app = await open("/", width, height)
  await app.tap("Hussein Al-Hakim")
  await until("the composer", () => app.read<boolean>(`return document.querySelector("${EDITOR}") !== null`))
  await sleep(600)
  await focus(app)
  return app
}
const focus = (app: App) => app.read(`document.querySelector("${EDITOR}").focus()`)
const type = async (app: App, text: string) => {
  await app.view.cdp("Input.insertText", { text })
  await sleep(120)
}
const draft = (app: App) => app.read<string>(`return document.querySelector("${EDITOR}").textContent`)
const height = (app: App) =>
  app.read<number>('return Math.round(document.querySelector(".write-pill").getBoundingClientRect().height)')
const net = (app: App, state: object) =>
  app.read(
    `const { offline, ...rest } = ${JSON.stringify(state)}; Object.assign(nawahFake.trouble, rest); if (offline !== undefined) nawahFake.trouble.setOnline(!offline)`,
  )
const bubbles = (app: App, text: string) =>
  app.read<number>(
    `return [...document.querySelectorAll("[data-bubble]")].filter((e) => e.textContent.includes(${JSON.stringify(text)})).length`,
  )
const unsent = (app: App) =>
  app.read<string>('return document.querySelector("[data-unsent]")?.dataset.unsent ?? "none"')
const reload = async (app: App) => {
  await sleep(400)
  // The address loses the demo's flag as the app moves about.
  await app.view.navigate(await app.read<string>("return location.origin + location.pathname + '?fake=1'"))
  await until("the composer again", () => app.read<boolean>(`return document.querySelector("${EDITOR}") !== null`))
  await sleep(500)
}

test(
  "it grows with its text, stops, and is one line again once it is sent",
  async () => {
    const app = await chat()
    const one = await height(app)
    await type(app, "a line that is long enough to need two of them")
    const two = await height(app)
    expect(two).toBeGreaterThan(one)
    await type(app, " and more".repeat(80))
    const most = await height(app)
    expect(most).toBeGreaterThan(two)
    expect(most).toBeLessThan(200)
    expect(await app.has("Write in a bigger window")).toBe(true)
    await app.key("Enter")
    await comes(() => height(app), one)
    expect(await bubbles(app, "and more and more")).toBe(1)
  },
  LONG,
)

test(
  "unsent text, and a message the server refused, are still there after a restart",
  async () => {
    const app = await chat()
    await net(app, { refuse: "You were muted here." })
    await type(app, "refused words")
    await app.key("Enter")
    await comes(() => unsent(app), "failed")
    await type(app, "half a thought")
    await reload(app)
    expect(await draft(app)).toBe("half a thought")
    expect(await unsent(app)).toBe("failed")
    expect(await app.read<string>('return document.querySelector("[data-unsent]").textContent')).toContain("muted")
    await app.tap("Discard")
    await comes(() => bubbles(app, "refused words"), 0)
    await app.tap("Undo")
    await comes(() => bubbles(app, "refused words"), 1)
    await app.tap("Edit")
    await comes(() => bubbles(app, "refused words"), 0)
    expect(await draft(app)).toBe("half a thought\nrefused words")
  },
  LONG,
)

test(
  "without a connection a message waits, and goes by itself once",
  async () => {
    const app = await chat()
    await net(app, { offline: true })
    await type(app, "sent in a tunnel")
    await app.key("Enter")
    await comes(() => unsent(app), "waiting")
    await net(app, { offline: false })
    await comes(() => unsent(app), "none")
    await sleep(500)
    expect(await bubbles(app, "sent in a tunnel")).toBe(1)
  },
  LONG,
)

test(
  "a word's list: the picked row is told, arrows move it, Escape closes it and keeps the text",
  async () => {
    const app = await chat()
    await type(app, "hi @")
    const active = () =>
      app.read<string>(
        `const id = document.querySelector("${EDITOR}").getAttribute("aria-activedescendant"); const e = id && document.getElementById(id); return e ? e.getAttribute("role") + " " + e.getAttribute("aria-selected") + " " + id : "none"`,
      )
    const first = await until("the list", async () => ((await active()) === "none" ? null : active()))
    expect(first).toStartWith("option true")
    await app.key("ArrowDown")
    expect(await active()).toStartWith("option true")
    await app.key("Escape")
    await comes(active, "none")
    expect(await draft(app)).toBe("hi @")
  },
  LONG,
)

test(
  "a message too long goes as two",
  async () => {
    const app = await chat()
    await type(app, `first ${"word ".repeat(1650)}last`)
    await app.tap("Send as two")
    await comes(() => draft(app), "")
    await comes(() => bubbles(app, "first word"), 1)
    await comes(() => bubbles(app, "word last"), 1)
  },
  LONG,
)

test(
  "a picture pasted is shown before it is sent, and nothing is lost with more than ten",
  async () => {
    const app = await chat()
    const paste = (n: number) =>
      app.read(
        `const d = new DataTransfer(); for (let i = 0; i < ${n}; i++) d.items.add(new File(["x"], "p" + i + ".pdf", { type: "application/pdf" })); document.querySelector("${EDITOR}").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }))`,
      )
    await paste(12)
    await until("the sheet", () => app.has("Add more"))
    await until("how many there are", () =>
      app.read<boolean>('return document.querySelector("[data-surface]").textContent.includes("chose 12")'),
    )
    await sleep(700)
    const send = async () => {
      await app.read(
        '[...document.querySelectorAll("[data-surface] button")].findLast((e) => e.textContent === "Send").click()',
      )
      await sleep(400)
    }
    await send()
    await comes(() => app.read<number>('return document.querySelectorAll("[data-surface] li").length'), 2)
    await send()
    await comes(() => bubbles(app, "p11.pdf"), 1)
    expect(await bubbles(app, "p0.pdf")).toBe(1)
  },
  LONG,
)

test(
  "when the keyboard takes half the window the composer and the newest message stay in sight",
  async () => {
    const app = await chat()
    const low = () =>
      app.read<string>(
        `const c = document.querySelector("[data-composer]").getBoundingClientRect(); const b = [...document.querySelectorAll("[data-bubble]")].at(-1).getBoundingClientRect(); return [c.bottom <= innerHeight, b.bottom <= c.top + 1, c.top - b.bottom < 60].join()`,
      )
    expect(await low()).toBe("true,true,true")
    await app.resize(390, 440)
    await comes(low, "true,true,true")
    await app.resize(390, 844)
    await comes(low, "true,true,true")
  },
  LONG,
)

test(
  "beside the list a chat opens ready to write in",
  async () => {
    const app = await open("/", 1200, 800)
    await app.tap("Hussein Al-Hakim")
    await comes(() => app.read<boolean>(`return document.activeElement === document.querySelector("${EDITOR}")`), true)
  },
  LONG,
)

test(
  "photos: swiped with a mouse, one deleted from the open album, pulled down to close",
  async () => {
    const app = await chat()
    await app.read(
      `const c = document.createElement("canvas"); c.width = 60; c.height = 40; c.getContext("2d").fillRect(0, 0, 60, 40); c.toBlob((b) => { const d = new DataTransfer(); for (let i = 0; i < 3; i++) d.items.add(new File([b], "p" + i + ".png", { type: "image/png" })); document.querySelector("${EDITOR}").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })) })`,
    )
    await until("the sheet", () => app.has("Add more"))
    await sleep(700)
    await app.read(
      '[...document.querySelectorAll("[data-surface] button")].findLast((e) => e.textContent === "Send").click()',
    )
    await app.tap("Open photo 1 of 3")
    const where = () =>
      app.read<string>('return document.querySelector("[data-surface=viewer] [role=status]")?.textContent ?? "closed"')
    await comes(where, "1 / 3")
    await sleep(700)
    await app.drag([320, 400], -220)
    await comes(where, "2 / 3")
    await app.tap("Delete")
    await sleep(500)
    await app.read('[...document.querySelectorAll("[role=alertdialog] button")][0].click()')
    await comes(where, "2 / 2")
    const mouse = (type: string, y: number) =>
      app.view.cdp("Input.dispatchMouseEvent", { type, x: 195, y, button: "left", buttons: 1, clickCount: 1 })
    await sleep(500)
    await mouse("mousePressed", 400)
    for (let y = 410; y <= 620; y += 30) {
      await mouse("mouseMoved", y)
      await sleep(16)
    }
    await mouse("mouseReleased", 620)
    await comes(where, "closed")
  },
  LONG,
)

test(
  "a photo that didn't go is there after a restart, goes on Retry, and its copy is cleared away",
  async () => {
    const app = await chat()
    const copies = () =>
      app.read<number>(
        'return new Promise((ok) => { const r = indexedDB.open("nawah-unsent", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => { const c = r.result.transaction("files").objectStore("files").count(); c.onsuccess = () => { r.result.close(); ok(c.result) } } })',
      )
    const before = await copies()
    await net(app, { refuse: "Not now." })
    await app.read(
      `const c = document.createElement("canvas"); c.width = 60; c.height = 40; c.getContext("2d").fillRect(0, 0, 60, 40); c.toBlob((b) => { const d = new DataTransfer(); d.items.add(new File([b], "p.png", { type: "image/png" })); document.querySelector("${EDITOR}").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })) })`,
    )
    await until("the sheet", () => app.has("Add more"))
    await sleep(700)
    await app.read(
      '[...document.querySelectorAll("[data-surface] button")].findLast((e) => e.textContent === "Send").click()',
    )
    await comes(() => unsent(app), "failed")
    await comes(copies, before + 1)
    await reload(app)
    expect(await unsent(app)).toBe("failed")
    await comes(() => app.read<boolean>('return document.querySelector("[data-album] img")?.naturalWidth === 60'), true)
    await app.tap("Retry")
    await comes(() => app.has("Open photo 1 of 1"), true)
    await comes(copies, before)
  },
  LONG,
)
