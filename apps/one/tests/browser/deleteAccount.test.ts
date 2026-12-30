// Deleting my account: the web page for app stores, a new owner first, the password; and somebody else's account going
// while I look (specs/account-deletion/SPEC.md).
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>
const says = (app: App, words: string) =>
  app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`)

test(
  "the web page says what happens before signing in, and goes on there after it",
  async () => {
    const app = await open("/delete-account?signedout&fresh", 390, 844)
    await comes(() => says(app, "What stays"), true)
    await app.tap("Sign in to go on")
    await comes(() => says(app, "Sign in to delete your account"), true)
    await until("the email", () =>
      app.read<boolean>('const e = document.querySelector("[name=email]"); e?.focus(); return !!e'),
    )
    await app.type("ali@example.com")
    await app.read('document.querySelector("[name=password]").focus()')
    await app.type("correct horse")
    await app.key("Enter")
    await until("the page", () => app.has("Delete my account"))
    expect(await app.path()).toStartWith("/delete-account")
    await app.tap("Delete my account")
    await until("the password", () => app.read<boolean>('return document.activeElement?.type === "password"'))
    await app.type("wrong horse")
    await app.tap("Delete for good")
    await comes(() => app.read<boolean>('return document.querySelector("[aria-invalid=true]") !== null'), true)
    await app.read(
      'document.activeElement.type !== "password" && document.querySelector("[autocomplete=current-password]").focus(); document.querySelector("[autocomplete=current-password]").select()',
    )
    await app.type("correct horse")
    await app.tap("Delete for good")
    await comes(() => says(app, "Your account is deleted"), true)
    await app.tap("Go to the start")
    await comes(() => says(app, "Your account is deleted"), false)
  },
  LONG,
)

test(
  "a Channel with others in it gets a new owner first, and the page is back without it",
  async () => {
    const app = await open("/settings/delete-account", 390, 844)
    await until("the Channel", () => app.has("Nawah Dev"))
    expect(await app.read<boolean>('return named("Delete my account").disabled')).toBe(true)
    await app.tap("Nawah Dev")
    await app.tap("Hussein Al-Hakim")
    await app.tap("Hand over")
    await until("the page again", async () => /^\/settings\/delete-account(\?|$)/.test(await app.path()))
    await comes(() => app.has("Nawah Dev"), false)
    expect(await app.has("Nawah Team")).toBe(true)
  },
  LONG,
)

test(
  "somebody deletes their account while our Chat is open: their words go, mine stay, and there is nobody to write to",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Hussein Al-Hakim")
    await until("the Chat", () =>
      app.read<boolean>(
        'return document.querySelector("[data-pane=main] textarea, [data-pane=main] [contenteditable]") !== null',
      ),
    )
    await app.read('nawahFake.deletePerson("p_hussein")')
    await comes(() => says(app, "This account was deleted"), true)
    await sleep(300)
    expect(await says(app, "Hussein Al-Hakim")).toBe(false)
    // Neither in the list: his last message was what its row said.
    expect(await says(app, "Pushed the fix")).toBe(false)
    expect(await app.read<boolean>('return document.querySelector("[data-gate]") !== null')).toBe(true)
  },
  LONG,
)
