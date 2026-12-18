import { expect, type Page, test } from "@playwright/test"

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` })

const open = async (page: Page, path = "/") => {
  await page.goto(`/?fake=1#${path}`)
  await expect(page.getByRole("navigation", { name: "Chats" })).toBeVisible()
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
  await expect(box).toHaveText("Looks great @hassan ")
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
  // Zen: a decided approval leaves the thread.
  await expect(card).toHaveCount(0)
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
  await open(page, "/settings/status")
  await page.getByRole("button", { name: "Emoji 🍽️" }).click()
  await page.getByRole("textbox", { name: "Status text" }).fill("At lunch")
  await page.getByRole("combobox", { name: "Clear after" }).selectOption("1h")
  await page.getByRole("button", { name: "Set status" }).click()
  await expect(page.getByRole("link", { name: "Profile: Ali Al-Shaikh" })).toContainText("🍽️ At lunch")
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "My computers" }).click()
  await page.getByRole("button", { name: "Connect this computer" }).click()
  await expect(page.getByLabel("Connector command")).toContainText("bun packages/connector/src/bin.ts connect")
  await page.getByRole("region", { name: "My computers" }).scrollIntoViewIfNeeded()
  await shot(page, "me-my-computers")
})

test("no Inbox: the Mentions filter keeps the chats and Groups marked @", async ({ page }) => {
  await open(page)
  await expect(page.getByRole("link", { name: /^Inbox/ })).toHaveCount(0)
  await page.getByRole("button", { name: "Filter chats" }).click()
  await page.getByRole("menuitemradio", { name: "Mentions" }).click()
  const list = page.getByRole("navigation", { name: "Chats" })
  await expect(list.getByRole("link", { name: /Mentions you/ }).first()).toBeVisible()
  await shot(page, "mentions-filter")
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
  await expect(page.getByRole("navigation", { name: "Chats" })).toBeVisible()
  // a one-room Group opens straight into its room
  await page.getByRole("link", { name: /^Alshaikh Family/ }).click()
  await expect(composer(page, "Message #family")).toBeVisible()
})

