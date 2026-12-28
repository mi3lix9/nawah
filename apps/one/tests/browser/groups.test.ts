import { afterAll, expect } from "bun:test"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

const shows = (app: App, text: string) =>
  until(text, () => app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(text)})`))
const focus = (app: App) => app.read<string>('return document.activeElement.getAttribute("aria-label") ?? ""')

test(
  "a first Group: a name, Enter, and a link to send",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("New Chat")
    await app.tap("New Group")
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
    await app.tap("More about this chat")
    await app.pick("Room settings")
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
    await comes(() => focus(app), "Move releases up")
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

/** The fake server, from the page: its first Section with two Rooms or more, closed to everyone but Omar. */
const CLOSED = `
  const db = nawahFake
  const inside = (s) => [...db.rooms.values()].filter((r) => r.sectionId === s.id)
  const section = [...db.sections.values()].find((s) => s.groupId === "g_team" && inside(s).length > 1)
  const [room] = inside(section)
  const all = db.roleBook.list("g_team").find((r) => r.everyone).id
  const at = { kind: "section", id: section.id }
  db.roleBook.overwritesSet(at, { kind: "role", id: all }, [], ["ViewRoom"])
  db.roleBook.overwritesSet(at, { kind: "member", id: "p_omar" }, ["ViewRoom"], [])
`
const text = (app: App) => app.read<string>("return document.body.innerText.replace(/[\u2068\u2069]/g, '')")

test(
  "a Room in a closed Section says so, and moving it out asks first, naming everyone",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 390, 844)
    const room = await app.read<string>(`${CLOSED} return room.name`)
    const icon = await app.read<string>(
      `return [...nawahFake.rooms.values()].find((r) => r.name === "${room}").icon ?? ""`,
    )
    await app.tap(`${icon}${room}`)
    await shows(app, "Only some people")
    await app.tap("Section")
    await app.tap("No Section")
    await shows(app, "Move the Room?")
    expect(await text(app)).toContain(`Everyone in the Group will see #${room}`)
    await app.tap("Cancel")
    await sleep(SLIDE)
    expect(
      await app.read<boolean>(
        `return [...nawahFake.rooms.values()].find((r) => r.name === "${room}").sectionId !== null`,
      ),
    ).toBe(true)
    await app.tap("Who can see it")
    await shows(app, "Omar")
    // Who sees it anyway isn't offered.
    await app.tap("Add a role or a person")
    await shows(app, "Hassan Kareem")
    const offered = await app.read<string>('return document.querySelector("[role=dialog]").innerText')
    expect(offered.includes("Admin") || offered.includes("Hussein") || offered.includes("Omar")).toBe(false)
  },
  LONG,
)

test(
  "deleting a closed Section says that everyone gets its Rooms",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 390, 844)
    const name = await app.read<string>(`${CLOSED} return section.name`)
    await app.tap(`Change the Section ${name}`)
    await app.tap("Delete Section")
    await shows(app, "Delete this Section?")
    await until("who gains them", async () => (await text(app)).includes("Everyone in the Group will see #"))
  },
  LONG,
)

test(
  "closing a Room asks on every way to the switch",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 390, 844)
    await app.tap("🎨design")
    await app.tap("Who can see it")
    await app.tap("Only some people")
    await shows(app, "Change who sees it?")
    expect(await text(app)).toContain("Nobody will see #design any more, except the owner")
    await app.tap("Cancel")
    await sleep(SLIDE)
    await app.tap("Back")
    await app.tap("What people can do here")
    await app.tap("See Rooms and read them")
    await app.tap("No, not here")
    await shows(app, "Change who sees it?")
    await app.tap("Cancel")
    const role = await open("/g/g_team/settings/roles/ro_g_team_everyone", 390, 844)
    await role.tap("See Rooms and read them")
    await shows(role, "will no longer see any Room")
  },
  LONG,
)

test(
  "someone after the first 500 is found, and nothing gives a wrong number",
  async () => {
    const app = await open("/g/g_big/settings/members?big", 1440, 900)
    await shows(app, "Members · 1,248")
    await app.read('pane("main").querySelector("input").focus(); return true')
    await app.type("runner900")
    await shows(app, "Noor Badawi 6")
    await shows(app, "Members · 1")
    const nav = await open("/g/g_big/settings?big", 390, 844)
    await shows(nav, "1,248")
    await nav.tap("Delete Group")
    await shows(nav, "Everyone loses it now")
    const roles = await open("/g/g_big/settings/roles?big", 390, 844)
    await shows(roles, "Admin")
    expect(await text(roles)).not.toContain("1 person")
  },
  LONG,
)

test(
  "someone leaving a Group of more than 500 leaves the list and the total",
  async () => {
    const app = await open("/g/g_big/settings/members?big", 1440, 900)
    await shows(app, "Members · 1,248")
    await app.read('nawahFake.removeMemberUnchecked("g_big", "p_run900"); return true')
    await shows(app, "Members · 1,247")
  },
  LONG,
)

