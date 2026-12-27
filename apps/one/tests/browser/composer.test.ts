import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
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

/** Sends three photos in one message. */
const album = async (app: App) => {
  await app.read(
    `const c = document.createElement("canvas"); c.width = 60; c.height = 40; c.getContext("2d").fillRect(0, 0, 60, 40); c.toBlob((b) => { const d = new DataTransfer(); for (let i = 0; i < 3; i++) d.items.add(new File([b], "p" + i + ".png", { type: "image/png" })); document.querySelector("${EDITOR}").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })) })`,
  )
  await until("the sheet", () => app.has("Add more"))
  await sleep(700)
  await app.read(
    '[...document.querySelectorAll("[data-surface] button")].findLast((e) => e.textContent === "Send").click()',
  )
}
/** Which photo is open: "2 / 3". */
const viewed = (app: App) =>
  app.read<string>('return document.querySelector("[data-surface=viewer] [role=status]")?.textContent ?? "closed"')
/** The buttons of what is open that the notice lies over, or that lie over the notice. */
const underNotice = (app: App) =>
  app.read<string>(`
    const pill = document.querySelector("[data-notice]"), top = [...document.querySelectorAll("[data-surface]")].at(-1)
    if (!pill || !top) return pill ? "nothing open" : "no notice"
    const p = box(pill), out = []
    if (p.x < 0 || p.y < 0 || p.x + p.w > innerWidth || p.y + p.h > innerHeight) out.push("off the screen")
    for (const b of top.querySelectorAll("button:not(.sr-only), input, [contenteditable]")) {
      if (pill.contains(b) || !seen(b)) continue
      const r = box(b)
      if (r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h) out.push(b.ariaLabel ?? b.textContent)
    }
    const c = box(pill.querySelector("button"))
    if (!pill.contains(document.elementFromPoint(c.x + c.w / 2, c.y + c.h / 2))) out.push("its own button is covered")
    return out.join(", ")
  `)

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
    // The tallest any of them is drawn, from the press on: on its way a long one is folded like the one that is sent, or the
    // chat jumps by pages and back.
    await app.read(`
      window.tallest = 0
      const step = () => {
        for (const e of document.querySelectorAll("[data-pane=main] [data-bubble]")) tallest = Math.max(tallest, e.getBoundingClientRect().height)
        requestAnimationFrame(step)
      }
      step()`)
    await app.tap("Send as two")
    await comes(() => draft(app), "")
    await comes(() => bubbles(app, "first word"), 1)
    await comes(() => bubbles(app, "word last"), 1)
    expect(await app.read<number>("return tallest")).toBeLessThan(500)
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
    await album(app)
    await app.tap("Open photo 1 of 3")
    const where = () => viewed(app)
    await comes(where, "1 / 3")
    await sleep(700)
    await app.drag([320, 400], -220)
    await comes(where, "2 / 3")
    await app.tap("Delete")
    await sleep(500)
    await app.read(
      '[...document.querySelectorAll("[role=alertdialog] button")].find((e) => e.textContent === "Only this photo").click()',
    )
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
  "a photo pulled a little, held still and let go stays open",
  async () => {
    const app = await chat()
    await album(app)
    await app.tap("Open photo 1 of 3")
    await comes(() => viewed(app), "1 / 3")
    await sleep(700)
    // Every event says when it happened, so the finger is as fast on a busy machine as on an idle one.
    const drag = async (dx: number, dy: number, rest: boolean) => {
      const press = Date.now()
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", ms: number, far = 0) =>
        app.view.cdp("Input.dispatchTouchEvent", {
          type,
          timestamp: (press + ms) / 1000,
          touchPoints: type === "touchEnd" ? [] : [{ x: 195 + dx * far, y: 400 + dy * far }],
        })
      await touch("touchStart", 0)
      // 1000 px/s, under a quarter of the way across.
      for (let ms = 8; ms <= 80; ms += 8) await touch("touchMove", ms, ms)
      // It rests, and twitches as it lifts.
      if (rest) await touch("touchMove", 380, 84)
      await touch("touchEnd", rest ? 382 : 82)
      await sleep(700)
    }
    await drag(0, 1, true)
    expect(await viewed(app)).toBe("1 / 3")
    await drag(-1, 0, true)
    expect(await viewed(app)).toBe("1 / 3")
    // The same without the rest is a flick.
    await drag(-1, 0, false)
    expect(await viewed(app)).toBe("2 / 3")
    await drag(0, 1, false)
    expect(await viewed(app)).toBe("closed")
  },
  LONG,
)