test("a one-room Group: its name opens Group settings, where Add people or Bots makes an invite link", async ({
  page,
}) => {
  await open(page)
  await page.getByRole("link", { name: /^Alshaikh Family/ }).click()
  await expect(composer(page, "Message #family")).toBeVisible()
  await page.getByRole("button", { name: /^Alshaikh Family/ }).click()
  const settings = page.getByRole("dialog", { name: "Group settings" })
  await expect(settings.getByRole("region", { name: "Members" })).toBeVisible()
  await shot(page, "group-settings")
  await settings.getByRole("button", { name: "Add people or Bots" }).click()
  await expect(page.getByRole("dialog").getByText(/#\/join\//)).toBeVisible()
  await shot(page, "group-add-members")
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

test("zen: an approval answered before the page loaded is gone from the thread", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Atlas, Bot/ }).click()
  const thread = page.getByRole("complementary", { name: "Thread" })
  await expect(thread).toBeVisible()
  await expect(thread.getByRole("group", { name: /^Approval: Read the reconnect tests/ })).toHaveCount(0)
  await page.screenshot({ path: "test-results/shots/approval-reloaded.png" })
})

test("a plain member gets no admin actions in someone else's Group", async ({ page }) => {
  await open(page, "/g/g_book")
  const rooms = page.getByRole("navigation", { name: "Rooms in Book Club" })
  await expect(rooms).toBeVisible()
  await expect(page.getByRole("button", { name: "Add room" })).toHaveCount(0)
  await page.getByRole("button", { name: /^Book Club/ }).click()
  const settings = page.getByRole("dialog", { name: "Group settings" })
  await expect(settings.getByRole("button", { name: "Add people or Bots" })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Add room" })).toHaveCount(0)
  await expect(settings.getByRole("button", { name: "Leave Group" })).toBeVisible()
})

test("desktop: no bottom bar; Settings is in the list (SPEC §10.3)", async ({ page }) => {
  await open(page)
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden()
  const header = page.getByRole("complementary", { name: "Chats" })
  await header.getByRole("link", { name: "Settings", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible()
  await expect(page.getByRole("region", { name: "Profile" })).toBeVisible()
  await shot(page, "settings-desktop-light")
})

test("desktop: the sidebar closes fully, with no gap, and comes back from the top bar or ⌘B", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const list = page.getByRole("complementary", { name: "Chats" })
  const rooms = page.getByRole("complementary", { name: /Nawah Team/ })
  await list.getByRole("button", { name: "Hide the chat list (⌘B)" }).click()
  await expect(list).toHaveCount(0)
  // No rail: the rooms column moves to the window's edge (the card's 8px margin).
  expect((await rooms.boundingBox())!.x).toBeLessThan(20)
  // Reload: closed is remembered.
  await page.reload()
  await expect(rooms).toBeVisible()
  await expect(list).toHaveCount(0)
  await rooms.getByRole("button", { name: "Show the chat list (⌘B)" }).click()
  await expect(list).toBeVisible()
  // ⌘B on a chat: the chat pane takes the full width, and its top bar has the button.
  await page.getByRole("link", { name: /^Hussein/ }).click()
  await page.keyboard.press("ControlOrMeta+b")
  await expect(list).toHaveCount(0)
  const main = page.locator('[data-pane="main"]')
  expect((await main.boundingBox())!.x).toBeLessThan(1)
  await main.getByRole("button", { name: "Show the chat list (⌘B)" }).click()
  await expect(list).toBeVisible()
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

test("the composer styles Markdown as you type and keeps the caret", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const box = composer(page, "Message #general")
  await box.click()
  await box.pressSequentially("Ship **today**")
  await expect(box.locator(".md-strong:not(.md-marker)")).toHaveText("today")
  await expect(box.locator(".md-marker")).toHaveCount(2)
  // Type inside the bold word: the redraw keeps the caret where it was.
  await box.evaluate((e) => {
    const t = e.querySelector(".md-strong:not(.md-marker)")!.firstChild!
    getSelection()!.setBaseAndExtent(t, 2, t, 2)
  })
  await box.pressSequentially("XY")
  await expect(box).toHaveText("Ship **toXYday**")
  const caret = await box.evaluate((e) => {
    const s = getSelection()!
    const r = document.createRange()
    r.selectNodeContents(e)
    r.setEnd(s.focusNode!, s.focusOffset)
    return r.toString().length
  })
  expect(caret).toBe(11)
  // Select "Ship" and bold it from the format menu.
  await box.evaluate((e) => {
    const t = e.firstChild!
    getSelection()!.setBaseAndExtent(t, 0, t, 4)
  })
  await page.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Bold" }).click()
  await expect(box).toHaveText("**Ship** **toXYday**")
  // ⇧Enter is a new line; Enter sends, and the message renders as Markdown.
  await box.press("End")
  await box.press("Shift+Enter")
  await box.pressSequentially("- [x] done")
  await box.press("Enter")
  const sent = page.getByRole("list", { name: "Messages" })
  await expect(sent.locator("strong", { hasText: "Ship" }).last()).toBeVisible()
  await expect(sent.getByRole("checkbox", { name: "done" }).last()).toBeChecked()
  await expect(box).toHaveText("")
})

test("the composer: a redraw while a phone keyboard is still composing a word keeps the word", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const box = composer(page, "Message #general")
  await box.click()
  // Android keyboards hold each word in a composition until it's done; the editor reports it only then.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Input.imeSetComposition", { text: "hel", selectionStart: 3, selectionEnd: 3 })
  // Anything else that redraws the page meanwhile (here a resize; live Bot status does it too).
  await page.setViewportSize({ width: 1300, height: 860 })
  await page.waitForTimeout(100)
  await expect(box).toHaveText("hel")
  await cdp.send("Input.imeSetComposition", { text: "hello", selectionStart: 5, selectionEnd: 5 })
  await cdp.send("Input.insertText", { text: "hello" })
  await expect(box).toHaveText("hello")
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled()
})

test("the composer: picking a mention while a phone keyboard composes a word ends the composition", async ({
  page,
}) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#design/ }).click()
  const box = composer(page, "Message #design")
  await box.click()
  await box.pressSequentially("hi @")
  await box.evaluate((n) => {
    const w = window as unknown as { ends: number }
    w.ends = 0
    n.addEventListener("compositionend", () => w.ends++)
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Input.imeSetComposition", { text: "ha", selectionStart: 2, selectionEnd: 2 })
  await page.getByRole("option", { name: /Hassan Kareem/ }).click()
  await expect(box).toHaveText("hi @hassan ")
  // Without a compositionend the keyboard never learns its word is gone and keeps editing it (Android).
  expect(await page.evaluate(() => (window as unknown as { ends: number }).ends)).toBe(1)
  await box.pressSequentially("yo")
  await expect(box).toHaveText("hi @hassan yo")
})

const caretIn = (box: ReturnType<typeof composer>) =>
  box.evaluate((e) => {
    const s = getSelection()!
    const r = document.createRange()
    r.selectNodeContents(e)
    r.setEnd(s.focusNode!, s.focusOffset)
    return r.toString().length
  })

test("the composer: pasting multi-line text puts it in as plain text, caret after it, one undo step", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const box = composer(page, "Message #general")
  await box.click()
  await box.pressSequentially("hi ")
  await page.evaluate(() =>
    navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob(["one\ntwo"], { type: "text/plain" }),
        "text/html": new Blob(["<b>one</b><br>two"], { type: "text/html" }),
      }),
    ]),
  )
  await box.press("ControlOrMeta+v")
  await expect(box).toHaveText("hi one\ntwo")
  expect(await box.evaluate((e) => e.querySelector("b"))).toBeNull()
  expect(await caretIn(box)).toBe(10)
  // The paste is its own undo step, apart from the typing just before it.
  await box.press("ControlOrMeta+z")
  await expect(box).toHaveText("hi ")
})

