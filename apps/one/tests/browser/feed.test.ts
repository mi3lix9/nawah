import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

/** What the open Story says of itself; "closed" when none is. */
const story = (app: App) =>
  app.read<string>('return document.querySelector("[data-stage] [aria-live]")?.textContent ?? "closed"')

test(
  "tapping a contact opens the chat, and everyone is found, also past the first hundred",
  async () => {
    const app = await open("/contacts?crowd=300", 390, 844)
    await app.read(`document.querySelector('input[aria-label="Search contacts"]').focus()`)
    await app.view.type("299")
    await until("the last one", () =>
      app.read<boolean>('return document.querySelectorAll("[data-contact]").length === 1'),
    )
    await app.read('document.querySelector("[data-contact]").click()')
    await until("the chat", async () => (await app.path()).startsWith("/c/"))
  },
  LONG,
)

test(
  "a Story is paused, skipped and closed with the keyboard, and gives the focus back",
  async () => {
    const app = await open("/", 1440, 900)
    await app.read(
      '[...document.querySelectorAll("button")].find((e) => e.textContent.startsWith("Open Hussein")).focus()',
    )
    await app.key("Enter")
    await until("the Story", async () => (await story(app)).includes("1 of 2"))
    await app.key("Space")
    await until("Play", () => app.has("Play"))
    await app.key("ArrowRight")
    await comes(async () => (await story(app)).includes("2 of 2"), true)
    await app.key("ArrowDown")
    await comes(async () => (await story(app)).startsWith("Zahraa"), true)
    await app.key("Escape")
    await comes(() => story(app), "closed")
    expect(await app.read<string>("return document.activeElement.textContent")).toContain("Hussein")
  },
  LONG,
)

test(
  "a Story waits for a reply that isn't sent, also once its field is left",
  async () => {
    const app = await open("/", 390, 844)
    await until("the row", () => app.has("Open Hussein"))
    await app.tap("Open Hussein")
    await until("the Story", async () => (await story(app)).includes("1 of 2"))
    const field = 'document.querySelector("[data-stage] input")'
    await app.read(`${field}.focus()`)
    await app.type("Looks great")
    await app.read(`${field}.blur()`)
    // Longer than a Story takes.
    await sleep(7000)
    expect(await story(app)).toContain("1 of 2")
    expect(await app.read<string>(`return ${field}.value`)).toBe("Looks great")
  },
  LONG,
)

test(
  "the Feed opens where I left off, and comes back to where I was",
  async () => {
    const app = await open("/feed", 390, 844)
    const top = (sel: string) =>
      app.read<number>(
        `return Math.round(document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect().top ?? -1)`,
      )
    await until("the posts", () => app.read<boolean>('return document.querySelector("[data-post]") !== null'))
    await sleep(600)
    // What is new is over it, one press away.
    expect(await app.has("2 new posts")).toBe(true)
    await app.tap("2 new posts")
    await until("the top", async () => !(await app.has("2 new posts")))
    expect(await top("[data-post]")).toBeGreaterThan(0)
  },
  LONG,
)
