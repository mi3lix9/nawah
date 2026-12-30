// Before a Bot gets what I write, the app asks (specs/bot-consent/SPEC.md §1).
import { afterAll, expect } from "bun:test"
import { comes, open, SLIDE, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
type App = Awaited<ReturnType<typeof open>>
const shows = (app: App, words: string) =>
  until(words, () => app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`))
const write = async (app: App, text: string) => {
  await until("a message box", () =>
    app.read<boolean>(
      'const e = pane("main").querySelector(".md-editor"); e?.focus(); return document.activeElement === e',
    ),
  )
  await app.type(text)
  await sleep(80)
  await app.key("Enter")
}
const said = (app: App, text: string) =>
  app.read<boolean>(`return [...nawahFake.messages.values()].flat().some((m) => m.body === ${JSON.stringify(text)})`)
const draft = (app: App) => app.read<string>('return pane("main").querySelector(".md-editor").textContent.trim()')

test("someone else's Bot asks before the first message: Not now keeps the draft, Allow sends it", async () => {
  const app = await open("/", 390, 844)
  await app.read("nawahFake.openBotChat('b_reviewer')")
  await app.tap("Codex Reviewer")
  await sleep(SLIDE)
  await write(app, "Please look at this")
  await shows(app, "It sends what it reads to \u2068OpenAI\u2069.")
  await app.tap("Not now")
  await sleep(SLIDE)
  expect(await said(app, "Please look at this")).toBe(false)
  expect(await draft(app)).toBe("Please look at this")
  await write(app, "")
  await app.tap("Allow")
  await comes(() => said(app, "Please look at this"), true)
}, 45_000)

/** What I allowed changes on the server, and this device doesn't know. */
const takenBack = (app: App) => app.read("nawahFake.consents.rows.forEach((r) => { r.allowed = false })")

test("a Post that mentions a Bot asks first, also when only the server knows; the draft stays, and Allow posts it", async () => {
  for (const known of [true, false]) {
    const app = await open(known ? "/g/g_team?unasked" : "/g/g_team", 1024, 768)
    await app.tap("help-desk")
    await app.tap("New Post")
    await until("the title's field", () => app.read<boolean>('return document.activeElement.tagName === "INPUT"'))
    await app.type("Broken build")
    await app.read('document.querySelector("[role=dialog] textarea").focus()')
    await app.type("Can @reviewer look?")
    if (!known) await takenBack(app)
    await app.tap("Post")
    await shows(app, "This Group has a Bot")
    expect(await said(app, "Can @reviewer look?")).toBe(false)
    await app.tap("Not now")
    await sleep(SLIDE)
    expect(await app.read<string>('return document.querySelector("[role=dialog] textarea").value')).toBe(
      "Can @reviewer look?",
    )
    await app.tap("Post")
    await app.tap("Allow")
    await comes(() => said(app, "Can @reviewer look?"), true)
  }
}, 90_000)

test("forwarding to a Bot asks first, also when only the server knows; the chosen chat stays, and Allow sends it", async () => {
  for (const known of [true, false]) {
    const app = await open("/", 1440, 900)
    await app.read("nawahFake.openBotChat('b_reviewer')")
    // Its chat is open once, so this device knows its Bot.
    await app.tap("Codex Reviewer")
    await sleep(SLIDE)
    if (!known) {
      await write(app, "Hello there")
      await app.tap("Allow")
      await comes(() => said(app, "Hello there"), true)
      await takenBack(app)
    }
    const there = () =>
      app.read<number>(
        'const c = [...nawahFake.conversations.values()].find((x) => x.botId === "b_reviewer"); return (nawahFake.messages.get(c.id) ?? []).filter((m) => m.body.includes("Wadi Hanifa")).length',
      )
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await until("its messages", () =>
      app.read<boolean>(
        'const e = [...pane("main").querySelectorAll("[data-message-id]")].find((x) => x.textContent.includes("Wadi Hanifa")); (e.querySelector("[data-stop]") ?? e).focus(); return true',
      ),
    )
    await app.key("Enter")
    await app.pick("More")
    await app.pick("Forward")
    const chosen = () =>
      app.read<boolean>(
        'return [...document.querySelectorAll("[role=dialog] [role=checkbox]")].some((x) => x.textContent.includes("Codex Reviewer") && x.getAttribute("aria-checked") === "true")',
      )
    await until("the Bot's chat", () =>
      app.read<boolean>(
        'const e = [...document.querySelectorAll("[role=dialog] [role=checkbox]")].find((x) => x.textContent.includes("Codex Reviewer")); e?.click(); return e !== undefined',
      ),
    )
    await app.tap("Forward to Codex")
    await shows(app, "Before you write to")
    expect(await there()).toBe(0)
    await app.tap("Not now")
    await sleep(SLIDE)
    expect(await chosen()).toBe(true)
    await app.tap("Forward to Codex")
    await app.tap("Allow")
    await comes(there, 1)
  }
}, 90_000)

test("a Group asks once, talk goes on meanwhile, and a mention asks again after Not now", async () => {
  const app = await open("/g/g_team?unasked", 1024, 768)
  await app.tap("general")
  await sleep(SLIDE)
  await write(app, "Good morning everyone")
  await comes(() => said(app, "Good morning everyone"), true)
  await app.tap("Choose")
  await shows(app, "This Group has a Bot")
  await app.tap("Not now")
  await comes(() => app.read<boolean>('return document.querySelector("[data-consent-strip]") === null'), true)
  await write(app, "@reviewer hello")
  // Enter may pick the handle from the list first.
  await sleep(300)
  if (!(await app.read<boolean>('return document.querySelector("[data-consent=group]") !== null'))) await write(app, "")
  await shows(app, "This Group has a Bot")
  await app.tap("Allow")
  await comes(
    () =>
      app.read<boolean>(
        'return [...nawahFake.messages.values()].flat().some((m) => m.body.startsWith("@reviewer hello"))',
      ),
    true,
  )
}, 45_000)
