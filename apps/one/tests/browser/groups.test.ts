import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, SLIDE, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 30_000
type App = Awaited<ReturnType<typeof open>>

const shows = (app: App, text: string) =>
  until(text, () => app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(text)})`))
const focus = (app: App) => app.read<string>('return document.activeElement.getAttribute("aria-label") ?? ""')

test(
  "a first Group: a name, Enter, and a link to send",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("New Chat")
    await until("the Group tab", () =>
      app.read<boolean>(
        'const tab = [...document.querySelectorAll("[role=tab]")].find((e) => e.textContent === "Group"); tab?.click(); return tab !== undefined',
      ),
    )
    await until("the name's field", () => app.read<boolean>('return document.activeElement.tagName === "INPUT"'))
    await app.view.type("Hiking Friends")
    await app.key("Enter")
    await shows(app, "It's just you here")
    await app.tap("Send an invite link")
    await shows(app, "/join/")
  },
  LONG,
)

test(
  "Back in Group settings goes up a page at a time, then to where it was opened",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await app.tap("🎨design")
    await sleep(SLIDE)
    const room = await app.path()
    await app.tap("design, Room settings")
    await until("the Room's settings", async () => (await app.path()).includes("/settings/rooms/r_"))
    for (const to of ["/g/g_team/settings/rooms", "/g/g_team/settings", room]) {
      await sleep(SLIDE)
      await app.tap("Back")
      await comes(app.path, to)
    }
  },
  LONG,
)

test(
  "a Room moved into the next Section keeps the focus on its arrow",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 1440, 900)
    await app.tap("Change the order")
    await app.tap("Move releases up")
    await sleep(400)
    expect(await focus(app)).toBe("Move releases up")
  },
  LONG,
)

test(
  "someone without a role reads why, and has no switches",
  async () => {
    const app = await open("/g/g_team/settings/roles/ro_g_team_admin?as=member", 390, 844)
    await shows(app, "You can look, but not change this.")
    expect(await app.read<number>('return pane("main").querySelectorAll("[role=switch]").length')).toBe(0)
  },
  LONG,
)

test(
  "a page whose data didn't come says so, and never waits forever",
  async () => {
    for (const [page, call, title] of [
      ["tasks", "automations.inGroup", "The tasks didn't load"],
      ["connections", "connections.list", "The Connections didn't load"],
    ]) {
      const app = await open(`/g/g_team/settings/${page}?fail=${call}`, 390, 844)
      await shows(app, title!)
      expect(await app.has("Try again")).toBe(true)
    }
  },
  LONG,
)
