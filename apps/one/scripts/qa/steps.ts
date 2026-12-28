// Opens a line of the inventory the way a person does. `how` is an address, then steps, split by " > ":
//   Label            press the control with that name (its start is enough); in Arabic its Arabic name
//   Label ?          only when what the next steps press isn't there yet (a menu that a wider window has open)
//   right Label      its context menu, by the right button
//   message words    the menu of the message with these words
//   hold Label       a finger on it that stays there; "hold Label = 400": for that many ms
//   lift             that finger off again
//   drag Label = 84  a finger that has dragged it that far sideways, and stays
//   hover Label      the pointer on it, for what shows only then
//   type Label = x   write x in that field ("type = x": in the one with the focus)
//   key Escape       a key
//   css .a [b]       press what a selector finds, for what has no name of its own ("css right .a": its context menu;
//                    "css .a :last": the last one)
//   scroll 600       the page, or the open sheet (its widest part), down by that much
//   seed name        make data that the fake doesn't start with (seeds.ts)
//   init name        what the browser answers, set before the app starts (seeds.ts)
//   wait 500         ms
import type { Look, Tab } from "./browser.ts"
import { SEEDS } from "./seeds.ts"
import { inArabic } from "./words.ts"

const PAGE = await Bun.file(new URL("page.js", import.meta.url)).text()
const AXE = await Bun.file(new URL(import.meta.resolve("axe-core/axe.min.js"))).text()

/** What the app keeps between visits, new for each cell: this language, and the theme of the system. */
const device = (look: Look, extra: string) => `
  // Every page opens at the same moment, so that two captures of the same thing are the same picture.
  {
    const Real = Date, ahead = Real.UTC(2026, 11, 27, 19, 10) - Real.now()
    globalThis.Date = class extends Real {
      constructor(...at) { at.length === 0 ? super(Real.now() + ahead) : super(...at) }
      static now() { return Real.now() + ahead }
    }
  }
  const kept = new Map(Object.entries(${JSON.stringify({ "nawah.locale": look.mode === "ar" ? "ar" : "en" })}))
  Object.defineProperty(window, "localStorage", { value: {
    getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k),
    clear: () => kept.clear(), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size },
  } })
  ${extra}
  ${PAGE}`

const PATIENCE = Number(process.env["PATIENCE"] ?? 6000)
export const until = async <A>(what: string, f: () => Promise<A>, ms = PATIENCE): Promise<NonNullable<A>> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(60)) {
    const got = await f().catch(() => null)
    if (got) return got
  }
  throw new Error(`waited for ${what}`)
}

/** Nothing on the page has moved for four drawn frames, and nothing there is still loading (for that it waits 1.5 s). */
export const settle = async (tab: Tab, ms = 4000) => {
  let last = ""
  let same = 0
  const started = Date.now()
  while (Date.now() - started < ms && same < 3) {
    const { now, loading } = await tab.run<{ now: string; loading: boolean }>("qa.frame()")
    same = now === last && !(loading && Date.now() - started < 1500) ? same + 1 : 0
    last = now
  }
}

const parse = (step: string) => {
  const [, verb, rest] = /^(message|right|hover|hold|drag|type|key|css|scroll|seed|wait) (.*)$/.exec(step) ?? [
    null,
    "press",
    step,
  ]
  return { verb: verb!, rest: rest! }
}