test("the composer: ⌘/Ctrl+Z undoes a format, then a typing burst; ⇧⌘Z and Ctrl+Y redo", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const box = composer(page, "Message #general")
  await box.click()
  await box.pressSequentially("hello")
  await page.waitForTimeout(1100)
  await box.pressSequentially(" world")
  await box.press("ControlOrMeta+a")
  await page.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Bold" }).click()
  await expect(box).toHaveText("**hello world**")
  await box.press("ControlOrMeta+z")
  await expect(box).toHaveText("hello world")
  await box.press("ControlOrMeta+z")
  await expect(box).toHaveText("hello")
  expect(await caretIn(box)).toBe(5)
  await box.press("ControlOrMeta+Shift+z")
  await expect(box).toHaveText("hello world")
  await box.press("Control+y")
  await expect(box).toHaveText("**hello world**")
})

test("rename a thread: the header and the replies row show its name", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  await page.getByRole("button", { name: "2 replies" }).click()
  const thread = page.getByRole("complementary", { name: "Thread" })
  await thread.getByRole("button", { name: "Rename thread" }).click()
  const field = thread.getByRole("textbox", { name: "Thread name" })
  await expect(field).toBeFocused()
  await field.fill("Connector tests")
  await shot(page, "thread-rename-field")
  await field.press("Enter")
  await expect(thread.getByRole("heading", { name: "Connector tests" })).toBeVisible()
  await expect(page.getByRole("button", { name: /2 replies.*Connector tests/ })).toBeVisible()
  await shot(page, "thread-named")
  // Escape cancels a rename without closing the thread.
  await thread.getByRole("button", { name: "Rename thread" }).click()
  await page.keyboard.press("Escape")
  await expect(field).toBeHidden()
  await expect(thread).toBeVisible()
})

test("the composer: after a forward Delete leaves the caret in place, ⌘/Ctrl+B formats at the caret (T15)", async ({
  page,
}) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const box = composer(page, "Message #general")
  await box.click()
  await box.pressSequentially("hello world")
  for (let i = 0; i < 6; i++) await box.press("ArrowLeft")
  expect(await caretIn(box)).toBe(5)
  // Delete removes the space after the caret; the caret's offset doesn't change.
  await box.press("Delete")
  await expect(box).toHaveText("helloworld")
  // Let the selection events from the redraw run, as a person's next keystroke would.
  await page.waitForTimeout(100)
  await box.press("ControlOrMeta+b")
  await expect(box).toHaveText("hello****world")
})

