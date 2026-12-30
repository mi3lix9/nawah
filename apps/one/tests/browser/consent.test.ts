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
