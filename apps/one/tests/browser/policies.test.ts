// The server's policies: public pages, agreeing at sign-up, and the page for people from before them.
import { afterAll, expect, setDefaultTimeout } from "bun:test"
import { comes, open, stop, test, until } from "./app.ts"

afterAll(stop)
setDefaultTimeout(150_000)

type App = Awaited<ReturnType<typeof open>>
const title = (app: App) => app.read<string>('return document.querySelector("main h1")?.textContent ?? ""')
const focused = (app: App) => app.read<string>('return document.activeElement?.getAttribute("name") ?? ""')
const has = (app: App, words: string) =>
  app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`)
const box = (app: App) =>
  app.read<string>('return document.querySelector("[role=checkbox]")?.getAttribute("aria-checked") ?? ""')

test("anyone reads the policies, in both languages, and one leads to the next", async () => {
  const app = await open("/privacy?signedout&policies", 390, 844)
  await until("the text", () => has(app, "Example Hosting"))
  await app.tap("العربية")
  await until("Arabic", () => has(app, "سياسة الخصوصية"))
  expect(await app.read<string>('return document.querySelector("article").dir')).toBe("rtl")
  await app.tap("English")
  await app.tap("Community Rules")
  await comes(() => title(app), "Community Rules")
  expect(await app.path()).toContain("/rules")
})

test("a server without an operator says so, and shows no empty policy", async () => {
  const app = await open("/terms?signedout", 390, 844)
  await until("why", () => has(app, "This server has no policies"))
})

test("sign-up goes on only with the box ticked, and reading a policy keeps what was typed", async () => {
  const app = await open("/?signedout&policies", 390, 844)
  await app.tap("Get started")
  await comes(() => focused(app), "email")
  await app.type("lina@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  await app.type("Lina Haddad")
  expect(await box(app)).toBe("false")
  await app.key("Enter")
  await until("why not", () => has(app, "Tick this box to go on."))
  await app.tap("Terms")
  await until("the Terms", () => has(app, "No tolerance for abuse"))
  await app.tap("Close")
  await until("the form", async () => !(await has(app, "No tolerance for abuse")))
  expect(await app.read<string>("return document.querySelector('[name=displayName]').value")).toBe("Lina Haddad")
  await app.tap("I am 16 or older")
  await comes(() => box(app), "true")
  await app.tap("Create account")
  await until("the first chats", () => has(app, "Who do you want to talk to first?"))
})

test("someone from before the policies agrees once, then has their chats", async () => {
  const app = await open("/?policies&mustagree", 1280, 800)
  await comes(() => title(app), "Before you go on")
  expect(await app.read<boolean>('return pane("list") === null')).toBe(true)
  await app.tap("Agree and continue")
  await until("why not", () => has(app, "Tick this box to go on."))
  await app.tap("I am 16 or older")
  // The policies change while they read: the box is asked for again.
  await app.read('nawahFake.policiesVersion = "1.2"; return true')
  await app.tap("Agree and continue")
  await until("the reason", () => has(app, "Terms changed"))
  await comes(() => box(app), "false")
  await app.tap("I am 16 or older")
  await app.tap("Agree and continue")
  await until("the chats", () => app.read<boolean>('return pane("list") !== null'))
})

test("Help and about leads to each policy, and Back leads there again", async () => {
  const app = await open("/settings/about?policies", 1280, 800)
  await app.tap("Child Safety")
  await until("the page", () => has(app, "children@example.com"))
  await app.tap("Back")
  await until("Help and about", async () => (await app.path()).startsWith("/settings/about"))
})

test("someone who hasn't agreed can still delete their account, and only that", async () => {
  const app = await open("/?policies&mustagree&fresh", 390, 844)
  await comes(() => title(app), "Before you go on")
  await app.tap("Delete my account")
  await until("what goes", () => has(app, "What stays"))
  await app.tap("Delete my account")
  await until("the password", () => app.read<boolean>('return document.activeElement?.type === "password"'))
  await app.type("correct horse")
  await app.tap("Delete for good")
  await until("it is done", () => has(app, "Your account is deleted"))
})

test("the page to delete an account looks like the policies, and each leads to the other", async () => {
  const app = await open("/terms?signedout&policies", 390, 844)
  await until("the text", () => has(app, "No tolerance for abuse"))
  await app.tap("Delete my account")
  await comes(() => title(app), "Delete my account")
  await until("the server's contact", () => has(app, "Questions? Write to"))
  await app.tap("Privacy Policy")
  await comes(() => title(app), "Privacy Policy")
})

const notice = (app: App) => app.read<boolean>('return document.querySelector("[data-policy-notice]") !== null')

test("a coming change is said once over the chats, and stays on the policy pages", async () => {
  const app = await open("/?policies&changes=2099-01-31", 390, 844)
  await until("the notice", () => notice(app))
  expect(await has(app, "We will keep backups for 30 days")).toBe(true)
  await app.tap("Read the policies")
  await comes(() => title(app), "Terms of Use")
  await until("the change", () =>
    app.read<boolean>('return /2099/.test(document.querySelector("article").textContent)'),
  )
  await app.view.navigate((await app.read<string>("return location.origin")) + "/?policies&changes=2099-01-31&fake=1")
  await until("the chats", () => has(app, "Zahraa Ali"))
  expect(await notice(app)).toBe(false)
})

test("the notice of a change can be closed, also in a workspace, and is gone once the day has come", async () => {
  const app = await open("/?policies&workspace&changes=2099-01-31", 1280, 800, undefined, { "nawah.locale": "ar" })
  await until("the notice", () => notice(app))
  expect(await has(app, "سنحتفظ بالنسخ الاحتياطية")).toBe(true)
  await app.read('document.querySelector("[data-policy-notice] button:last-child").click()')
  await comes(() => notice(app), false)
  const later = await open("/?policies&changes=2020-01-31", 390, 844)
  await until("the chats", () => has(later, "Zahraa Ali"))
  expect(await notice(later)).toBe(false)
})
