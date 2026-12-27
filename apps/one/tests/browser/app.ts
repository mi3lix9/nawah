// The production build in a headless Chrome, for what One's own locators can't do: resizing the window in the middle of
// a slide, the mouse, keys. `bun test tests/browser`.
import { expect, test as bunTest } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dir, "../..")
const run = (...args: ReadonlyArray<string>) =>
  Bun.spawn(["one", ...args], { cwd: root, stdout: "ignore", stderr: "inherit" })

const freePort = () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() })
  const { port } = probe
  void probe.stop(true)
  return port
}
const serve = async () => {
  // A build that is served already, to run the tests again and again.
  const given = process.env["APP_URL"]
  if (given) return { url: given, stop: () => {} }
  const out = mkdtempSync(join(tmpdir(), "nawah-shell-"))
  const url = `http://localhost:${freePort()}`
  if ((await run("build", "--outdir", out).exited) !== 0) throw new Error("one build failed")
  const server = run("serve", "--outdir", out, "--port", new URL(url).port)
  const stop = () => {
    server.kill()
    rmSync(out, { recursive: true, force: true })
  }
  return { url, stop }
}
let served: ReturnType<typeof serve> | null = null
/** After a file's tests: the next file starts its own. */
export const stop = async () => {
  ;(await served)?.stop()
  served = null
}

/** What a test opened, to close when it is over: a page is 200 MB, and a run opens more than a hundred. */
const opened = new AsyncLocalStorage<Array<{ close: () => void }>>()

/** Bun's `test`, which closes the pages it opened. */
export const test = (name: string, body: () => Promise<unknown>, timeout?: number) =>
  bunTest(
    name,
    () => {
      const mine: Array<{ close: () => void }> = []
      return opened.run(mine, body).finally(() => mine.forEach((v) => v.close()))
    },
    timeout,
  )

export const sleep = (ms: number) => Bun.sleep(ms)
/** Long enough for a pane to slide and its page to be drawn. */
export const SLIDE = 900

/** How long a step may take. Only what fails waits this long; a busy machine needs it. */
const PATIENCE = 25_000

/** Waits until `f` gives something; fails with `what` after 25 s. */
export const until = async <A>(what: string, f: () => Promise<A>): Promise<NonNullable<A>> => {
  for (const end = Date.now() + PATIENCE; Date.now() < end; await sleep(40)) {
    const got = await f().catch(() => null)
    if (got) return got
  }
  throw new Error(`waited 25 s for ${what}`)
}

/** Expects `f` to give this, waiting for it while something still moves or draws. */
export const comes = async <A extends string | number | boolean>(f: () => Promise<A>, value: A) => {
  await until("a value", async () => (await f()) === value).catch(() => null)
  expect(await f()).toBe(value)
}

/** What the tests read in the page: the visible things by name, and the panes. */
const HELPERS = `
  const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest("[inert]")
  // With or without what is hidden from a screen reader: a photo's initials, a Room's icon.
  const said = (e) => { const c = e.cloneNode(true); c.querySelectorAll("[aria-hidden=true]").forEach((x) => x.remove()); return c.textContent }
  const named = (name) => [...document.querySelectorAll("a, button, [role]:not([role=list], [role=listitem], [role=group]:not([aria-label]))")].find((e) => seen(e) && [e.getAttribute("aria-label") ?? said(e), e.getAttribute("aria-label") ?? e.textContent].some((x) => x.startsWith(name)))
  const pane = (id) => document.querySelector('[data-pane="' + id + '"]')
  const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }
`

/** Every page starts as on a new device, or with `kept` on it, and keeps what it saves to itself, also over a reload. */
const ownStorage = (kept: Readonly<Record<string, string>>) => `
  if (sessionStorage.getItem("started") === null)
    for (const [k, v] of Object.entries({ started: "1", ...${JSON.stringify(kept)} })) sessionStorage.setItem(k, v)
  Object.defineProperty(window, "localStorage", { value: sessionStorage })
  // Its databases too: a page that opens clears away the kept photos that none of its own messages has.
  const own = sessionStorage.getItem("own") ?? crypto.randomUUID()
  sessionStorage.setItem("own", own)
  const openDb = indexedDB.open.bind(indexedDB)
  indexedDB.open = (name, version) => openDb(name + "-" + own, version)
`