test(
  "a chat's shared photos open in the same viewer, and one deleted there leaves the list",
  async () => {
    const app = await chat(1440, 900)
    await album(app)
    await app.tap("Open photo 1 of 3")
    await comes(() => viewed(app), "1 / 3")
    await app.key("Escape")
    await comes(() => viewed(app), "closed")
    await app.view.evaluate(
      'void (history.pushState(null, "", location.pathname + "?side=media&fake=1"), dispatchEvent(new PopStateEvent("popstate")))',
    )
    const tiles = () =>
      app.read<number>(
        'return pane("side")?.querySelectorAll("button.aspect-square, .aspect-square button").length ?? 0',
      )
    await until("the shared photos", async () => (await tiles()) >= 3)
    const before = await tiles()
    await sleep(700)
    await app.read('pane("side").querySelectorAll("button.aspect-square, .aspect-square button")[0].click()')
    await comes(() => viewed(app), `1 / ${before}`)
    await sleep(500)
    await app.tap("Delete")
    await sleep(500)
    await app.read(
      '[...document.querySelectorAll("[role=alertdialog] button")].find((e) => e.textContent === "Only this photo").click()',
    )
    await comes(() => viewed(app), `1 / ${before - 1}`)
    await app.key("Escape")
    await comes(() => viewed(app), "closed")
    await comes(tiles, before - 1)
  },
  LONG,
)

for (const [width, tall] of [
  [320, 640],
  [390, 844],
  [844, 390],
  [1440, 900],
] as const)
  test(
    `${width} × ${tall}: a notice covers no button of an open photo or of the Add sheet`,
    async () => {
      const app = await chat(width, tall)
      await album(app)
      await app.tap("Open photo 1 of 3")
      await comes(() => viewed(app), "1 / 3")
      await app.read('nawahFake.trouble.fail.add("messages.deleteItem")')
      await app.tap("Delete")
      await sleep(500)
      await app.read(
        '[...document.querySelectorAll("[role=alertdialog] button")].find((e) => e.textContent === "Only this photo").click()',
      )
      await until("the notice", () => app.read<boolean>('return document.querySelector("[data-notice]") !== null'))
      await sleep(700)
      expect(await underNotice(app)).toBe("")
      await app.key("Escape")
      await comes(() => viewed(app), "closed")
      await app.tap("Add photos, files and more")
      await sleep(900)
      expect(await underNotice(app)).toBe("")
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

test(
  "a long text that comes at once, typed or pasted, leaves the caret in sight",
  async () => {
    const words = `Hello there, ${"this is a longer text that goes on ".repeat(3)}so that it grows`
    for (const pasted of [false, true]) {
      const app = await chat(844, 390)
      if (pasted)
        await app.read(
          `const d = new DataTransfer(); d.setData("text/plain", ${JSON.stringify(words)}); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true`,
        )
      else await type(app, words)
      await sleep(500)
      const below = await app.read<number>(
        "return getSelection().getRangeAt(0).getBoundingClientRect().bottom - document.activeElement.getBoundingClientRect().bottom",
      )
      expect(below).toBeLessThanOrEqual(1)
    }
  },
  LONG,
)

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const)
  test(`${width}: Escape closes the emoji panel from its category tabs too, and the focus is on its button`, async () => {
    const app = await open("/g/g_family", width, height)
    await app.tap("Emoji and stickers")
    await until("the panel", () => app.read<boolean>('return document.querySelector("[role=gridcell]") !== null'))
    await sleep(600)
    await app.read('named("Animals & nature").focus()')
    await sleep(400)
    await app.key("Escape")
    await comes(() => app.read<boolean>('return document.querySelector("[role=gridcell]") === null'), true)
    await comes(() => app.read<string>("return document.activeElement.ariaLabel"), "Emoji and stickers")
  }, 90_000)

test("an @word that names nobody isn't drawn as a mention; a name is", async () => {
  const app = await open("/g/g_team", 390, 844)
  await app.tap("general")
  await sleep(900)
  await app.read('pane("main").querySelector("[role=textbox]").focus()')
  await app.type("hello @zzzz and @hussein")
  const marked = () =>
    app.read<string>(
      'return [...pane("main").querySelectorAll("[role=textbox] .md-mention")].map((e) => e.textContent + (getComputedStyle(e).backgroundColor === "rgba(0, 0, 0, 0)" ? " plain" : " mention")).join()',
    )
  await comes(marked, "@zzzz plain,@hussein mention")
}, 90_000)

test("a long draft shows nothing of the line above its first one in the padding", async () => {
  const app = await open("/g/g_family", 390, 844)
  await until("the box", () => app.read<boolean>('return pane("main")?.querySelector("[role=textbox]") != null'))
  await app.read('document.querySelector("[data-pane=main] [role=textbox]").focus()')
  await app.type("one two three four five six seven eight nine ten ".repeat(6))
  await comes(
    () =>
      app.read<boolean>(
        'return getComputedStyle(pane("main").querySelector("[role=textbox]")).maskImage.includes("10px")',
      ),
    true,
  )
}, 90_000)

test(
  "in a low window the first stickers can be seen",
  async () => {
    const app = await chat(844, 390)
    await app.tap("Emoji and stickers")
    await sleep(500)
    await app.tap("Stickers")
    await sleep(700)
    // How much of the first sticker is over the bar with the packs.
    const seen = await app.read<number>(
      'const tab = document.querySelector("[data-stickers-tab]"), bar = tab.lastElementChild.getBoundingClientRect(), s = [...tab.querySelectorAll("button")].find((e) => Math.round(e.getBoundingClientRect().height) > 60).getBoundingClientRect(); return (bar.top - s.top) / s.height',
    )
    expect(seen).toBeGreaterThan(0.6)
  },
  LONG,
)