/** I hold no role; everyone may do these too. */
const everyoneMay = (...flags: ReadonlyArray<string>) => `
  const list = nawahFake.roleBook.rolesOf("g_team")
  list[0] = { ...list[0], permissions: ${JSON.stringify(flags)}.concat(["ViewRoom"]) }
  nawahFake.emitGroup("g_team")
  return true`

test(
  "managing Bots alone doesn't offer to remove one, and says what is missing",
  async () => {
    const app = await open("/g/g_team/settings?as=member", 390, 844)
    await app.read(everyoneMay("ManageBots"))
    await app.tap("Bots")
    await shows(app, "Removing a Bot needs two permissions")
    expect(await app.has("Remove")).toBe(false)
  },
  LONG,
)

test(
  "changing the Group opens the invite links, without making one",
  async () => {
    const app = await open("/g/g_team/settings?as=member", 390, 844)
    await app.read(everyoneMay("ManageGroup"))
    const links = () => app.read<number>("return nawahFake.invites.size")
    const before = await links()
    await app.tap("Invite link")
    await shows(app, "You can see and stop every link")
    await sleep(300)
    expect(await links()).toBe(before)
  },
  LONG,
)

test(
  "a tag finds its Post behind many newer ones",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 390, 844)
    const tag = await app.read<string>(`
      const db = nawahFake
      const room = [...db.rooms.values()].find((r) => r.groupId === "g_team" && r.kind === "forum")
      const list = db.messages.get(room.conversationId)
      const post = list.find((m) => m.threadRootId === null)
const old = Date.now() - 400 * 86_400_000
      const seq = list.at(-1).seq + 1
      const add = (id, at, threadTitle, tags) => list.push({ ...post, id, seq: seq + at, threadTitle, tags, createdAt: old + at, lastReplyAt: old + at, replyCount: 0, threadClosedAt: null })
      db.messages.set(room.conversationId, list)
      list.forEach((m, i) => { list[i] = { ...m, tags: [] } })
      add("m_old", 0, "The oldest question", [room.tags[1].id])
      for (let i = 1; i <= 120; i++) add("m_new" + i, i, "Newer " + i, [])
      return room.tags[1].name`)
    await app.tap("Back")
    await sleep(SLIDE)
    await app.read(
      'history.pushState(null, "", "/g/g_team"); dispatchEvent(new PopStateEvent("popstate")); return true',
    )
    await until("the forum", () =>
      app.read<boolean>(
        'const a = [...document.querySelectorAll("a")].find((e) => seen(e) && e.textContent.includes("help-desk")); a?.click(); return a !== undefined',
      ),
    )
    await app.tap("Tags")
    await app.read(
      `const o = [...document.querySelectorAll("[role^=menuitem]")].find((e) => e.textContent.includes(${JSON.stringify(tag)})); o.click(); return true`,
    )
    await shows(app, "The oldest question")
  },
  LONG,
)

test(
  "two tags taken away one right after the other both go",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 390, 844)
    await app.tap("help-desk")
    await until("the tags", () => app.has("Remove the tag"))
    const count = () =>
      app.read<number>(
        'return [...nawahFake.rooms.values()].find((r) => r.groupId === "g_team" && r.kind === "forum").tags.length',
      )
    const before = await count()
    await app.read(
      '[...document.querySelectorAll("button")].filter((e) => (e.getAttribute("aria-label") ?? "").startsWith("Remove the tag")).slice(0, 2).forEach((b) => b.click()); return true',
    )
    await comes(count, before - 2)
  },
  LONG,
)

test(
  "someone who gives roles but can't do everything has no way to close a Room to everyone",
  async () => {
    const app = await open("/g/g_team/settings/roles/ro_g_team_everyone?as=member", 390, 844)
    await app.read(everyoneMay("ManageRoles", "ManageRooms"))
    await shows(app, "can turn this off")
    const sees = (body: string) =>
      app.read<boolean>(
        `const e = [...pane("main").querySelectorAll("[role=switch], label, button, div")].find((x) => (x.getAttribute("aria-label") ?? "") === "See Rooms and read them" || (x.matches("[role=switch]") && x.closest("label, li, div")?.textContent.startsWith("See Rooms"))); ${body}`,
      )
    expect(await sees('return e?.disabled === true || e?.getAttribute("aria-disabled") === "true"')).toBe(true)
    const room = await open("/g/g_team/settings/rooms?as=member", 390, 844)
    await room.read(everyoneMay("ManageRoles", "ManageRooms"))
    await room.tap("🎨design")
    await room.tap("What people can do here")
    await room.tap("See Rooms and read them")
    await shows(room, "Anyone else would lose sight of the Room.")
    expect(await room.has("No, not here")).toBe(false)
  },
  LONG,
)

test(
  "a permission someone else changes shows on the open page",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 390, 844)
    await app.tap("🎨design")
    await app.tap("What people can do here")
    await shows(app, "Add reactions")
    expect(await text(app)).not.toContain("No, not here")
    await app.read(`
      const room = [...nawahFake.rooms.values()].find((r) => r.name === "design")
      const all = nawahFake.roleBook.list("g_team").find((r) => r.everyone).id
      nawahFake.roleBook.overwritesSet({ kind: "room", id: room.id }, { kind: "role", id: all }, [], ["React"])
      return true`)
    await shows(app, "No, not here")
  },
  LONG,
)

