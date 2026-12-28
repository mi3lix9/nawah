// Nothing stays a skeleton for ever: what didn't load says so, and Try again brings it.
import { afterAll, expect } from "bun:test"
import { open, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

const shows = (app: App, text: string) =>
  until(text, () => app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(text)})`))
const mended = (app: App) => app.read("nawahFake.trouble.all = null; nawahFake.trouble.hold.clear(); return true")

/** The address of the Room `general`, which the fake server names itself. */
const general = async () => {
  const app = await open("/g/g_team", 390, 844)
  await app.tap("general")
  return until("the Room", async () => /^\/g\/g_team\/r\/[^?]+/.exec(await app.path())?.[0])
}

for (const [path, title, then] of [
  ["/g/g_team", "The Rooms didn't load", "general"],
  ["/g/g_team/settings", "This page didn't load", "Banned people"],
  ["/g/g_team/settings/members", "The Members didn't load", "Omar"],
  ["/g/g_team/settings/roles", "This page didn't load", "Admin"],
  ["/settings/devices", "This didn't load", "This device"],
  ["/stories", "didn't load", "Archive"],
  ["/contacts/p_omar", "This didn't load", "Omar"],
] as const)
  test(
    `${path}: a server that breaks is said, and Try again works`,
    async () => {
      const app = await open(`${path}?net=error`, 390, 844)
      await shows(app, title)
      await mended(app)
      await app.tap("Try again")
      await shows(app, then)
      expect(await app.has("Try again")).toBe(false)
    },
    LONG,
  )

test(
  "a Room opened by its address says so too, and has the way back",
  async () => {
    const app = await open(`${await general()}?net=error`, 390, 844)
    await shows(app, "The messages didn't load")
    expect(await app.has("Back")).toBe(true)
    await mended(app)
    await app.tap("Try again")
    await until("the message box", () =>
      app.read<boolean>('return pane("main").querySelector("[role=textbox]") !== null'),
    )
  },
  LONG,
)

test(
  "a server that never answers is given up on, and Try again works",
  async () => {
    const app = await open("/g/g_team?wait=groups.get", 390, 844)
    await shows(app, "The Rooms didn't load")
    await mended(app)
    await app.tap("Try again")
    await shows(app, "general")
  },
  LONG,
)

test(
  "Pinned, Threads and a sticker pack say when they didn't load",
  async () => {
    const room = await general()
    for (const [side, title] of [
      ["pins", "The pinned messages didn't load"],
      ["threads", "The Threads didn't load"],
    ]) {
      const app = await open(`${room}?fail=messages.pinned,threads.inConversation&side=${side}`, 390, 844)
      await shows(app, title!)
      expect(await app.has("Try again")).toBe(true)
    }
    const pack = await open(
      `/stickers/sp_${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}?fail=stickers.pack`,
      390,
      844,
    )
    await shows(pack, "Try again")
    // Not a pack's address at all: asking again wouldn't help.
    const nope = await open("/stickers/nope", 390, 844)
    await shows(nope, "This pack was deleted")
    expect(await nope.has("Try again")).toBe(false)
    for (const id of ["x", "tp_nothing"]) {
      const template = await open(`/bots/t/${id}`, 390, 844)
      await shows(template, "This template isn't there")
      expect(await template.has("Try again")).toBe(false)
    }
  },
  LONG,
)

test(
  "in the strip beside a Group's Rooms, chats that didn't load are a button, not words cut off",
  async () => {
    const app = await open("/g/g_team?net=error", 1440, 900)
    await shows(app, "The Rooms didn't load")
    const words =
      'return [...document.querySelectorAll("[role=alert] h2")].filter((e) => e.checkVisibility()).map((e) => e.textContent).join()'
    expect(await app.read<string>(words)).toBe("The Rooms didn't load")
    // In sight: the strip clips what is wider than it.
    expect(
      await app.read<boolean>(
        'const e = document.querySelector("[aria-label=\\"Load your chats again\\"]"), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))',
      ),
    ).toBe(true)
    await mended(app)
    await app.tap("Load your chats again")
    await until("a chat in the strip", () =>
      app.read<boolean>('return document.querySelectorAll("[data-rail] [role=listitem] a").length > 3'),
    )
  },
  LONG,
)
