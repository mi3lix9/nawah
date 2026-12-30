import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

const focus = (app: App) =>
  app.read<string>(
    'const e = document.activeElement; return e === document.body ? "nothing" : (e.getAttribute("aria-label") ?? e.textContent)',
  )
const sheets = (app: App) => app.read<number>('return document.querySelectorAll("[data-surface]").length')
const isOn = (app: App, name: string) =>
  app.read<string>(`return named(${JSON.stringify(name)})?.getAttribute("aria-checked") ?? "none"`)
const theme = (app: App) => app.read<string>("return document.documentElement.dataset.theme")
/** Presses these one after the other: what a person counts. */
const press = async (app: App, ...names: ReadonlyArray<string>) => {
  for (const name of names) await app.tap(name)
}
const inChat = async (width: number, height: number) => {
  const app = await open("/", width, height)
  await app.tap("Mama, ")
  await sleep(900)
  return app
}

test(
  "from a chat, status, Do not disturb, notifications and theme take three presses with one pane",
  async () => {
    const app = await inChat(390, 844)
    await press(app, "More", "My account", "Dark")
    await comes(() => theme(app), "dark")
    expect(await isOn(app, "Do not disturb")).toBe("false")
    await app.tap("Do not disturb")
    await comes(() => isOn(app, "Do not disturb"), "true")
    await app.tap("Notifications")
    await comes(() => isOn(app, "Notifications"), "false")
    await app.tap("🗓️ In a meeting")
    await until("the status", () => app.read<boolean>('return named("Clear status") !== undefined'))
    // The focus goes back to what opened it.
    await app.key("Escape")
    await comes(() => sheets(app), 0)
    await comes(() => focus(app), "More about this chat")
  },
  LONG,
)

test(
  "from a chat beside the list they take two: my photo, then the change",
  async () => {
    const app = await inChat(1440, 900)
    await press(app, "My account", "Dark")
    await comes(() => theme(app), "dark")
    await app.key("Escape")
    await comes(() => sheets(app), 0)
    await comes(() => focus(app).then((f) => f.startsWith("My account")), true)
  },
  LONG,
)

test(
  "Do not disturb leaves my status and its end alone",
  async () => {
    const app = await open("/settings", 390, 844)
    const row = () => app.read<string>('return named("🗓️In a meeting")?.textContent ?? ""')
    await app.read('nawahFake.setStatus({ emoji: "🗓️", text: "In a meeting", until: Date.now() + 3600000 }, false)')
    await until("the end", async () => (await row()).includes("Until") && !(await row()).includes("clear"))
    const before = await row()
    await app.tap("Do not disturb")
    await comes(() => isOn(app, "Do not disturb"), "true")
    expect(await row()).toBe(before)
  },
  LONG,
)

/** Every sheet of Settings: where it is, what opens it. */
const SHEETS: ReadonlyArray<readonly [path: string, opener: string]> = [
  ["/settings/profile", "Handle"],
  ["/settings/profile", "See my profile"],
  ["/settings/profile", "StatusNone"],
  ["/settings/theme", "Copy or paste"],
  ["/settings/theme", "My bubbles: Another"],
  ["/settings/theme", "Wallpaper colors"],
  ["/settings/folders", "New Folder"],
  ["/settings/stickers", "New pack"],
  ["/settings/stories", "Close friends"],
  ["/settings/privacy-photo", "Add people"],
  ["/settings/blocked", "Block someone"],
  ["/settings/devices", "Change my password"],
  ["/settings/devices", "Sign out all"],
  ["/settings/bots", "Connect a computer"],
  ["/settings/server-settings", "Who can sign up"],
  ["/settings/server-words", "Added by you"],
  ["/settings/status-rules", "Choose a ready one"],
]
for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const)
  test(`every sheet gives the focus back to its button at ${width}`, async () => {
    const one = async ([path, opener]: (typeof SHEETS)[number]) => {
      const app = await open(path, width, height)
      await app.tap(opener)
      await comes(() => sheets(app), 1)
      await sleep(300)
      await app.key("Escape")
      await comes(() => sheets(app), 0)
      expect([path, opener, (await focus(app)).includes(opener)]).toEqual([path, opener, true])
      app.view.close()
    }
    for (let i = 0; i < SHEETS.length; i += 4) await Promise.all(SHEETS.slice(i, i + 4).map(one))
  }, 90_000)