test(
  "a system message setting leaves the other as someone else set it meanwhile",
  async () => {
    const app = await open("/g/g_team/settings/messages", 390, 844)
    await shows(app, "Admins only")
    const now = () => app.read<string>('return JSON.stringify(nawahFake.systemMessages("g_team"))')
    await app.read(
      'const s = nawahFake.systemMessages("g_team"); nawahFake.setSystemMessages("g_team", s.joinRoomId, "none"); return true',
    )
    await app.tap("When someone joins")
    await app.tap("Don't show")
    await comes(now, JSON.stringify({ joinRoomId: null, showRemover: "none" }))
  },
  LONG,
)

test(
  "a Forum opens at its newest Post, shows a newer one, and leaves somebody who reads further down where they are",
  async () => {
    const app = await open("/g/g_team", 844, 390)
    const add = (title: string, n: number) =>
      app.read(`
        const db = nawahFake
        const room = [...db.rooms.values()].find((r) => r.groupId === "g_team" && r.kind === "forum")
        for (let i = 1; i <= ${n}; i++) {
          const at = Date.now()
          const m = db.insertMessage({ conversationId: room.conversationId, authorId: "p_hussein", body: "Text" })
          const post = { ...m, threadTitle: ${JSON.stringify(title)} + i, lastReplyAt: at + i }
          const all = db.messages.get(room.conversationId)
          all[all.findIndex((x) => x.id === m.id)] = post
          db.emit({ _tag: "MessageUpserted", message: post })
        }
        return true`)
    const LIST = `const at = [...document.querySelectorAll("[data-post]")]; let list = at[0]; while (list && !(list.scrollHeight > list.clientHeight + 4 && ["auto", "scroll"].includes(getComputedStyle(list).overflowY))) list = list.parentElement;`
    const top = () => app.read<number>(`${LIST} return list ? Math.round(list.scrollTop) : -1`)
    const place = (title: string) =>
      app.read<number>(
        `${LIST} return Math.round(at.find((e) => e.textContent.includes(${JSON.stringify(title)})).getBoundingClientRect().top)`,
      )
    await app.tap("help-desk")
    await shows(app, "Photos don't load on Android")
    await sleep(SLIDE)
    expect(await top()).toBe(0)
    await add("Newer ", 8)
    await shows(app, "Newer 8")
    await sleep(SLIDE)
    expect(await top()).toBe(0)
    // A wheel, as somebody would.
    const at = await app.read<{ x: number; y: number }>(
      `${LIST} const r = list.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`,
    )
    await app.view.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: 300 })
    await sleep(SLIDE)
    expect(await top()).toBeGreaterThan(200)
    const was = await place("Newer 5")
    await add("Newest ", 1)
    await sleep(SLIDE)
    expect(Math.abs((await place("Newer 5")) - was)).toBeLessThanOrEqual(1)
  },
  LONG,
)

test(
  "my status, notifications and theme are two presses from Group settings, on every page of it and at both widths",
  async () => {
    const cases = [
      ["/g/g_team/settings", 390],
      ["/g/g_team/settings/rooms", 390],
      ["/g/g_team/settings/messages", 320],
      ["/g/g_team/settings/rooms", 1440],
    ] as const
    for (const [path, width] of cases) {
      const app = await open(path, width, 844)
      await app.tap("My account")
      await until("the theme", () => app.has("Dark"))
      await until("the notifications", () => app.has("Notifications"))
      await app.tap("🍽️")
      const chip =
        'return [...document.querySelectorAll("[role=dialog] button[aria-pressed=true]")].map((e) => e.textContent).join()'
      await comes(async () => (await app.read<string>(chip)).includes("🍽️"), true)
      // Where I was, under it.
      expect(await app.path()).toContain(path)
    }
  },
  LONG,
)

test(
  "a Group I delete says so once, with Undo",
  async () => {
    const app = await open("/g/g_team/settings", 390, 844)
    await app.tap("Delete Group")
    await sleep(SLIDE)
    await app.read(
      '[...document.querySelectorAll("[data-surface] button")].find((e) => e.textContent === "Delete Group").click()',
    )
    await until("the notice", () => app.has("Undo"))
    await sleep(SLIDE)
    expect(await app.read<number>('return document.querySelectorAll("[data-notice]").length')).toBe(1)
  },
  LONG,
)

test(
  "with reduced motion a page of Group settings leaves the list at its top when its row is in sight",
  async () => {
    const app = await open("/", 1440, 900)
    await app.view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    })
    await app.view.navigate(await app.read<string>("return location.origin + '/g/g_team/settings/roles?fake=1'"))
    await until("the list", () => app.has("Banned people"))
    await sleep(SLIDE)
    expect(
      await app.read<number>(
        'return [...document.querySelectorAll("[aria-current]")].map((e) => e.closest(".overflow-y-auto")?.scrollTop ?? 0).reduce((a, b) => Math.max(a, b), 0)',
      ),
    ).toBe(0)
  },
  LONG,
)
