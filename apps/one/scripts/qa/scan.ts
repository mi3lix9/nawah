// Opens every line of the inventory in every size and mode, checks it, and photographs it.
//
//   bun scan.ts --out <dir> [--area groups,feed] [--id regex] [--state regex] [--size 390,1440] [--mode light,ar] [--again]
//
// APP_URL is a served production build (default http://localhost:4470). Results go to <dir>/grid.jsonl, one line a cell
// as it is done, so a scan that stopped goes on; `--again` does its cells again (the last line of a cell counts).
// It never uses more than 6 tabs.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { launch, newTab, type Look, type Tab } from "./browser.ts"
import { howOf, type Line, lines } from "./inventory.ts"
import { HEIGHTS, LARGE, MODES } from "./sizes.ts"
import { axe, go, settle, until } from "./steps.ts"

const { values: o } = parseArgs({
  options: {
    out: { type: "string" }, area: { type: "string" }, id: { type: "string" }, state: { type: "string" },
    size: { type: "string" }, mode: { type: "string" }, again: { type: "boolean" }, tabs: { type: "string", default: "6" },
  },
}) // prettier-ignore
const out = o.out ?? "/tmp/nawah-qa"
const base = process.env["APP_URL"] ?? "http://localhost:4470"

export interface Cell {
  readonly id: string
  readonly state: string
  readonly size: string
  readonly mode: string
  readonly picture?: string
  /** Which build it was (BUILD: a commit). */
  readonly build?: string
  readonly na?: string
  /** What the script found; empty is good. */
  readonly found: Readonly<Record<string, ReadonlyArray<string>>>
  readonly seen: "script" | "sheet" | "full"
}
interface Job {
  readonly line: Line
  readonly state: string
  /** Dark is the light page with the system's theme changed, so the two share one opening. */
  readonly looks: ReadonlyArray<Look>
}
const keyOf = (c: { id: string; state: string; size: string; mode: string }) =>
  [c.id, c.state, c.size, c.mode].join(" ")
const OVER = ["sheet", "dialog", "menu", "popover", "viewer"]

type Found = Record<string, ReadonlyArray<string>>

/** Opens it once, and gives what it found in each of the looks. */
const look = async (
  tab: Tab,
  { line, state, looks }: Job,
  picture: (l: Look) => string,
): Promise<ReadonlyArray<Found>> => {
  const over = OVER.includes(line.kind)
  const all: Array<Found> = []
  let failed: string | null = null
  try {
    await go(tab, base, howOf(line, state), looks[0]!)
  } catch (e) {
    failed = String(e).slice(0, 300)
  }
  for (const l of looks) {
    if (l !== looks[0]) {
      await tab.media(l)
      await settle(tab, 5000)
    }
    // On a busy machine a page with reduced motion is drawn in parts at first.
    if (l.mode === "reduced") await Bun.sleep(300)
    await tab.shot(picture(l))
    const found: Found = {}
    all.push(found)
    if (failed) {
      found["open"] = [failed]
      continue
    }
    const at = await tab.run<{ over: boolean; inside: boolean; on: string }>(
      `(() => { const t = qa.top(); return { over: t !== null, inside: t?.contains(document.activeElement) ?? false, on: qa.describe(document.activeElement) } })()`,
    )
    if (over && !at.over) found["open"] = ["nothing is over the page"]
    if (over && at.over && !at.inside) found["focusIn"] = [at.on || "nowhere"]
    for (const check of ["small", "sideways", "cut"] as const) found[check] = await tab.run(`qa.${check}()`)
    found["axe"] = await axe(tab)
  }
  const closing: Found = {}
  if (over && !failed && !all[0]!["open"]) {
    const count = `document.querySelectorAll("[data-surface], [role=dialog], [role=menu]").length`
    const before = await tab.run<number>(count)
    const written = await tab.run<boolean>(`!!document.activeElement.value`)
    const closes = async () => {
      await tab.key("Escape")
      const gone = async () => (await tab.run<number>(count)) < before
      return until("it to close", gone, 2500).then(() => true, () => false) // prettier-ignore
    }
    // A search with words in it is cleared first.
    if (!(await closes()) && !(written && (await closes()))) closing["escape"] = ["it stays open"]
    else {
      const back = await tab.run<string | null>("qa.back()")
      if (back !== null) closing["focusBack"] = [back]
    }
  }
  // Chrome asks for it by itself, once: the icon's link is drawn with the app.
  closing["errors"] = tab.errors().filter((e) => !e.includes("/favicon.ico"))
  return all.map((f) => Object.fromEntries(Object.entries({ ...f, ...closing }).filter(([, x]) => x.length > 0)))
}