test("the composer: each draft keeps its own undo when the composer switches rooms (T16)", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const general = composer(page, "Message #general")
  await general.click()
  await general.pressSequentially("one")
  await page.waitForTimeout(1100)
  await general.pressSequentially(" two")
  await page.getByRole("link", { name: /^#design/ }).click()
  const design = composer(page, "Message #design")
  await design.click()
  // A separate burst, so a history shared between drafts would undo it first.
  await page.waitForTimeout(1100)
  await design.pressSequentially("x")
  await page.getByRole("link", { name: /^#general/ }).click()
  await expect(general).toHaveText("one two")
  await general.click()
  await general.press("ControlOrMeta+z")
  await expect(general).toHaveText("one")
  // The thread's draft is its own too: undo in the room leaves it alone.
  await page.getByRole("button", { name: "2 replies" }).click()
  const reply = page.getByRole("complementary", { name: "Thread" }).getByRole("textbox", { name: "Reply in thread…" })
  await reply.click()
  await reply.pressSequentially("ok")
  await general.click()
  await general.press("ControlOrMeta+z")
  await expect(general).toHaveText("")
  await expect(reply).toHaveText("ok")
  await reply.click()
  await reply.press("ControlOrMeta+z")
  await expect(reply).toHaveText("")
  await expect(general).toHaveText("")
})

test("the composer: a picked mention is one undo step (T16)", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#design/ }).click()
  const box = composer(page, "Message #design")
  await box.click()
  await box.pressSequentially("hi @has")
  await expect(page.getByRole("option", { name: /Hassan Kareem/ })).toBeVisible()
  await box.press("Enter")
  await expect(box).toHaveText("hi @hassan ")
  await box.press("ControlOrMeta+z")
  await expect(box).toHaveText("hi @has")
  await box.press("ControlOrMeta+Shift+z")
  await expect(box).toHaveText("hi @hassan ")
})

test("a transparent PNG becomes a Group photo on white, not black (T8)", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: /^Alshaikh Family/ }).click()
  await page.getByRole("button", { name: /^Alshaikh Family/ }).click()
  const dialog = page.getByRole("dialog")
  // A 4×4 PNG with every pixel fully transparent.
  const png = await page.evaluate(async () => {
    const c = document.createElement("canvas")
    c.width = c.height = 4
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"))
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await dialog
    .locator("input[type=file]")
    .setInputFiles({ name: "clear.png", mimeType: "image/png", buffer: Buffer.from(png) })
  const photo = dialog.getByRole("img", { name: "Alshaikh Family photo" })
  await expect(photo).toBeVisible()
  const pixel = await photo.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const c = document.createElement("canvas")
    c.width = c.height = 1
    c.getContext("2d")!.drawImage(img, 0, 0, 1, 1)
    return [...c.getContext("2d")!.getImageData(0, 0, 1, 1).data]
  })
  expect(pixel[0]).toBeGreaterThan(240)
  expect(pixel[1]).toBeGreaterThan(240)
  expect(pixel[2]).toBeGreaterThan(240)
})

const token = (page: Page, name: string) =>
  page.evaluate((n) => document.documentElement.style.getPropertyValue(`--${n}`), name)

test("Settings › Chat: a gradient theme paints my bubbles and the wallpaper, and survives a reload", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await open(page, "/settings/chat")
  await page.getByRole("radio", { name: "Sunset" }).click()
  await expect(page.getByRole("radio", { name: "Sunset" })).toHaveAttribute("aria-checked", "true")
  expect(await token(page, "bubble-me-bg")).toContain("linear-gradient")
  expect(await token(page, "wallpaper")).toContain("linear-gradient")
  await shot(page, "settings-chat-dark")
  await page.reload()
  await expect(page.getByRole("radio", { name: "Sunset" })).toHaveAttribute("aria-checked", "true")
  expect(await token(page, "bubble-me-bg")).toContain("linear-gradient")
  // A bad pasted theme says so and changes nothing.
  await page.getByRole("button", { name: "Paste theme JSON" }).click()
  await page.getByRole("textbox", { name: "Theme JSON" }).fill("{ nope")
  await page.getByRole("button", { name: "Apply theme" }).click()
  await expect(page.getByRole("alert")).toContainText("isn't theme JSON")
  expect(await token(page, "bubble-me-bg")).toContain("linear-gradient")
  await page.emulateMedia({ colorScheme: "light" })
  await page.getByRole("region", { name: "Custom theme" }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(500) // let the scheme switch finish its color transitions before the shot
  await shot(page, "settings-chat-custom-light")

  await page.emulateMedia({ colorScheme: "dark" })
  await page.getByRole("link", { name: /^Hussein Al-Hakim/ }).click()
  const box = composer(page, /^Message Hussein/)
  await box.fill("Gradient check")
  await box.press("Enter")
  const mine = page.locator(".bubble-me").filter({ hasText: "Gradient check" })
  await expect(mine).toBeVisible()
  expect(await mine.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain("linear-gradient")
  expect(await page.locator("[data-wallpaper]").evaluate((e) => getComputedStyle(e).backgroundImage)).toContain(
    "linear-gradient",
  )
  await shot(page, "conversation-gradient-dark")
})

test("Settings on a phone: the list, then a page with Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click()
  const list = page.getByRole("navigation", { name: "Settings" })
  await expect(list).toBeVisible()
  await expect(page.getByRole("region", { name: "Profile" })).toBeHidden()
  await shot(page, "settings-phone-list")
  await list.getByRole("link", { name: "Security" }).click()
  await expect(page.getByRole("region", { name: "Security" })).toBeVisible()
  await expect(list).toBeHidden()
  await expect(page.getByRole("listitem", { name: "This browser" })).toContainText("This device")
  await shot(page, "settings-phone-security")
  await page.getByRole("link", { name: "Back to Settings" }).click()
  await expect(list).toBeVisible()
})