test(
  "a change that doesn't save goes back, says so, and can be tried again",
  async () => {
    const app = await open("/settings/privacy?fail=privacy.setReadReceipts", 390, 844)
    await app.tap("Read receipts")
    await until("the error", () => app.read<boolean>("return document.querySelector('[role=alert]') !== null"))
    expect(await isOn(app, "Read receipts")).toBe("true")
    await app.read("nawahFake.trouble.fail.clear()")
    await app.tap("Try again")
    await comes(() => isOn(app, "Read receipts"), "false")
    await comes(() => app.read<boolean>("return document.querySelector('[role=alert]') === null"), true)
  },
  LONG,
)

test(
  "my devices are listed, and one signs out after it asks",
  async () => {
    const app = await open("/settings/devices", 390, 844)
    await press(app, "Sign out Firefox on Linux", "Sign out")
    await comes(() => app.has("Sign out Firefox on Linux"), false)
    expect(await app.has("Sign out Chrome on Windows")).toBe(true)
  },
  LONG,
)

test(
  "a Folder moves with Alt and an arrow, and keeps the focus",
  async () => {
    const app = await open("/settings/folders", 1440, 900)
    const order = () =>
      app.read<string>(
        `return [...document.querySelectorAll('[data-pane="main"] button[aria-label^="Move"][aria-label$="up"]')].map((b) => b.getAttribute("aria-label")).join()`,
      )
    await until("the Folders", async () => (await order()) !== "")
    expect(await order()).toBe("Move Work up,Move Family up,Move Tech up")
    await app.read(`named("Move Work down").focus()`)
    await app.view.press("ArrowDown", { modifiers: ["Alt"] })
    await comes(order, "Move Family up,Move Work up,Move Tech up")
    await comes(() => focus(app), "Move Work down")
  },
  LONG,
)

test(
  "a ready rule set is turned on, and its rule changes as I go",
  async () => {
    const app = await open("/settings/status-rules", 390, 844)
    await press(app, "Choose a ready one", "😴Sleep", "Turn on these rules")
    await comes(() => app.path().then((p) => p.split("?")[0]!), "/settings/status-rules")
    await press(app, "😴Sleep", "😴Sleeping", "Show me as Away")
    await comes(() => app.read<boolean>("return nawahFake.statusRules.groups[0].rules[0].set.away"), true)
  },
  LONG,
)

test(
  "Do not disturb gets an end, and turning it on again has none",
  async () => {
    const app = await open("/settings", 390, 844)
    await press(app, "Do not disturb", "Ends", "For 1 hour")
    await comes(() => sheets(app), 0)
    const left = await app.read<number>("return (nawahFake.status.get(nawahFake.meId).dndUntil - Date.now()) / 60000")
    expect(Math.round(left)).toBe(60)
    expect(await app.read<string>('return named("Ends").textContent')).not.toContain("turn it off")
    await comes(() => focus(app).then((f) => f.startsWith("Ends")), true)
    await press(app, "Ends", "Turn it off")
    await comes(() => isOn(app, "Do not disturb"), "false")
    await app.tap("Do not disturb")
    await until("the end", () => app.read<boolean>('return named("Ends")?.textContent.includes("turn it off")'))
  },
  LONG,
)

test(
  "my invite link comes from My account, and a new one replaces it",
  async () => {
    const app = await open("/", 390, 844)
    await press(app, "My account", "Invite someone")
    const link = () =>
      app.read<string>(
        `return [...document.querySelectorAll("[data-surface] bdi")].map((e) => e.textContent).find((x) => x.includes("/u/")) ?? ""`,
      )
    await until("the link", link)
    const before = await link()
    await press(app, "Make a new link", "Make a new link")
    await comes(async () => (await link()) !== before && (await link()) !== "", true)
  },
  LONG,
)

