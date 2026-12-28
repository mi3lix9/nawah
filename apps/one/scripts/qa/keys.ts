// Each core task with the keyboard alone, at one pane and at three: `bun keys.ts [--out dir] [--only regex]`. Every stop of Tab is
// checked too: its ring shows, and nothing covers it. APP_URL as in scan.ts.
import { mkdirSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { launch, newTab, type Tab } from "./browser.ts"
import { HEIGHTS } from "./sizes.ts"
import { go, settle, until } from "./steps.ts"

const { values: o } = parseArgs({ options: { out: { type: "string" }, only: { type: "string" } } })
const base = process.env["APP_URL"] ?? "http://localhost:4470"

interface Keys {
  readonly at: () => Promise<string>
  /** Tab until the focus is on this; how many it took goes into the count. */
  readonly to: (label: string, max?: number) => Promise<void>
  readonly press: (key: string, times?: number) => Promise<void>
  readonly write: (text: string) => Promise<void>
  /** To it, and Enter. */
  readonly open: (label: string) => Promise<void>
  readonly see: (text: string) => Promise<unknown>
  readonly wide: boolean
}

const tasks: ReadonlyArray<readonly [name: string, start: string, run: (k: Keys) => Promise<void>]> = [
  ["Sign up", "/?signedout", async (k) => {
    await k.open("Get started")
    await k.to("Email")
    await k.write("lina@example.com")
    await k.press("Enter")
    await k.to("Password")
    await k.write("a good password")
    await k.press("Enter")
    await k.see("What should people call you")
    await k.write("Lina Haddad")
    await k.press("Enter")
    await k.see("Invite someone")
  }],
  ["Find a chat and open it", "/", async (k) => {
    await k.open("Search")
    await k.write("hussein")
    await k.open("Hussein Al-Hakim")
    await k.see("Pushed the fix")
    await k.to("Message")
  }],
  ["Make a Group and invite", "/", async (k) => {
    await k.open("New Chat, Group or Bot")
    await k.open("New Group")
    await k.to("Group name")
    await k.write("Hiking")
    await k.to("Hussein Al-Hakim")
    await k.press(" ")
    await k.open("Create Group")
    await k.see("Hiking")
    // Its name in the bar, with how many are in it: the chat list has the name alone.
    await k.open("Hiking2 members")
    await k.open("Add people")
    await k.open("Send an invite link")
    await k.to("Copy")
    await k.press("Escape")
    await k.to("Add people")
  }],
  ["Change who sees a Room", "/", async (k) => {
    await k.open("Nawah Team, Group")
    await k.open("Nawah Team4")
    await k.open("Rooms")
    await k.open("design")
    await k.open("Who can see it")
    await k.to("Everyone")
    await k.press("ArrowDown")
    await k.open("Change it")
    await k.to("Only some people")
  }],
  ["Read the Feed and comment", "/", async (k) => {
    await k.open("Feed")
    if (!k.wide) await k.open("All")
    await k.open("4 comments")
    await k.to("Write a comment")
    await k.write("Folders are what I waited for")
    await k.press("Enter")
    await k.see("Folders are what I waited for")
  }],
  ["Post a Story and watch one", "/", async (k) => {
    await k.open("My story")
    await k.open("Text")
    await k.write("Weekend hike")
    await k.open("Post Story")
    await k.open("Open Hussein Al-Hakim")
    await k.see("Reply")
    await k.press("Escape")
    await k.to("Open Hussein Al-Hakim")
  }],
  ["Add a contact", "/", async (k) => {
    await k.open("Contacts")
    await k.open("Add a person")
    await k.write("mahdi")
    await k.open("Add Mahdi")
    await k.press("Escape")
    await k.to("Mahdi")
  }],
  ["Change notifications", "/", async (k) => {
    await k.open("Settings")
    await k.open("Notifications")
    await k.to("Hide names")
    await k.press(" ")
    await k.see("Hide names")
  }],
  ["Change the theme", "/", async (k) => {
    await k.open("Settings")
    await k.open("Theme")
    await k.to("System")
    await k.press("ArrowLeft")
    if (!(await k.at()).startsWith("Dark")) throw new Error(`the arrow led to ${await k.at()}`)
  }],
  ["Set a status", "/", async (k) => {
    await k.open("Settings")
    await k.open("Set a status")
    await k.open("🎧")
    await k.open("Set status")
    await k.see("Focusing")
    await k.to("Focusing")
  }],
] // prettier-ignore

/** What is wrong with where the focus stands: no ring, or something over it. */
const STOP = `(() => {
  const e = document.activeElement
  if (e === document.body) return ["the focus is nowhere"]
  const r = e.getBoundingClientRect()
  if (r.width <= 2 || r.height <= 2) return []
  const out = []
  const rings = [e, e.parentElement, e.closest("label"), ...e.children, ...e.querySelectorAll("*")].filter(Boolean).slice(0, 12)
  const has = (x) => { const s = getComputedStyle(x); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2) || s.boxShadow.includes("0px 0px 0px 2px") }
  if (!rings.some(has) && !e.matches("input, textarea, [contenteditable]")) out.push("no ring: " + qa.describe(e))
  const x = Math.min(Math.max(r.x + r.width / 2, 1), innerWidth - 2), y = Math.min(Math.max(r.y + r.height / 2, 1), innerHeight - 2)
  const hit = document.elementFromPoint(x, y)
  if (hit && !e.contains(hit) && !hit.contains(e) && ![...(e.labels ?? [])].some((l) => l.contains(hit))) out.push("covered: " + qa.describe(e))
  return out
})()`

const keysOf = (tab: Tab, wide: boolean, notes: Set<string>, count: { n: number }): Keys => {
  // A pane that has just opened has the focus itself; all of its words are no control's name.
  const at = () =>
    tab.run<string>(`document.activeElement.matches("[data-pane]") ? "the pane" : qa.describe(document.activeElement)`)
  const press = async (key: string, times = 1) => {
    for (let i = 0; i < times; i++) {
      await tab.key(key)
      count.n++
    }
    await settle(tab, 1500)
  }
  const to = async (label: string, max = 90) => {
    await until(`"${label}" to be there`, () =>
      tab.run(`qa.all("*").some((e) => qa.nameOf(e).startsWith(${JSON.stringify(label)}))`),
    )
    const passed: Array<string> = []
    for (let i = 0; i <= max; i++) {
      if ((await at()).startsWith(label)) {
        await settle(tab, 600)
        for (const x of await tab.run<ReadonlyArray<string>>(STOP)) notes.add(x)
        return
      }
      passed.push(await at())
      await tab.key("Tab")
      count.n++
    }
    throw new Error(`Tab never came to "${label}": ${passed.slice(0, 40).join(" · ")}`)
  }
  const write = async (text: string) => {
    if (!(await tab.run<boolean>(`document.activeElement.matches("input, textarea, [contenteditable]")`)))
      throw new Error(`"${text}" has no field: the focus is on "${await at()}"`)
    await tab.type(text)
    count.n += text.length
    await settle(tab, 1500)
  }
  const open = async (label: string) => {
    await to(label)
    await press("Enter")
  }
  const see = (text: string) =>
    until(`"${text}"`, () =>
      tab.run(
        `document.body.innerText.includes(${JSON.stringify(text)}) || qa.find([${JSON.stringify(text)}]) !== null`,
      ),
    )
  return { at, to, press, write, open, see, wide }
}

const browser = await launch()
const jobs = tasks
  .filter(([name]) => !o.only || new RegExp(o.only, "i").test(name))
  .flatMap((task) => [390, 1440].map((width) => ({ task, width })))
const rows: Array<Record<string, unknown>> = []
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    const tab = await newTab(browser)
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { width } = job
      const [task, start, run] = job.task
      const notes = new Set<string>()
      const count = { n: 0 }
      const problem = await go(tab, base, start, { width, height: HEIGHTS[width]!, mode: "light" })
        .then(() => run(keysOf(tab, width > 600, notes, count)))
        .then(() => null, (e: unknown) => String(e)) // prettier-ignore
      if (o.out) {
        mkdirSync(`${o.out}/keys`, { recursive: true })
        await tab.shot(`${o.out}/keys/${task.replaceAll(" ", "-")}-${width}.png`)
      }
      rows.push({ task, width, ok: problem === null, keys: count.n, problem, notes: [...notes] })
      console.log(
        problem === null ? "ok  " : "FAIL",
        width,
        task,
        `${count.n} keys`,
        problem ?? "",
        [...notes].join(" / "),
      )
    }
  }),
)
if (o.out) writeFileSync(`${o.out}/keys.json`, JSON.stringify(rows, null, 1))
await browser.close()
process.exit(rows.every((r) => r["ok"]) ? 0 : 1)