/** Opens `how`. */
export const go = async (tab: Tab, base: string, how: string, look: Look): Promise<void> => {
  const [address, ...steps] = how.split(" > ")
  const init = steps.filter((s) => s.startsWith("init ")).map((s) => SEEDS[s.slice(5)] ?? "")
  await tab.open(`${base}${address}${address!.includes("?") ? "&" : "?"}fake=1`, look, device(look, init.join(";")))
  await until(
    "the app",
    () => tab.run(`document.querySelector("[data-pane=list], main h1, [role=alert], main button") !== null`),
    15_000,
  )
  if (look.mode === "large") await tab.run(`document.documentElement.style.fontSize = "32px"`)
  await settle(tab)
  const named = (label: string) => `qa.find(${JSON.stringify(look.mode === "ar" ? inArabic(label) : [label])})`
  const press = async (what: string, button: "left" | "right" = "left") => {
    let last = ""
    const at = await until(what.slice(0, 80), async () => {
      const now = await tab.run<{ x: number; y: number } | null>(
        `(() => { const e = ${what}; const p = qa.spot(e); qa.next = e; return p })()`,
      )
      const still = JSON.stringify(now) === last
      last = JSON.stringify(now)
      return still ? now : null
    })
    await tab.run("qa.pressed.push(qa.next)")
    await tab.click(at.x, at.y, button)
  }
  const selector = (css: string) => `qa.first(${JSON.stringify(css)})`
  for (const [i, wanted] of steps.entries()) {
    if (wanted.startsWith("init ")) continue
    const step = wanted.replace(/ \?$/, "")
    if (step !== wanted) {
      // Up to the first step that isn't optional: is one of their controls there already?
      const rest = steps.slice(i + 1)
      const next = rest.slice(0, rest.findIndex((x) => !x.endsWith(" ?")) + 1).map((x) => x.replace(/ \?$/, ""))
      const there = next.map((x) =>
        x.startsWith("css ") ? selector(x.replace(/^css (right )?/, "")) : named(x.replace(/^right /, "")),
      )
      if (await tab.run(`[${there.join(", ")}].some(Boolean)`)) continue
    }
    const { verb, rest } = parse(step)
    if (step === "lift") {
      await tab.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      continue
    }
    if (verb === "press") await press(named(rest))
    else if (verb === "message") await press(`qa.message(${JSON.stringify(rest)})`, "right")
    else if (verb === "right") await press(named(rest), "right")
    else if (verb === "css" && rest.startsWith("right ")) await press(selector(rest.slice(6)), "right")
    else if (verb === "css") await press(selector(rest))
    else if (verb === "hover") {
      const at = await until(rest, () => tab.run<{ x: number; y: number } | null>(`qa.spot(${named(rest)})`))
      await tab.hover(at.x, at.y)
    } else if (verb === "hold" || verb === "drag") {
      const [label, by] = rest.split(" = ")
      const at = await until(rest, () =>
        tab.run<{ x: number; y: number } | null>(
          `qa.spot(${label!.startsWith("css ") ? selector(label!.slice(4)) : named(label!)})`,
        ),
      )
      const touch = (type: string, x: number) =>
        tab.cdp("Input.dispatchTouchEvent", { type, touchPoints: [{ x, y: at.y }] })
      await tab.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 })
      await touch("touchStart", at.x)
      if (verb === "hold" && by) {
        await Bun.sleep(Number(by))
        await tab.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      }
      for (let i = 1; verb === "drag" && i <= 8; i++) {
        await Bun.sleep(16)
        await touch("touchMove", at.x + (Number(by) * i) / 8)
      }
    } else if (verb === "key") await tab.key(rest)
    else if (verb === "wait") await Bun.sleep(Number(rest))
    else if (verb === "seed") {
      if (!SEEDS[rest]) throw new Error(`no seed ${rest}`)
      await until("the fake", () => tab.run("!!window.nawahFake"))
      await tab.run(`(async () => { const db = window.nawahFake; ${SEEDS[rest]} })()`)
    } else if (verb === "scroll")
      await tab.run(
        `[...(qa.top() ?? document.querySelector("[data-pane=main]") ?? document).querySelectorAll("*")].filter((e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY) && qa.seen(e)).sort((a, b) => b.clientWidth - a.clientWidth)[0]?.scrollTo(0, ${Number(rest)})`,
      )
    else if (verb === "type") {
      const [label, words] = rest.split(/ ?= ?/, 2)
      // "notif | إشعار": what to type in English, and in Arabic.
      const [text, arabic] = (words ?? "").split(" | ")
      if (label) await press(named(label))
      await tab.run(`document.activeElement.select?.()`)
      await tab.type((look.mode === "ar" && arabic) || (text ?? ""))
      if (!text) await tab.key("Backspace")
    }
    await settle(tab, 2500)
  }
}

export const axe = async (tab: Tab): Promise<ReadonlyArray<string>> => {
  if (!(await tab.run<boolean>("!!window.axe"))) await tab.run(`${AXE};0`)
  return tab.run("qa.axe()")
}
