// A workspace (specs/workspace-groups/SPEC.md §2 and §3): the company tab, Chats beside it, and Settings › Company Groups.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 90_000
type App = Awaited<ReturnType<typeof open>>

const GROUPS = `workspace&rules=${encodeURIComponent('{"createGroups":"everyone"}')}`
/** The open tab. */
const tab = (app: App) =>
  app.read<string>(
    'return document.querySelector("nav[aria-label=Main] [aria-current=page]")?.getAttribute("href") ?? ""',
  )
const press = (app: App, href: string) =>
  app.read<boolean>(
    `const a = document.querySelector('nav[aria-label=Main] a[href="${href}"]'); a?.click(); return !!a`,
  )
/** The path alone. */
const at = (app: App) => app.read<string>("return location.pathname")
const says = (app: App, words: string) =>
  app.read<boolean>(
    `return [...document.querySelectorAll("body *")].some((e) => e.childElementCount === 0 && seen(e) && e.textContent.includes(${JSON.stringify(words)}))`,
  )
const goBack = (app: App) => app.read<boolean>("history.back(); return true")
const inList = (app: App, words: string) =>
  app.read<boolean>(
    `return [...pane("list").querySelectorAll("a, button")].some((e) => seen(e) && e.textContent.includes(${JSON.stringify(words)}))`,
  )

test(
  "it opens on the company, whose Rooms aren't in Chats, and on the tab used last after that",
  async () => {
    const app = await open(`/?${GROUPS}`, 390, 844)
    await comes(() => at(app), "/company")
    await comes(() => tab(app), "/company")
    await comes(() => inList(app, "releases"), true)
    expect(await inList(app, "Weekend trip")).toBe(false)
    // The order, and what each calls for.
    expect(
      await app.read<string>(
        'return [...document.querySelectorAll("nav[aria-label=Main] a")].map((a) => a.getAttribute("href")).join(" ")',
      ),
    ).toBe("/company / /contacts /settings")
    expect(await app.has("Nawah Team, Mentions you")).toBe(true)
    await press(app, "/")
    await comes(() => inList(app, "Product team"), true)
    expect(await app.has("Nawah Team, Group")).toBe(false)
    await comes(() => at(app), "/")
    await app.view.navigate((await app.read<string>("return location.origin")) + `/?${GROUPS}&fake=1`)
    await comes(() => tab(app), "/")
  },
  LONG,
)

test(
  "on a phone Back leads from a Room to the company, and from another Group to Chats",
  async () => {
    const app = await open(`/company?${GROUPS}`, 390, 844)
    await app.tap("releases")
    await until("the Room", async () => (await at(app)).startsWith("/g/g_team/r/"))
    await sleep(SLIDE)
    await app.tap("Back")
    await comes(() => at(app), "/company")
    await sleep(SLIDE)
    await press(app, "/")
    await comes(() => tab(app), "/")
    await app.tap("Product team, Group")
    await until("the Group", async () => (await at(app)).startsWith("/g/g_product"))
    await sleep(SLIDE)
    await app.tap("Back")
    await comes(() => at(app), "/")
    // The browser's own Back.
    await press(app, "/company")
    await comes(() => at(app), "/company")
    await goBack(app)
    await comes(() => tab(app), "/")
  },
  LONG,
)

test(
  "a link to a Room opened by its conversation is the company's too, and its main Group's address is the tab",
  async () => {
    const app = await open(`/g/g_team?${GROUPS}`, 390, 844)
    await comes(() => at(app), "/company")
    const wide = await open(`/company?${GROUPS}`, 1280, 900)
    await until("the last Room", async () => (await at(wide)).startsWith("/g/g_team/r/"))
    await comes(() => tab(wide), "/company")
  },
  LONG,
)

test(
  "on a wide screen another tab leaves the conversation open, also after a reload",
  async () => {
    const app = await open(`/company?${GROUPS}`, 1280, 900)
    await until("a Room", async () => (await at(app)).startsWith("/g/g_team/r/"))
    const room = await at(app)
    const talk = () => app.read<boolean>('return pane("main").querySelector("[data-message-id]") !== null')
    await until("its messages", talk)
    for (const [href, words] of [
      ["/", "Product team"],
      ["/contacts", "Hassan Kareem"],
      ["/settings", "Folders"],
      ["/company", "releases"],
      ["/", "Product team"],
    ] as const) {
      await press(app, href)
      await comes(() => tab(app), href)
      await comes(() => inList(app, words), true)
      expect(await at(app)).toBe(room)
      expect(await talk()).toBe(true)
    }
    await app.view.navigate((await app.read<string>("return location.origin")) + `${room}?${GROUPS}&fake=1`)
    await comes(() => tab(app), "/")
    // Somewhere else the list is that place's own.
    await app.tap("Hussein Al-Hakim")
    await until("the chat", async () => (await at(app)).startsWith("/c/"))
    await press(app, "/company")
    await comes(() => tab(app), "/company")
    await app.tap("bugs")
    await until("the Room", async () => (await at(app)).startsWith("/g/g_team/r/"))
    await goBack(app)
    await until("the chat", async () => (await at(app)).startsWith("/c/"))
    await comes(() => tab(app), "/")
  },
  LONG,
)

