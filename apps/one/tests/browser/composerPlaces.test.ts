// What is under way when I go somewhere else: a recording, a place being looked up, photos being chosen. None of it may
// end in the conversation I went to.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

/** A microphone that hums and counts how often it is open, and a position that takes its time. */
const DEVICES = `
  globalThis.__open = 0
  navigator.permissions.query = async () => ({ state: "granted" })
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(), o = c.createOscillator(), d = c.createMediaStreamDestination()
    o.connect(d); o.start()
    for (const t of d.stream.getTracks()) { __open++; const stop = t.stop.bind(t); let on = true; t.stop = () => { if (on) __open--; on = false; stop() } }
    return d.stream
  }
  navigator.geolocation.getCurrentPosition = (ok) => void setTimeout(() => ok({ coords: { latitude: 24.7, longitude: 46.6, accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() }), 1500)
`
const start = async (chat: string) => {
  const app = await open("/", 1440, 900)
  await app.read(DEVICES)
  await app.tap(chat)
  await until("the composer", () => app.read<boolean>('return document.querySelector("[data-composer]") !== null'))
  await sleep(900)
  return app
}
const voices = (app: App) =>
  app.read<number>(
    'return [...document.querySelectorAll("[role=group][aria-label]")].filter((e) => e.getAttribute("aria-label").startsWith("Voice")).length',
  )
const microphones = (app: App) => app.read<number>("return globalThis.__open")
/** Presses something in the composer of a pane. */
const press = (app: App, pane: string, name: string) =>
  app.read<boolean>(
    `const e = [...pane("${pane}").querySelectorAll("[data-composer] button")].find((e) => e.getAttribute("aria-label") === "${name}"); e?.click(); return e !== undefined`,
  )
const has = (app: App, pane: string, name: string) =>
  app.read<boolean>(
    `return [...pane("${pane}").querySelectorAll("[data-composer] button")].some((e) => e.getAttribute("aria-label") === "${name}")`,
  )
/** Opens a Thread of the Bot from its list beside the chat, also from under a sheet. */
const thread = async (app: App, name: string) => {
  if (!(await app.read<boolean>('return location.search.includes("side=threads")'))) {
    await app.tap("All Threads")
    await sleep(700)
  }
  await app.read(
    `[...pane("side").querySelectorAll("button")].find((e) => e.textContent.startsWith("${name}")).click()`,
  )
  await sleep(700)
}

test(
  "a recording belongs to the Thread it was started in",
  async () => {
    const app = await start("Atlas")
    await thread(app, "Check-in")
    await press(app, "main", "Record a voice message")
    await sleep(1600)
    await thread(app, "Morning briefing")
    // Here there is nothing under way, and the microphone is off.
    await comes(() => has(app, "main", "Record a voice message"), true)
    await comes(() => microphones(app), 0)
    expect(await voices(app)).toBe(0)
    // It waits where it was made.
    await thread(app, "Check-in")
    await comes(() => has(app, "main", "Discard recording"), true)
    await press(app, "main", "Send")
    await comes(() => voices(app), 1)
    await thread(app, "Morning briefing")
    expect(await voices(app)).toBe(0)
  },
  LONG,
)

test(
  "a second recording ends the first, which is kept, and the microphone is let go of",
  async () => {
    const app = await start("Nawah Team")
    await until("a Thread", () => app.read<boolean>('return named("1 reply") !== undefined'))
    await press(app, "main", "Record a voice message")
    await sleep(1500)
    await app.read('named("1 reply").click()')
    await until("its composer", () => has(app, "side", "Record a voice message"))
    await press(app, "side", "Record a voice message")
    await sleep(1500)
    expect(await microphones(app)).toBe(1)
    expect(await has(app, "side", "Pause")).toBe(true)
    expect(await has(app, "main", "Pause")).toBe(false)
    expect(await has(app, "main", "Discard recording")).toBe(true)
    await press(app, "side", "Discard recording")
    await comes(() => microphones(app), 0)
    await press(app, "main", "Send")
    await comes(() => voices(app), 1)
  },
  LONG,
)

test(
  "a place found after its sheet was closed is not sent",
  async () => {
    const app = await start("Hussein Al-Hakim")
    await app.tap("Add photos, files and more")
    await app.tap("Location")
    await app.tap("Send where I am now")
    await sleep(200)
    await app.key("Escape")
    await sleep(4000)
    expect(await app.has("Open in Maps")).toBe(false)
    // Left open, it goes.
    await app.tap("Add photos, files and more")
    await app.tap("Location")
    await app.tap("Send where I am now")
    await until("the place", () => app.has("Open in Maps"))
  },
  LONG,
)

test(
  "files being chosen stay with the Thread they were chosen in",
  async () => {
    const app = await start("Atlas")
    await thread(app, "Check-in")
    await app.read(
      'const d = new DataTransfer(); d.items.add(new File(["x"], "notes.pdf", { type: "application/pdf" })); document.querySelector("[data-composer] [data-editor]").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }))',
    )
    const sheets = () => app.read<number>('return document.querySelectorAll("[data-surface]").length')
    await comes(sheets, 1)
    await sleep(600)
    await thread(app, "Morning briefing")
    await comes(sheets, 0)
    await thread(app, "Check-in")
    await comes(sheets, 1)
    await sleep(600)
    await app.read(
      '[...document.querySelectorAll("[data-surface] button")].findLast((e) => e.textContent === "Send").click()',
    )
    const there = () =>
      app.read<boolean>(
        'return [...document.querySelectorAll("[data-bubble]")].some((e) => e.textContent.includes("notes.pdf"))',
      )
    await comes(there, true)
    await thread(app, "Morning briefing")
    await comes(there, false)
  },
  LONG,
)

test(
  "started from the keyboard, a recording leaves the keyboard on Send",
  async () => {
    const app = await start("Hussein Al-Hakim")
    await app.read('named("Record a voice message").focus()')
    await app.key("Enter")
    await comes(
      () =>
        app.read<string>('return document.activeElement.getAttribute("aria-label") ?? document.activeElement.tagName'),
      "Send",
    )
    await sleep(1300)
    await app.key("Enter")
    await comes(() => voices(app), 1)
  },
  LONG,
)

test(
  "what another tab wrote or took back shows here",
  async () => {
    const app = await start("Hussein Al-Hakim")
    await app.view.cdp("Input.insertText", { text: "from here" })
    await sleep(500)
    const change = (f: string) =>
      app.read(
        `const key = Object.keys(sessionStorage).find((k) => k.startsWith("nawah.unsent.")); const kept = JSON.parse(sessionStorage.getItem(key)); (${f})(kept); const newValue = JSON.stringify(kept); sessionStorage.setItem(key, newValue); dispatchEvent(new StorageEvent("storage", { key, newValue }))`,
      )
    const text = () => app.read<string>('return document.querySelector("[data-composer] [data-editor]").textContent')
    await change('(k) => { for (const id in k.drafts) k.drafts[id] = "from there" }')
    await comes(text, "from there")
  },
  LONG,
)