test("Settings › Security: a wrong current password is refused inline", async ({ page }) => {
  await open(page, "/settings/security")
  await page.getByLabel("Current password").fill("not it at all")
  await page.getByLabel("New password", { exact: true }).fill("new password")
  await page.getByLabel("Confirm new password").fill("new password")
  await page.getByRole("button", { name: "Change password" }).click()
  await expect(page.getByRole("alert")).toHaveText("Wrong password")
  await shot(page, "settings-security")
})

test("Settings › Profile: a photo shows on the page and in the list header", async ({ page }) => {
  await open(page, "/settings/profile")
  const png = await page.evaluate(async () => {
    const c = document.createElement("canvas")
    c.width = c.height = 8
    const ctx = c.getContext("2d")!
    ctx.fillStyle = "#c2410c"
    ctx.fillRect(0, 0, 8, 8)
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"))
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await page
    .getByRole("group", { name: "Photo" })
    .locator("input[type=file]")
    .setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png) })
  await expect(page.getByRole("img", { name: "My photo" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Settings", exact: true }).locator("img")).toBeVisible()
  await page.getByRole("button", { name: "Remove photo" }).click()
  await expect(page.getByRole("img", { name: "My photo" })).toBeHidden()
})

test("New opens a popup over the chat; Escape closes it, then leaves the chat", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  await expect(composer(page, "Message #general")).toBeVisible()
  await page.getByRole("button", { name: "New Chat, Group or Bot" }).click()
  const dialog = page.getByRole("dialog", { name: "New" })
  await expect(dialog.getByRole("tab", { name: "Chat" })).toBeVisible()
  await shot(page, "new-popup")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(composer(page, "Message #general")).toBeVisible()
  await composer(page, "Message #general").click()
  await page.keyboard.press("Escape")
  await expect(composer(page, "Message #general")).toBeHidden()
  await expect(page).toHaveURL(/#\/$/)
})

test("Group settings: give a room an icon, move it to a new section, then delete the section", async ({ page }) => {
  await open(page, "/g/g_team")
  await page.getByRole("button", { name: /^Nawah Team/ }).click()
  const settings = page.getByRole("dialog", { name: "Group settings" })
  await expect(settings.getByRole("region", { name: "Engineering" })).toBeVisible()
  await shot(page, "rooms-sections")
  await settings.getByRole("button", { name: "Add section" }).click()
  await page.getByRole("textbox", { name: "Section name" }).fill("Support")
  await page.getByRole("dialog").getByRole("button", { name: "Add section" }).click()
  await expect(settings.getByRole("region", { name: "Support" })).toBeVisible()
  await settings.getByRole("button", { name: "Edit #bugs" }).click()
  const room = page.getByRole("dialog", { name: "#bugs" })
  await room.getByRole("button", { name: "🐛" }).click()
  await room.getByRole("combobox", { name: "Section" }).selectOption({ label: "Support" })
  await shot(page, "room-settings")
  await room.getByRole("button", { name: "Save" }).click()
  const support = settings.getByRole("region", { name: "Support" })
  await expect(support.getByRole("button", { name: "Edit #bugs" })).toContainText("🐛")
  await page.keyboard.press("Escape")
  const rooms = page.getByRole("navigation", { name: "Rooms in Nawah Team" })
  await expect(rooms.getByRole("link", { name: /^#bugs/ })).toContainText("🐛")
  await expect(rooms.getByText("Support")).toBeVisible()
  await shot(page, "sidebar-icons")
  await page.getByRole("button", { name: /^Nawah Team/ }).click()
  await settings.getByRole("button", { name: "Edit section Support" }).click()
  await page.getByRole("button", { name: "Delete section" }).click()
  await expect(settings.getByRole("region", { name: "Support" })).toHaveCount(0)
  await expect(settings.getByRole("button", { name: "Edit #bugs" })).toBeVisible()
})

test("select messages: forward two to another Room with sender names, then delete one of mine", async ({ page }) => {
  await page.goto("/?fake=1#/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const messages = page.getByRole("list", { name: "Messages" })
  const row = (text: string) => messages.locator("[data-message-id]").filter({ hasText: text }).first()
  await row("Morning all. Standup moves").getByText("Morning all. Standup moves").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Select" }).click()
  await row("Works for me").click()
  const bar = page.locator("[data-select-bar]")
  await expect(bar.getByText("2 selected")).toBeVisible()
  await expect(row("Works for me")).toHaveAttribute("aria-selected", "true")
  await page.waitForTimeout(300)
  await shot(page, "select-bar")
  await bar.getByRole("button", { name: "Forward" }).click()
  const dialog = page.getByRole("dialog", { name: "Forward to…" })
  await expect(dialog.getByRole("radio", { name: "Show sender names" })).toHaveAttribute("aria-checked", "true")
  await page.waitForTimeout(400)
  await shot(page, "forward-dialog")
  await dialog.getByRole("button", { name: /^design/ }).click()
  await expect(composer(page, "Message #design")).toBeVisible()
  const forwarded = messages.locator("[data-forwarded]")
  await expect(forwarded).toHaveCount(2)
  await expect(forwarded.first()).toContainText("Forwarded from")
  await expect(messages.getByText("Works for me 👍")).toBeVisible()
  await page.waitForTimeout(400)
  await shot(page, "forwarded")

  const box = composer(page, "Message #design")
  await box.fill("Delete me soon")
  await box.press("Enter")
  await row("Delete me soon").getByText("Delete me soon").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Select" }).click()
  await bar.getByRole("button", { name: "Delete" }).click()
  await page.getByRole("dialog", { name: "Delete 1 message?" }).getByRole("button", { name: "Delete" }).click()
  await expect(bar).toBeHidden()
  await expect(messages.getByText("Delete me soon")).toBeHidden()
})

test("message menu: the keyboard opens it, ⌄ swaps in every emoji, typing searches, picking reacts", async ({
  page,
}) => {
  await page.goto("/?fake=1#/g/g_team")
  await page.getByRole("link", { name: /^#general/ }).click()
  const row = page.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: "Old standup time" })
  // No hover bar any more: the message itself takes focus, and Shift+F10 opens its menu.
  const message = row.locator("[data-menu-context]")
  await expect(message).toHaveAttribute("tabindex", "0")
  await message.focus()
  await page.keyboard.press("Shift+F10")
  const menu = page.getByRole("menu", { name: "Message actions" })
  await expect(menu.getByRole("menuitem", { name: "Reply", exact: true })).toBeVisible()
  await menu.getByRole("menuitem", { name: "More reactions" }).click()
  const picker = menu.getByRole("group", { name: "More reactions" })
  await expect(menu.getByRole("menuitem", { name: "Reply", exact: true })).toBeHidden()
  // Typed keys reach the search, though the menu handles keys for typeahead.
  await picker.getByRole("searchbox").pressSequentially("roc ket")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("Backspace")
  await expect(picker.getByRole("searchbox")).toHaveValue("rocket")
  await picker.getByRole("button", { name: "🚀" }).click()
  await expect(menu).toBeHidden()
  await expect(row.getByRole("button", { name: /🚀/ })).toBeVisible()
})
