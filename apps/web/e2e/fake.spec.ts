import { expect, type Page, test } from "@playwright/test"

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` })

const open = async (page: Page, path = "/") => {
  await page.goto(`/?fake=1#${path}`)
  await expect(page.getByRole("heading", { name: "Chats" })).toBeVisible()
}

const composer = (page: Page, name: RegExp | string) => page.getByRole("textbox", { name })

test("open Nawah Team, then #general, then send", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Nawah Team/ }).click()
  await expect(page.getByRole("navigation", { name: "Rooms in Nawah Team" })).toBeVisible()
  await page.getByRole("link", { name: /^#general/ }).click()
  const box = composer(page, "Message #general")
  await box.fill("Hello team")
  await box.press("Enter")
  const messages = page.getByRole("list", { name: "Messages" })
  await expect(messages.getByText("Hello team")).toBeVisible()
  // someone answers a moment later
  await expect(messages.getByText("Sounds good 👍").last()).toBeVisible({ timeout: 8000 })
  await shot(page, "desktop-light")
})

test("reply in a thread with Also send to room", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  await page.getByRole("button", { name: "2 replies" }).click()
  const thread = page.getByRole("complementary", { name: "Thread" })
  await expect(thread.getByText("I can take the connector tests.")).toBeVisible()
  await thread.getByRole("checkbox", { name: "Also send to room" }).check()
  const box = thread.getByRole("textbox", { name: "Reply in thread…" })
  await box.fill("Thanks both, merging Friday")
  await box.press("Enter")
  await expect(thread.getByText("Thanks both, merging Friday")).toBeVisible()
  await expect(page.getByRole("list", { name: "Messages" }).getByText("Thanks both, merging Friday")).toBeVisible()
  await expect(page.getByRole("button", { name: "3 replies" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(thread).toBeHidden()
})

test("@mention a person with the picker", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#design/ }).click()
  const box = composer(page, "Message #design")
  await box.click()
  await box.pressSequentially("Looks great @has")
  await expect(page.getByRole("option", { name: /Hassan Kareem/ })).toBeVisible()
  await box.press("Enter")
  await expect(box).toHaveValue("Looks great @hassan ")
  await box.press("Enter")
  const sent = page.getByRole("list", { name: "Messages" }).getByText("@hassan")
  await expect(sent).toBeVisible()
})

test("@atlas streams a reply with steps, then Allow once", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Atlas, Bot/ }).click()
  const box = composer(page, /Ask Atlas/)
  await box.fill("@atlas why does checkout flake?")
  await box.press("Enter")
  // The answer streams in the thread under my message, never in the main flow.
  const thread = page.getByRole("complementary", { name: "Thread" })
  await expect(thread.getByRole("list", { name: "Root message" }).getByText("why does checkout flake?")).toBeVisible()
  await expect(page.getByRole("status").filter({ hasText: /Working/ })).toBeVisible()
  await expect(thread.getByText(/On it\./)).toBeVisible()
  await expect(thread.getByRole("button", { name: "Stop" })).toBeVisible()
  await expect(thread.getByText(/^\d steps?$/)).toBeVisible()
  const card = thread.getByRole("group", { name: /^Approval: Run the test suite/ })
  await expect(card.getByRole("button", { name: "Allow once" })).toBeVisible({ timeout: 8000 })
  await expect(page.getByRole("region", { name: "Atlas needs you" })).toBeVisible()
  await expect(page.getByRole("list", { name: "Messages" }).getByText(/On it\./)).toHaveCount(0)
  await shot(page, "bot-approval")
  await card.getByRole("button", { name: "Allow once" }).click()
  await expect(card.getByText("Allowed by you")).toBeVisible()
  await shot(page, "approval-answered")
  await expect(thread.getByText(/Want me to prepare the fix\?/)).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole("region", { name: "Atlas needs you" })).toBeHidden()
  await expect(thread.getByRole("button", { name: "Stop" })).toBeHidden()
  await thread.getByText(/^3 steps$/).click()
  await expect(thread.getByText(/Ran bun run test/)).toBeVisible()
})

