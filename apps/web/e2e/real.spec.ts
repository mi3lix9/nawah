// Against a real Nawah server and the real client: set NAWAH_REAL_URL to a web app
// built or served with VITE_NAWAH_URL pointing at that server, e.g.
//   NAWAH_REAL_URL=http://localhost:4431 bunx playwright test e2e/real.spec.ts
import { type Browser, expect, type Page, test } from "@playwright/test"

const base = process.env["NAWAH_REAL_URL"]
test.skip(!base, "NAWAH_REAL_URL is not set")

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` })

const signUp = async (browser: Browser, who: string) => {
  const page = await (await browser.newContext()).newPage()
  const id = `${who}${Date.now() % 1_000_000}`
  await page.goto(`${base}/`)
  await page.getByRole("button", { name: "Get started" }).click()
  const form = page.getByRole("form", { name: "Sign up" })
  await form.getByLabel("Email").fill(`${id}@nawah.test`)
  await form.getByLabel("Password", { exact: true }).fill("password123")
  await form.getByRole("button", { name: "Next" }).click()
  await form.getByLabel("Handle (optional)").fill(id)
  await form.getByLabel("Display name").fill(who === "a" ? "Amal" : "Badr")
  await form.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByRole("heading", { name: "Chats" })).toBeVisible()
  return page
}

test("two people meet in a new Group and talk live", async ({ browser }) => {
  const a = await signUp(browser, "a")
  const b = await signUp(browser, "b")

  await a.getByRole("button", { name: "New Chat, Group or Bot" }).click()
  await a.getByRole("tab", { name: "Group", exact: true }).click()
  await a.getByRole("textbox", { name: "Group name" }).fill("Real Test")
  await a.getByRole("button", { name: "Create Group" }).click()
  await expect(a.getByRole("textbox", { name: "Message #general" })).toBeVisible()

  await a.getByRole("button", { name: /^Real Test/ }).click()
  await a.getByRole("button", { name: "Add people or Bots" }).click()
  const link = a.getByRole("dialog").getByLabel("Connector command")
  await expect(link).toContainText("#/join/")
  const url = (await link.textContent())!
  await a.getByRole("button", { name: "Close" }).click()

  await b.goto(`${base}/${url.slice(url.indexOf("#"))}`)
  await b.getByRole("button", { name: "Join Group" }).click()
  const bBox = b.getByRole("textbox", { name: "Message #general" })
  await expect(bBox).toBeVisible()

  await bBox.fill("Hello from Badr")
  await bBox.press("Enter")
  await expect(a.getByRole("list", { name: "Messages" }).getByText("Hello from Badr")).toBeVisible()

  const aBox = a.getByRole("textbox", { name: "Message #general" })
  await aBox.fill("Welcome, Badr")
  await aBox.press("Enter")
  await expect(b.getByRole("list", { name: "Messages" }).getByText("Welcome, Badr")).toBeVisible()
  await shot(a, "real-conversation-a")
  await shot(b, "real-conversation-b")

  // SPEC §8.3: the open app keeps A online, for B and on A's own Me page.
  await b.getByRole("button", { name: /^Real Test/ }).click()
  const amal = b.getByRole("dialog").getByRole("listitem").filter({ hasText: "Amal" })
  // The avatar is aria-hidden, so the dot is found by its label, not its role.
  await expect(amal.locator('[aria-label="Online"]')).toBeVisible()
  await b.getByRole("button", { name: "Close" }).click()
  await a.goto(`${base}/#/settings`)
  await expect(a.getByRole("link", { name: /^Profile:/ })).toContainText("Online")
  await shot(a, "real-me-online")

  await b.reload()
  await expect(b.getByRole("list", { name: "Messages" }).getByText("Welcome, Badr")).toBeVisible()
  await expect(b.getByRole("form", { name: "Sign in" })).toBeHidden()
})
