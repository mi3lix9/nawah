// One headless Chrome and its tabs, over the DevTools protocol.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

type Json = Record<string, unknown>
export interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}
export interface Look {
  readonly width: number
  readonly height: number
  readonly mode: "light" | "dark" | "ar" | "reduced" | "large"
}

/** A mouse that hovers: headless Chrome has none. */
const MOUSE = "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4"
const AWAKE = [
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  "--disable-background-timer-throttling",
]

export const launch = async () => {
  const dir = mkdtempSync(join(tmpdir(), "nawah-qa-"))
  const flags = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run"]
  const p = Bun.spawn(["google-chrome", ...flags, "--hide-scrollbars", MOUSE, ...AWAKE, "about:blank"], {
    stderr: "pipe",
    stdout: "ignore",
  })
  let said = ""
  const reader = p.stderr.getReader()
  while (!/ws:\/\/\S+/.test(said)) said += new TextDecoder().decode((await reader.read()).value)
  void (async () => {
    while (!(await reader.read()).done);
  })()
  const ws = new WebSocket(/ws:\/\/\S+/.exec(said)![0])
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const waiting = new Map<number, { ok: (v: Json) => void; no: (e: Error) => void }>()
  const listeners = new Map<string, (method: string, params: Json) => void>()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data as string)
    if (!m.id) return listeners.get(m.sessionId)?.(m.method, m.params)
    const w = waiting.get(m.id)
    waiting.delete(m.id)
    if (m.error) w?.no(new Error(m.error.message))
    else w?.ok(m.result)
  }
  const send = (method: string, params: Json = {}, sessionId?: string) =>
    new Promise<any>((ok, no) => {
      const n = ++id
      const late = setTimeout(() => waiting.delete(n) && no(new Error(`${method}: no answer in 20 s`)), 20_000)
      waiting.set(n, { ok: (v) => (clearTimeout(late), ok(v)), no: (e) => (clearTimeout(late), no(e)) })
      ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  const close = async () => {
    p.kill()
    await p.exited
    rmSync(dir, { recursive: true, force: true })
  }
  // Stopped halfway, it leaves no Chrome behind.
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => void close().then(() => process.exit(1)))
  return { send, listeners, close }
}
export type Browser = Awaited<ReturnType<typeof launch>>

const VK: Record<string, number> = {
  Enter: 13, Escape: 27, Tab: 9, " ": 32, Backspace: 8, Home: 36, End: 35, Delete: 46,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
} // prettier-ignore

export const newTab = async (b: Browser) => {
  // A window of its own: Chrome hardly draws a tab behind another.
  const { browserContextId } = await b.send("Target.createBrowserContext")
  const { targetId } = await b.send("Target.createTarget", { url: "about:blank", browserContextId, newWindow: true })
  const { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true })
  const cdp = (m: string, p: Json = {}) => b.send(m, p, sessionId)
  let errors: Array<string> = []
  b.listeners.set(sessionId, (method, p: any) => {
    // "Leave this page?", or an alert: it stops the tab until it is answered.
    if (method === "Page.javascriptDialogOpening") {
      if (p.type !== "beforeunload") errors.push(`${p.type}: ${p.message}`)
      void cdp("Page.handleJavaScriptDialog", { accept: true })
    }
    if (method === "Runtime.exceptionThrown")
      errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)
    if (method === "Runtime.consoleAPICalled" && p.type === "error")
      errors.push(p.args.map((a: any) => a.value ?? a.description).join(" "))
    if (method === "Log.entryAdded" && p.entry.level === "error") errors.push(`${p.entry.text} ${p.entry.url ?? ""}`)
  })
  for (const domain of ["Page", "Runtime", "Log"]) await cdp(`${domain}.enable`)
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true })
  let script: string | null = null

  const run = async <A>(expression: string): Promise<A> => {
    const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value as A
  }
  const mouse = (type: string, x: number, y: number, button: string) =>
    cdp("Input.dispatchMouseEvent", { type, x, y, button, buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 })
  const media = (look: Look) =>
    cdp("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-color-scheme", value: look.mode === "dark" ? "dark" : "light" },
        { name: "prefers-reduced-motion", value: look.mode === "reduced" ? "reduce" : "no-preference" },
      ],
    })
  return {
    cdp,
    run,
    media,
    /** What the page said went wrong since the last `open`. */
    errors: () => [...new Set(errors)].map((e) => e.slice(0, 400)),
    /** A new device (nothing kept) at `url`; `init` runs before the app. */
    open: async (url: string, look: Look, init: string) => {
      await cdp("Page.navigate", { url: "about:blank" })
      if (script) await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: script })
      script = (await cdp("Page.addScriptToEvaluateOnNewDocument", { source: init })).identifier
      await cdp("Emulation.setDeviceMetricsOverride", {
        width: look.width, height: look.height, deviceScaleFactor: 1, mobile: false,
      }) // prettier-ignore
      await media(look)
      // The pointer of the last page would still hover here.
      await mouse("mouseMoved", 0, 0, "none")
      errors = []
      await cdp("Page.navigate", { url })
    },
    hover: (x: number, y: number) => mouse("mouseMoved", x, y, "none"),
    click: async (x: number, y: number, button: "left" | "right" = "left") => {
      await mouse("mouseMoved", x, y, "none")
      await mouse("mousePressed", x, y, button)
      await mouse("mouseReleased", x, y, button)
    },
    key: async (key: string, shift = false) => {
      const text = key === "Enter" ? "\r" : key.length === 1 ? key : undefined
      const it = {
        key,
        code: key === " " ? "Space" : key,
        windowsVirtualKeyCode: VK[key] ?? key.toUpperCase().charCodeAt(0),
      }
      const modifiers = shift ? 8 : 0
      await cdp("Input.dispatchKeyEvent", {
        type: text ? "keyDown" : "rawKeyDown",
        ...it,
        modifiers,
        ...(text ? { text } : {}),
      })
      await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...it, modifiers })
    },
    type: (text: string) => cdp("Input.insertText", { text }),
    shot: async (file: string) => {
      const { data } = await cdp("Page.captureScreenshot", { format: "png" })
      await Bun.write(file, Buffer.from(data, "base64"))
    },
    close: () => b.send("Target.disposeBrowserContext", { browserContextId }),
  }
}
export type Tab = Awaited<ReturnType<typeof newTab>>