const pick = (list: string | undefined, all: ReadonlyArray<string>) => list?.split(",") ?? all
const grid = `${out}/grid.jsonl`
mkdirSync(`${out}/pictures`, { recursive: true })
const done = new Set(
  o.again || !existsSync(grid)
    ? []
    : readFileSync(grid, "utf8").split("\n").filter(Boolean).map((l) => keyOf(JSON.parse(l))),
) // prettier-ignore
const jobs: Array<Job> = []
for (const line of await lines()) {
  if (
    line.how === "" ||
    (o.area && !o.area.split(",").includes(line.area)) ||
    (o.id && !new RegExp(`^(${o.id})$`).test(line.id))
  )
    continue
  for (const state of line.states) {
    if (o.state && !new RegExp(`^(${o.state})$`).test(state)) continue
    for (const size of pick(o.size, Object.keys(HEIGHTS))) {
      const width = Number(size)
      const height = HEIGHTS[width] ?? 1024
      const modes = pick(o.mode, MODES).filter((mode) => {
        if (mode === LARGE.mode && !LARGE.widths.some((w) => w === width)) return false
        const cell = { id: line.id, state, size: `${width}x${height}`, mode }
        if (done.has(keyOf(cell))) return false
        if (!line.only || line.only.includes(width)) return true
        appendFileSync(grid, `${JSON.stringify({ ...cell, na: line.why, found: {}, seen: "script" })}\n`)
        return false
      })
      const looks = modes.map((mode) => ({ width, height, mode: mode as Look["mode"] }))
      const both = looks.filter((l) => l.mode === "light" || l.mode === "dark")
      if (both.length > 0) jobs.push({ line, state, looks: both })
      for (const l of looks) if (!both.includes(l)) jobs.push({ line, state, looks: [l] })
    }
  }
}

const browser = await launch()
const total = jobs.flatMap((j) => j.looks).length
const started = Date.now()
let bad = 0
let n = 0
const work = async () => {
  let tab = await newTab(browser)
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { line, state, looks } = job
    const picture = (l: Look) => `pictures/${line.id}/${state}-${l.width}-${l.mode}.png`
    const found = await look(tab, job, (l) => `${out}/${picture(l)}`).catch(async (e) => {
      // A tab that stopped answering takes nothing with it.
      await tab.close().catch(() => {})
      tab = await newTab(browser)
      return looks.map((): Found => ({ open: [String(e).slice(0, 300)] }))
    })
    for (const [i, l] of looks.entries()) {
      const build = process.env["BUILD"]
      const cell: Cell = {
        ...(build ? { build } : {}),
        id: line.id,
        state,
        size: `${l.width}x${l.height}`,
        mode: l.mode,
        picture: picture(l),
        found: found[i]!,
        seen: "script",
      }
      appendFileSync(grid, `${JSON.stringify(cell)}\n`)
      if (Object.keys(found[i]!).length > 0) bad++
      if (++n % 500 === 0)
        console.log(`${n}/${total}, ${bad} with something, ${Math.round((Date.now() - started) / 1000)} s`)
    }
  }
  await tab.close().catch(() => {})
}
await Promise.all(Array.from({ length: Math.min(6, Number(o.tabs)) }, work))
await browser.close()
console.log(`${n} cells in ${Math.round((Date.now() - started) / 1000)} s, ${bad} with something to look at`)
