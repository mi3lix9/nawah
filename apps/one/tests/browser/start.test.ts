// Signing up and in with the keyboard alone, and the errors on the way. Fake accounts: an email that starts with ali or
// sami exists, and a password that starts with "wrong" is wrong (packages/client/src/fake/backend.ts).
import { afterAll, expect, setDefaultTimeout } from "bun:test"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"

afterAll(stop)
// The first one builds the app.
setDefaultTimeout(150_000)

const PHONE = [390, 844] as const
const start = (path: string) => open(path, ...PHONE)
type App = Awaited<ReturnType<typeof open>>

const title = (app: App) => app.read<string>('return document.querySelector("main h1")?.textContent ?? ""')
const focused = (app: App) => app.read<string>('return document.activeElement?.getAttribute("name") ?? ""')
const field = (app: App, name: string) =>
  app.read<Record<string, string>>(
    `const e = document.querySelector('[name="${name}"]'); return { type: e.type, autocomplete: e.autocomplete, key: e.enterKeyHint }`,
  )
const alert = (app: App) => app.read<string>('return document.querySelector("[role=alert]")?.textContent ?? ""')

test("signs up with the keyboard alone and lands on the first chats", async () => {
  const app = await start("/?signedout")
  await app.tap("Get started")
  await comes(() => focused(app), "email")
  expect(await field(app, "email")).toEqual({ type: "email", autocomplete: "username", key: "next" })
  expect(await field(app, "password")).toEqual({ type: "password", autocomplete: "new-password", key: "go" })
  await app.type("lina@example.com")
  await app.key("Enter")
  await comes(() => focused(app), "password")
  await app.type("a good password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  await app.type("Lina Haddad")
  await app.key("Enter")
  await until("the first chats", () =>
    app.read<boolean>(
      'return [...document.querySelectorAll("h2")].some((e) => seen(e) && e.textContent.includes("Lina"))',
    ),
  )
  // Its ways to begin are there once, not again under "Talk to more people".
  expect(
    await app.read<boolean>(
      'return [...document.querySelectorAll("h2")].some((e) => seen(e) && e.textContent === "Talk to more people")',
    ),
  ).toBe(false)
})

test("a new person makes a Group and gets its invite link, offered in one place", async () => {
  const app = await start("/?signedout")
  await app.tap("Get started")
  await comes(() => focused(app), "email")
  await app.type("lina@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  await app.type("Lina Haddad")
  await app.key("Enter")
  await until("the first chats", () => app.has("New Group"))
  await app.tap("New Group")
  await until("the sheet", () => app.read<boolean>('return document.activeElement?.tagName === "INPUT"'))
  await app.type("Family")
  await app.key("Enter")
  await until("the new Group", () => app.has("Send an invite link"))
  expect(await app.has("Invite people")).toBe(false)
  await app.tap("Send an invite link")
  await until("the link", () => app.read<boolean>('return document.body.textContent.includes("/join/")'))
})

test("the same door signs in an account that exists", async () => {
  const app = await start("/?signedout")
  await app.tap("Get started")
  await comes(() => focused(app), "email")
  await app.type("sami@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await until("the chats", () => app.read<boolean>('return pane("list") !== null'))
})

test("a known email with another password ends at sign-in, with its email kept and the reason", async () => {
  const app = await start("/?signedout")
  await app.tap("Get started")
  await comes(() => focused(app), "email")
  await app.type("sami@example.com")
  await app.key("Enter")
  await app.type("wrong password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  await app.type("Sami")
  await app.key("Enter")
  await comes(() => title(app), "Welcome back")
  expect(await alert(app)).toContain("already has an account")
  await comes(() => focused(app), "password")
  expect(await app.read<string>("return document.querySelector('[name=email]').value")).toBe("sami@example.com")
})

test("an invite shows its Group first and is joined by signing up, with no second Join", async () => {
  const app = await start("/join/welcome?signedout")
  await until("the Group", () => app.has("Join Group"))
  expect(await title(app)).toBe("Nawah Team")
  // A Room where much has been said.
  await app.read(
    'const d = nawahFake; const c = [...d.rooms.values()].find((r) => r.name === "general" && r.groupId === "g_team").conversationId; for (let k = 0; k < 100; k++) d.insertMessage({ conversationId: c, authorId: "p_hussein", body: "Note " + k + " long".repeat(k % 23) })',
  )
  await app.tap("Join Group")
  await comes(() => focused(app), "email")
  await app.type("lina@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  await app.type("Lina Haddad")
  await app.key("Enter")
  await until("the first Room", async () => (await app.path()).includes("/r/"))
  await app.tap("Say hi")
  await until("my message, in view above the composer", () =>
    app.read<boolean>(
      'const m = [...pane("main").querySelectorAll("[data-message-id]")].find((e) => e.textContent.includes("Hi everyone"))?.getBoundingClientRect(); return m !== undefined && m.top > 0 && m.bottom <= pane("main").querySelector(".talk-foot").getBoundingClientRect().top',
    ),
  )
})

test("a person's link shows who they are, and signing up opens the Chat with them", async () => {
  const app = await start("/u/hussein?signedout")
  await until("their page", () => app.has("Start the Chat"))
  expect(await title(app)).toBe("Hussein Al-Hakim")
  await app.tap("Start the Chat")
  await comes(() => focused(app), "email")
  await app.type("lina@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  await app.type("Lina Haddad")
  await app.key("Enter")
  await until("the Chat", async () => (await app.path()).startsWith("/c/"))
  await app.tap("Say hi")
  await until("the message", () => app.read<boolean>('return pane("main").textContent.includes("Hi!")'))
})

test("a stopped link says it was stopped", async () => {
  const app = await start("/join/stopped-one?signedout")
  await comes(() => title(app), "This link was stopped")
})

test("a dead invite says so before anyone signs up", async () => {
  const app = await start("/join/nope123?signedout")
  await comes(() => title(app), "This invite no longer works")
  await app.tap("Continue without an invite")
  await until("the welcome", () => app.has("Get started"))
  expect(await app.path()).not.toContain("join")
})

test("a silent server is said before anything is asked for", async () => {
  const app = await start("/?signedout&down")
  await comes(() => title(app), "Can't reach the server")
})

test("a mistyped email says which new account it makes, and leads back to signing in", async () => {
  const app = await start("/join/welcome?signedout")
  await app.tap("Join Group")
  await comes(() => focused(app), "email")
  expect(await app.has("Sign in")).toBe(true)
  expect(await app.has("Forgot password?")).toBe(true)
  await app.type("samy@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await comes(() => focused(app), "displayName")
  expect(await app.read<string>('return document.querySelector("main").textContent')).toContain("samy@example.com")
  await app.tap("Sign in")
  await comes(
    () => app.read<string>(`return document.querySelector('[name="email"]')?.value ?? ""`),
    "samy@example.com",
  )
})

test("someone with an account who comes too late hears that the invite is used up", async () => {
  const app = await start("/join/welcome?signedout")
  await app.tap("Join Group")
  await comes(() => focused(app), "email")
  await app.read(
    'const i = nawahFake.invites; i.set("welcome", { ...i.get("welcome"), maxUses: 1, uses: 1 }); return true',
  )
  await app.type("sami@example.com")
  await app.key("Enter")
  await app.type("a good password")
  await app.key("Enter")
  await until("why", () => app.read<boolean>('return document.body.textContent.includes("used")'))
  expect(await app.path()).toContain("/join/welcome")
})

test("signing out ends this browser's notifications, whatever the server says", async () => {
  const app = await start("/settings")
  await app.read(`
    window.ended = 0
    const subscription = { unsubscribe: async () => { window.ended++; return true } }
    navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => subscription } })
    return true`)
  await app.tap("Sign out")
  // Settings asks first: the answer is in the sheet.
  await until("the question", () =>
    app.read<boolean>(
      'const yes = [...document.querySelectorAll("[data-surface] button")].find((b) => b.textContent.trim() === "Sign out"); yes?.click(); return yes !== undefined',
    ),
  )
  await comes(() => app.read<number>("return window.ended"), 1)
})

test("an invite opened signed out has Back, to the start without the invite", async () => {
  const app = await start("/join/welcome?signedout")
  await until("the Group", () => app.has("Join Group"))
  await app.tap("Back")
  await until("the welcome", () => app.has("Get started"))
  expect(await app.path()).not.toContain("join")
})

test("somebody new, with no chats, sees no stories of strangers, whatever the window", async () => {
  for (const [w, h] of [
    [844, 390],
    [390, 844],
  ] as const) {
    const app = await open("/?fresh", w, h)
    await until("the first page", () =>
      app.read<boolean>('return document.body.innerText.includes("Who do you want to talk to first?")'),
    )
    await sleep(SLIDE)
    expect(await app.read<boolean>('return document.body.innerText.includes("with stories")')).toBe(false)
    expect(await app.has("3 people with stories")).toBe(false)
  }
})