/** With `device`, what this device has kept: the app then talks to a real server, and there is none at this address. */
export const open = async (
  path: string,
  width: number,
  height: number,
  device?: (server: string) => Readonly<Record<string, string>>,
  /** What this device has kept, with the demo's data (its language). */
  kept: Readonly<Record<string, string>> = {},
) => {
  const { url } = await (served ??= serve())
  const view = new Bun.WebView({ backend: "chrome", width, height })
  opened.getStore()?.push(view)
  const resize = (w: number, h: number) =>
    view.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  const read = <A>(body: string): Promise<A> => view.evaluate(`(() => { ${HELPERS} ${body} })()`) as Promise<A>
  /** 1 once the page has drawn, 0 when it doesn't get to it. */
  const frame = () =>
    Promise.race([
      view.evaluate("new Promise((r) => requestAnimationFrame(() => r(1)))") as Promise<number>,
      sleep(1000).then(() => 0),
    ])
  const mouse = (type: string, x: number, y: number) =>
    view.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 })
  const app = {
    view,
    read,
    resize,
    /** Presses what has this name, as soon as it stands still where a press reaches it (a sheet waits below the window
     *  for a moment before it slides in). */
    tap: async (name: string) => {
      let last = ""
      let calm = 0
      const at = await until(name, async () => {
        const now = await read<{ x: number; y: number; w: number; h: number } | null>(
          `const e = named(${JSON.stringify(name)}); e?.scrollIntoView({ block: "nearest" }); if (!e) return null; const r = box(e); return e.contains(document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2)) ? r : null`,
        )
        // On a stalled page a sheet that is about to slide stands as still as one that has arrived: frames must pass too.
        calm = JSON.stringify(now) === last ? calm + (await frame()) : 0
        last = JSON.stringify(now)
        return now && calm >= 3 ? now : null
      })
      await mouse("mousePressed", at.x + at.w / 2, at.y + at.h / 2)
      await mouse("mouseReleased", at.x + at.w / 2, at.y + at.h / 2)
    },
    /** Picks what starts with this in the open menu ("More" is also the start of "More reactions"). */
    pick: async (name: string) => {
      await until(name, () =>
        read<boolean>(
          `const i = [...document.querySelectorAll("[role^=menuitem]")].find((e) => seen(e) && e.textContent.startsWith(${JSON.stringify(name)})); i?.click(); return i !== undefined`,
        ),
      )
      await sleep(400)
    },
    drag: async (from: readonly [number, number], by: number) => {
      const [x, y] = from
      await mouse("mousePressed", x, y)
      for (let i = 1; i <= 6; i++) {
        await mouse("mouseMoved", x + (by * i) / 6, y)
        await sleep(16)
      }
      await mouse("mouseReleased", x + by, y)
      await sleep(150)
    },
    key: async (key: string) => {
      await view.press(key as never)
      await sleep(60)
    },
    /** Types into what has the focus. */
    type: async (text: string) => {
      await view.cdp("Input.insertText", { text })
      await sleep(30)
    },
    has: (name: string) => read<boolean>(`return named(${JSON.stringify(name)}) !== undefined`),
    box: (id: string) => read<{ x: number; y: number; w: number; h: number }>(`return box(pane("${id}"))`),
    path: () => read<string>("return location.pathname + location.search"),
  }
  await view.navigate("about:blank")
  await resize(width, height)
  // Several run side by side: each page behaves as the one in front.
  await view.cdp("Emulation.setFocusEmulationEnabled", { enabled: true })
  await until("the server", async () => (await fetch(url)).ok)
  await view.cdp("Page.addScriptToEvaluateOnNewDocument", { source: ownStorage(device?.(url) ?? kept) })
  await view.navigate(device ? `${url}${path}` : `${url}${path}${path.includes("?") ? "&" : "?"}fake=1`)
  await until("the app", () =>
    read<boolean>('return document.querySelector("[data-pane=list], main h1, [role=alert]") !== null'),
  )
  // One's recognizer of gestures comes in a file of its own, and a finger before that is lost. A page without any has none.
  for (const end = Date.now() + 1500; Date.now() < end; await sleep(40))
    if (
      await read<boolean>(
        'return performance.getEntriesByType("resource").some((r) => r.name.includes("gestures") && r.responseEnd > 0)',
      )
    )
      break
  return app
}