test(
  "chats that tell me something else are listed, and change back",
  async () => {
    const app = await open("/settings/notifications", 390, 844)
    await until("the page", () =>
      app
        .has("All messages in every chat")
        .then((x) => x || app.read<boolean>('return document.body.textContent.includes("All messages in every chat")')),
    )
    await app.read(`
      const g = [...nawahFake.groups.values()].find((x) => x.name === "Nawah Team")
      const room = [...nawahFake.rooms.values()].find((r) => r.groupId === g.id && r.name === "design") ?? [...nawahFake.rooms.values()].find((r) => r.groupId === g.id)
      nawahFake.chats.setLevel({ _tag: "Group", id: g.id }, "mentions")
      nawahFake.chats.setLevel({ _tag: "Conversation", id: room.conversationId }, "nothing")`)
    await app.tap("NTNawah TeamMentions")
    await app.tap("Nothing")
    await until("Nothing", () => app.has("NTNawah TeamNothing"))
    await app.tap("Change back: Nawah Team")
    await comes(() => app.has("NTNawah TeamNothing"), false)
    await app.tap("Change back: Nawah Team ›")
    await until("none", () =>
      app.read<boolean>('return document.body.textContent.includes("All messages in every chat")'),
    )
  },
  LONG,
)

test(
  "a choice that didn't save goes back and offers Try again",
  async () => {
    const app = await open("/settings/feed?fail=feed.setPrefs", 390, 844)
    await app.tap("Never")
    await until("Try again", () => app.read<boolean>('return named("Try again") !== undefined'))
    expect(await isOn(app, "Never")).toBe("false")
  },
  LONG,
)

test(
  "Focusing says that it turns on Do not disturb, and another suggestion takes it back",
  async () => {
    const app = await open("/settings", 390, 844)
    const says = () => app.read<boolean>('return document.body.textContent.includes("Do not disturb turns on too")')
    await press(app, "Set a status", "🎧")
    await comes(says, true)
    await app.tap("🗓️")
    await comes(says, false)
    await app.tap("Set status")
    await comes(() => sheets(app), 0)
    expect(await isOn(app, "Do not disturb")).toBe("false")
  },
  LONG,
)

test(
  "the list says when this device blocks notifications",
  async () => {
    const app = await open("/settings", 390, 844)
    await app.read('Object.defineProperty(Notification, "permission", { configurable: true, get: () => "denied" })')
    const row = () => app.read<string>('return named("Notifications")?.textContent ?? ""')
    await app.tap("Notifications")
    await until("the note", () =>
      app.read<boolean>('return document.body.textContent.includes("This device blocks them")'),
    )
    await app.tap("Back")
    await until("Blocked", async () => (await row()).includes("Blocked"))
  },
  LONG,
)

test(
  "a page opened by its address isn't empty while the app starts",
  async () => {
    const app = await open("/settings/privacy?wait=privacy.get", 390, 844)
    await until("the skeleton", () =>
      app.read<boolean>('return document.querySelector("[data-pane=main] section[aria-label=Settings]") !== null'),
    )
  },
  LONG,
)

test(
  "after the first person is blocked the focus is still on the page",
  async () => {
    const app = await open("/settings/blocked", 390, 844)
    await press(app, "Block someone", "HKHassan", "Block 1")
    await comes(() => sheets(app), 0)
    await until("the person", () => app.read<boolean>('return named("Unblock Hassan") !== undefined'))
    await comes(() => focus(app), "Block someone")
  },
  LONG,
)

test(
  "notifications in this browser turn on, also after Not now, and off again",
  async () => {
    const app = await open("/settings/notifications", 390, 844)
    await app.read(`let now = "default"
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => now })
      Notification.requestPermission = async () => (now = "granted")
      let made = null
      const sub = { options: {}, toJSON: () => ({ endpoint: "https://push.example.com/x", keys: { p256dh: "a", auth: "b" } }), unsubscribe: async () => ((made = null), true) }
      PushManager.prototype.subscribe = async () => (made = sub)
      PushManager.prototype.getSubscription = async () => made
      globalThis.subscribed = () => made !== null`)
    await comes(() => isOn(app, "This device"), "false")
    await app.tap("This device")
    await comes(() => isOn(app, "This device"), "true")
    expect(await app.read<boolean>("return subscribed()")).toBe(true)
    await app.tap("This device")
    await comes(() => isOn(app, "This device"), "false")
    await comes(() => app.read<boolean>("return subscribed()"), false)
    expect(await app.read<number>("return nawahFake.push.devices.filter((d) => d.current).length")).toBe(0)
  },
  LONG,
)