test(
  "the closed list shows Rooms on the company tab and photos on Chats",
  async () => {
    const app = await open(`/company?${GROUPS}`, 1280, 900)
    await app.tap("Hide the chat list")
    await comes(() => app.has("#releases"), true)
    await press(app, "/")
    await comes(() => app.has("Product team, Group"), true)
    expect(await app.has("#releases")).toBe(false)
  },
  LONG,
)

test(
  "search on the company tab finds Rooms and people, and the Inbox and Select chats are in Chats, with pins and Folders",
  async () => {
    const app = await open("/?workspace", 390, 844)
    await comes(() => tab(app), "/company")
    await app.key("/")
    await comes(() => app.read<string>('return document.activeElement?.getAttribute("aria-label") ?? ""'), "Search")
    await app.type("gener")
    await comes(() => app.read<boolean>('return !!pane("list").querySelector("section[aria-label=Rooms] mark")'), true)
    // Without other Groups they are no kind to choose.
    await comes(() => app.has("Groups"), false)
    await app.tap("Close search")
    await app.tap("Filter Rooms")
    await app.pick("Mentions")
    await comes(() => inList(app, "releases"), false)
    expect(await inList(app, "general")).toBe(true)
    await press(app, "/")
    await app.tap("2 things need you")
    await comes(() => at(app), "/inbox")
    await sleep(SLIDE)
    await app.tap("Back")
    await sleep(SLIDE)
    await comes(() => tab(app), "/")
    await app.tap("Filter chats")
    await app.tap("Select chats")
    await app.tap("Hussein Al-Hakim")
    await comes(() => app.has("1 selected"), true)
    await comes(() => app.has("Pin"), true)
    await app.tap("Cancel")
    await comes(() => app.has("Filter chats"), true)
  },
  LONG,
)

test(
  "nobody leaves or deletes the main Group; another one can be left or deleted",
  async () => {
    const mine = await open(`/g/g_team/settings?${GROUPS}`, 390, 844)
    await until("the settings", () => mine.has("Hand over the Group"))
    expect(await mine.has("Delete Group")).toBe(false)
    const other = await open(`/g/g_family/settings?${GROUPS}`, 390, 844)
    await until("the settings", () => other.has("Hand over the Group"))
    expect(await other.has("Delete Group")).toBe(true)
    const member = await open(`/g/g_product/settings?${GROUPS}`, 390, 844)
    await comes(() => member.has("Leave Group"), true)
  },
  LONG,
)

test(
  "Company Groups: a new owner, Delete, and nothing for someone who is no admin",
  async () => {
    const app = await open(`/settings/company-groups?${GROUPS}`, 390, 844)
    await app.tap("Options for HR")
    await app.pick("Change owner")
    await app.tap("Omar Haddad")
    await app.tap("Change owner")
    await comes(() => says(app, "Owner: \u2068Omar Haddad\u2069 · 3 members"), true)
    await sleep(SLIDE)
    await app.tap("Options for HR")
    await app.pick("Delete Group")
    await app.tap("Delete Group")
    await comes(() => app.has("Options for HR"), false)
    const failed = await open(`/settings/company-groups?${GROUPS}&fail=server.groups`, 390, 844)
    await comes(() => failed.has("Try again"), true)
    const guest = await open(`/settings/company-groups?${GROUPS}&guest`, 390, 844)
    await comes(() => says(guest, "There's nothing at this address"), true)
    expect(await guest.has("Options for")).toBe(false)
  },
  LONG,
)

test(
  "an open server has no company tab, and a link to one leads to Chats",
  async () => {
    const app = await open("/company", 390, 844)
    await comes(() => at(app), "/")
    expect(await app.has("Nawah Team, Group")).toBe(true)
    expect(
      await app.read<string>(
        'return [...document.querySelectorAll("nav[aria-label=Main] a")].map((a) => a.getAttribute("href")).join(" ")',
      ),
    ).toBe("/ /feed /contacts /settings")
  },
  LONG,
)

test(
  "adding people to another Group offers the company's people, and a link for them alone",
  async () => {
    const app = await open(`/?${GROUPS}&chats=none`, 390, 844)
    await app.tap("New")
    await app.tap("New Group")
    // Nobody I chatted with yet.
    await comes(() => app.has("Hassan Kareem"), true)
    const other = await open(`/g/g_family/settings/members?${GROUPS}`, 390, 844)
    await other.tap("Add")
    await comes(
      () => other.read<boolean>('return document.body.textContent.includes("For anyone in the company")'),
      true,
    )
  },
  LONG,
)