test("Bot chat: opens the last active thread, New thread, and picking another thread", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Atlas, Bot/ }).click()
  const thread = page.getByRole("complementary", { name: "Thread" })
  await expect(thread.getByText(/It retries with backoff/)).toBeVisible()
  await page.getByRole("button", { name: "New thread" }).click()
  await expect(thread).toBeHidden()
  const box = composer(page, /Ask Atlas/)
  await expect(box).toBeFocused()
  await box.fill("list the flaky tests")
  await box.press("Enter")
  await expect(thread.getByRole("list", { name: "Root message" }).getByText("list the flaky tests")).toBeVisible()
  await expect(thread.getByText(/On it\./)).toBeVisible()
  await shot(page, "bot-thread-desktop")
  // the main flow is the list of threads; pick the older one
  await page.getByRole("button", { name: "2 replies" }).click()
  await expect(thread.getByText(/It retries with backoff/)).toBeVisible()
  await expect(thread.getByText("list the flaky tests")).toHaveCount(0)
})

test("Bot chat at 390 px: the thread fills the screen, closing it shows the threads", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.getByRole("link", { name: /^Atlas, Bot/ }).click()
  const thread = page.getByRole("complementary", { name: "Thread" })
  await expect(thread.getByText(/It retries with backoff/)).toBeVisible()
  const box = thread.getByRole("textbox", { name: "Reply in thread…" })
  await expect(box).toBeVisible()
  expect((await thread.boundingBox())?.width).toBe(390)
  await shot(page, "bot-thread-mobile")
  await thread.getByRole("button", { name: "Close thread" }).click()
  await expect(page.getByRole("button", { name: "New thread" })).toBeVisible()
  await expect(page.getByRole("button", { name: "2 replies" })).toBeVisible()
  await shot(page, "bot-threads-mobile")
})

test("in a room, @atlas answers in a thread under my message", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#bugs/ }).click()
  const box = composer(page, "Message #bugs")
  await box.fill("@atlas why does checkout flake?")
  await box.press("Enter")
  const thread = page.getByRole("complementary", { name: "Thread" })
  await expect(thread.getByText(/On it\./)).toBeVisible()
  await expect(page.getByRole("list", { name: "Messages" }).getByText(/On it\./)).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^\d+ repl(y|ies)$/ }).last()).toBeVisible()
})

test("others see whose approval it is, and no buttons", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#releases/ }).click()
  // Like the server, the fake shows an approval's state only to the Bot's owner.
  // Like the server, only the owner can read the approval; others read the card message.
  await page.getByRole("button", { name: "2 replies" }).click()
  const card = page
    .getByRole("complementary", { name: "Thread" })
    .getByRole("group", { name: /^Approval: from Codex Reviewer/ })
  await expect(card.getByText("needs Hussein's OK")).toBeVisible()
  await expect(card.getByText("Waiting for Hussein")).toBeVisible()
  await expect(card.getByRole("button")).toHaveCount(0)
})

test("set a custom status", async ({ page }) => {
  await open(page, "/me")
  await page.getByRole("button", { name: "Emoji 🍽️" }).click()
  await page.getByRole("textbox", { name: "Status text" }).fill("At lunch")
  await page.getByRole("combobox", { name: "Clear after" }).selectOption("1h")
  await page.getByRole("button", { name: "Set status" }).click()
  await expect(page.getByRole("heading", { name: "Ali Al-Shaikh" })).toBeVisible()
  await expect(page.getByText("🍽️ At lunch").first()).toBeVisible()
  await page.getByRole("button", { name: "Connect this computer" }).click()
  await expect(page.getByLabel("Connector command")).toContainText("bun packages/connector/src/bin.ts connect")
  await page.getByRole("region", { name: "My computers" }).scrollIntoViewIfNeeded()
  await shot(page, "me-my-computers")
})

test("Inbox lists mentions and opens the message", async ({ page }) => {
  await open(page, "/inbox")
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible()
  await shot(page, "inbox")
  await page.getByRole("button", { name: /Hussein Al-Hakim mentioned you/ }).click()
  await expect(composer(page, "Message #general")).toBeVisible()
})

test("dark theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  await expect(composer(page, "Message #general")).toBeVisible()
  await shot(page, "desktop-dark")
})