test("a handle that can't be saved says what to do, not what went wrong inside", async () => {
  const app = await open("/settings/profile?fail=me.update", 390, 844)
  await app.tap("Handle")
  await until("the field", () => app.read<boolean>('return document.activeElement?.tagName === "INPUT"'))
  await app.type("_new")
  await app.key("Enter")
  await comes(
    () =>
      app.read<string>(
        'return document.querySelector("[data-surface] [role=alert], [data-surface] .text-danger")?.textContent ?? ""',
      ),
    "Your handle didn't change. Check your connection and press Save again.",
  )
}, 90_000)

test("1440: the first Tab stop beside a settings page skips to the page", async () => {
  const app = await open("/settings/privacy", 1440, 900)
  await until("the page", () => app.has("Blocked people"))
  await app.key("Tab")
  await comes(() => app.read<string>("return document.activeElement.textContent"), "Skip to the page")
  await app.key("Enter")
  await comes(() => app.read<boolean>('return pane("main").contains(document.activeElement)'), true)
}, 90_000)

test(
  "a pack that is deleted while its sheet is open leaves the focus near where it was",
  async () => {
    const app = await open("/settings/stickers", 390, 844)
    await app.tap("Shape crew")
    await until("the sheet", async () => (await sheets(app)) === 1)
    await sleep(500)
    await app.read(
      'const [id] = [...nawahFake.stickers.packs].find(([, p]) => JSON.stringify(p).includes("Shape crew")); nawahFake.stickers.deletePack(id)',
    )
    await until("the note", () => app.read<boolean>('return document.body.innerText.includes("This pack was deleted")'))
    await app.key("Escape")
    await comes(async () => (await focus(app)).startsWith("Desk signs"), true)
  },
  LONG,
)

test(
  "My account stays inside the window when Do not disturb adds a row to it",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("My account")
    await sleep(700)
    await app.tap("Do not disturb")
    await until("the row", () => app.read<boolean>('return document.body.innerText.includes("When I turn it off")'))
    await sleep(400)
    const below = await app.read<number>(
      'return document.querySelector("[data-surface]").getBoundingClientRect().bottom - innerHeight',
    )
    expect(below).toBeLessThanOrEqual(0)
  },
  LONG,
)

test(
  "each wallpaper's tile shows its own colors, by day and by night",
  async () => {
    for (const scheme of ["Light", "Dark"]) {
      const app = await open("/settings/theme", 1440, 900)
      await app.tap(scheme)
      await sleep(400)
      const looks = await app.read<ReadonlyArray<string>>(
        'return [...document.querySelectorAll("[role=radiogroup][aria-label=Wallpaper] [role=radio]")].map((e) => [e, ...e.querySelectorAll("*")].map((x) => x.style.background).find((x) => x.includes("gradient")) ?? "").filter(Boolean)',
      )
      expect(looks.length).toBeGreaterThan(10)
      expect(new Set(looks).size).toBe(looks.length)
    }
  },
  LONG,
)

test(
  "what is wrong with a field is in sight in a low window",
  async () => {
    const app = await open("/settings/theme", 844, 390)
    await app.tap("Copy or paste a theme")
    await until("the field", () =>
      app.read<boolean>('return document.querySelector("[data-surface] textarea") !== null'),
    )
    await sleep(600)
    await app.read('document.querySelector("[data-surface] textarea").focus()')
    await app.type("hello")
    await app.tap("Use this theme")
    await until("the error", () =>
      app.read<boolean>('return document.querySelector("[data-surface] [role=alert]") !== null'),
    )
    await comes(
      () =>
        app.read<boolean>(
          'const e = document.querySelector("[data-surface] [role=alert]"); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2))',
        ),
      true,
    )
  },
  LONG,
)

test(
  "a place saved without a name says so in sight, each time",
  async () => {
    const app = await open("/settings/places/new", 844, 390)
    const seen = () =>
      app.read<boolean>(
        'const e = document.querySelector("[data-pane=main] [role=alert]"); if (!e) return false; const r = e.getBoundingClientRect(); const f = document.querySelector("[data-pane=main] input[aria-invalid]").getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + 4, r.y + r.height / 2)) && document.elementFromPoint(f.x + 20, f.y + 4)?.matches("input[aria-invalid]")',
      )
    for (let i = 0; i < 2; i++) {
      await app.tap("Save this place")
      await comes(seen, true)
    }
  },
  LONG,
)