test("mobile: stacked screens with Back and a bottom bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible()
  await shot(page, "mobile-list")
  await page.getByRole("link", { name: /^Nawah Team/ }).click()
  const rooms = page.getByRole("navigation", { name: "Rooms in Nawah Team" })
  await expect(rooms).toBeVisible()
  await expect(page.getByRole("heading", { name: "Chats" })).toBeHidden()
  await rooms.getByRole("link", { name: /^#general/ }).click()
  await expect(composer(page, "Message #general")).toBeVisible()
  await expect(rooms).toBeHidden()
  await shot(page, "mobile-conversation")
  await page.getByRole("link", { name: "Back" }).click()
  await expect(rooms).toBeVisible()
  await page.getByRole("link", { name: "Back to chats" }).click()
  await expect(page.getByRole("heading", { name: "Chats" })).toBeVisible()
  // a one-room Group opens straight into its room
  await page.getByRole("link", { name: /^Alshaikh Family/ }).click()
  await expect(composer(page, "Message #family")).toBeVisible()
})

test("a one-room Group still has its Group menu", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Alshaikh Family/ }).click()
  await expect(composer(page, "Message #family")).toBeVisible()
  await page.getByRole("button", { name: "Group menu" }).click()
  await page.getByRole("menuitem", { name: "Invite people" }).click()
  await expect(page.getByRole("dialog").getByText(/#\/join\//)).toBeVisible()
})

test("an unknown conversation or Group shows Not found with a way home", async ({ page }) => {
  for (const path of ["/c/c_nope", "/g/g_nope"]) {
    await open(page, path)
    const main = page.locator("[data-pane=main]")
    await expect(main.getByRole("heading", { name: "Not found" })).toBeVisible()
    await expect(main.getByText("Loading…")).toBeHidden()
    await page.screenshot({ path: `test-results/shots/not-found${path.replaceAll("/", "-")}.png` })
    await main.getByRole("link", { name: "Back to chats" }).click()
    await expect(page).toHaveURL(/#\/$/)
  }
})

test("an approval answered before the page loaded reads as decided", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Atlas, Bot/ }).click()
  const card = page
    .getByRole("complementary", { name: "Thread" })
    .getByRole("group", { name: /^Approval: Read the reconnect tests/ })
  await expect(card.getByText("Allowed by you")).toBeVisible()
  await expect(card.getByRole("button", { name: "Allow once" })).toBeHidden()
  await card.scrollIntoViewIfNeeded()
  await page.screenshot({ path: "test-results/shots/approval-reloaded.png" })
})

test("a plain member gets no admin actions in someone else's Group", async ({ page }) => {
  await open(page, "/g/g_book")
  const rooms = page.getByRole("navigation", { name: "Rooms in Book Club" })
  await expect(rooms).toBeVisible()
  await expect(page.getByRole("button", { name: "Add room" })).toHaveCount(0)
  await page.getByRole("button", { name: "Group menu" }).click()
  const menu = page.getByRole("menu", { name: "Group menu" })
  await expect(menu.getByRole("menuitem", { name: "Invite people" })).toBeVisible()
  await expect(menu.getByRole("menuitem", { name: "Add room" })).toHaveCount(0)
  await expect(menu.getByRole("menuitem", { name: "Leave Group" })).toBeVisible()
})

test("desktop: no bottom bar; Inbox and Me are in the list header (SPEC §10.3)", async ({ page }) => {
  await open(page)
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden()
  const header = page.getByRole("complementary", { name: "Chats" })
  await header.getByRole("link", { name: /^Inbox, 1 unread$/ }).click()
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible()
  await header.getByRole("link", { name: "Me", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Ali Al-Shaikh" })).toBeVisible()
})

test("the page declares a favicon that loads, so browsers don't ask for /favicon.ico (Q5)", async ({ page }) => {
  await open(page)
  const href = await page.locator('link[rel="icon"]').getAttribute("href", { timeout: 2000 })
  expect(href).toBeTruthy()
  const res = await page.request.get(new URL(href!, page.url()).href)
  expect(res.status()).toBe(200)
  expect(res.headers()["content-type"]).toContain("svg")
})

test("dark theme: the approval strip and card", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await open(page)
  await page.getByRole("link", { name: /^Atlas, Bot/ }).click()
  const box = composer(page, /Ask Atlas/)
  await box.fill("@atlas why does checkout flake?")
  await box.press("Enter")
  const strip = page.getByRole("region", { name: "Atlas needs you" })
  await expect(strip.getByRole("button", { name: "Review" })).toBeVisible({ timeout: 8000 })
  await shot(page, "dark-approval")
})
