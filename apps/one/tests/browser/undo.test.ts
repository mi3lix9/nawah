// What waits behind an Undo, and what is posted or ticked quickly: read from the fake server itself (`nawahFake`), so a
// screen that only looks right fails.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

/** Closes the notice with these words: what waits behind it is sent. */
const letGo = (app: App, words: string) =>
  until(`the notice "${words}"`, () =>
    app.read<boolean>(
      `const n = [...document.querySelectorAll('[role=status] > div')].find((e) => e.textContent.includes(${JSON.stringify(words)}) && e.querySelector('[aria-label=Close]')); n?.querySelector('[aria-label=Close]').click(); return n !== undefined`,
    ),
  )
const undo = (app: App) =>
  app.read(
    `[...document.querySelectorAll('[role=status] button')].find((e) => e.textContent === "Undo").click(); return 1`,
  )
/** Presses a button by its name, all its words (hidden ones too) or a whole line of them, wherever it is; one that shows only on hover too. */
const press = async (app: App, name: string, last = false) => {
  await until(name, () =>
    app.read<boolean>(
      `const all = [...document.querySelectorAll("a, button, [role^=menuitem], [role=radio]")].filter((e) => e.checkVisibility() && !e.closest("[inert]") && (e.getAttribute("aria-label") === ${JSON.stringify(name)} || e.textContent === ${JSON.stringify(name)} || e.innerText.split("\\n").some((x) => x.trim() === ${JSON.stringify(name)}))); const e = all.at(${last ? -1 : 0}); e?.click(); return e !== undefined`,
    ),
  )
  await sleep(350)
}
const topics = (app: App) =>
  app.read<string>('return nawahFake.channels.getRow("ch_dev").channel.topics.map((x) => x.name).join()')
/** How many posts have a Topic. */
const tagged = (app: App) =>
  app.read<number>(
    'const c = nawahFake.channels.getRow("ch_dev").channel; return nawahFake.messages.get(c.conversationId).filter((m) => m.tags?.length).length',
  )
const removeOmar = async (app: App) => {
  await until("Omar", () => app.read<boolean>('return document.querySelector("[data-contact=p_omar]") !== null'))
  await press(app, "Menu of \u2068Omar Haddad\u2069")
  await press(app, "Remove from Contacts")
}
const hasOmar = (app: App) => app.read<boolean>('return nawahFake.contacts.has("p_omar")')

test(
  "someone I remove is removed, also when the list loads again before Undo is over",
  async () => {
    const app = await open("/contacts?friends", 1440, 900)
    await app.read(
      `const r = document.querySelector("[data-contact=p_omar]")?.getBoundingClientRect(); return r?.top ?? 0`,
    )
    await removeOmar(app)
    await press(app, "Feed")
    await press(app, "Contacts")
    await sleep(400)
    expect(await app.read<boolean>('return document.querySelector("[data-contact=p_omar]") === null')).toBe(true)
    await letGo(app, "Omar")
    await comes(() => hasOmar(app), false)
  },
  LONG,
)

test(
  "adding someone back while the removal waits keeps them",
  async () => {
    const app = await open("/contacts?friends", 1440, 900)
    await removeOmar(app)
    await press(app, "Add a person")
    await app.read(`[...document.querySelectorAll("input")].at(-1).focus(); return 1`)
    await app.view.type("omar")
    await press(app, "Add \u2068Omar Haddad\u2069")
    await sleep(6500)
    expect(await hasOmar(app)).toBe(true)
    expect(await app.read<boolean>('return document.querySelector("[data-contact=p_omar]") !== null')).toBe(true)
  },
  LONG,
)

test(
  "Topics: with two deleted, undoing one keeps it and its posts; the other goes after I left the page",
  async () => {
    const app = await open("/feed/ch_dev?side=channel-topics", 1440, 900)
    const before = await tagged(app)
    await press(app, "Delete Tips")
    await press(app, "Delete Jobs")
    await undo(app)
    await sleep(300)
    // Another change meanwhile takes nothing with it.
    await press(app, "Add a Topic")
    await sleep(300)
    expect(await topics(app)).toBe("Releases,Tips,Jobs,New Topic")
    expect(await tagged(app)).toBe(before)
    await press(app, "Contacts")
    await letGo(app, "Topic deleted")
    await comes(() => topics(app), "Releases,Tips,New Topic")
  },
  LONG,
)

test(
  "Topics: a name that can't be saved doesn't hold back a delete",
  async () => {
    const app = await open("/feed/ch_dev?side=channel-topics", 1440, 900)
    await until("the names", () =>
      app.read<boolean>(`return document.querySelector('input[aria-label="Topic name"]') !== null`),
    )
    await app.read(`document.querySelector('input[aria-label="Topic name"]').select(); return 1`)
    await app.key("Backspace")
    await press(app, "Delete Jobs")
    await letGo(app, "Topic deleted")
    await comes(() => topics(app), "Releases,Tips")
  },
  LONG,
)

test(
  "leaving a Channel and joining it again before Undo is over keeps me in it",
  async () => {
    const app = await open("/feed/ch_tech", 1440, 900)
    await press(app, "Channel actions")
    await press(app, "Leave Channel")
    await press(app, "Find a Channel")
    await app.read(`[...document.querySelectorAll("input")].at(-1).focus(); return 1`)
    await app.view.type("techdaily")
    await press(app, "Join Channel")
    await press(app, "Join Channel", true)
    await sleep(6500)
    expect(await app.read<boolean>('return nawahFake.channels.getRow("ch_tech").membership !== null')).toBe(true)
  },
  LONG,
)

const write = async (app: App, words: string) => {
  await press(app, "My story")
  await press(app, "Text")
  await app.read('document.querySelector("[data-stage] textarea").focus(); return 1')
  await app.view.type(words)
  await press(app, "Post Story")
}

test(
  "a Story that failed waits for me while others are posted, a Group's too",
  async () => {
    const app = await open("/?fail=stories.post", 1440, 900)
    await write(app, "First")
    await until("the notice", () => app.read<boolean>('return document.body.innerText.includes("Not posted.")'))
    await app.read("nawahFake.trouble.fail.clear(); return 1")
    await write(app, "Second")
    await until("posted", () => app.read<boolean>('return document.body.innerText.includes("Story posted")'))
    await press(app, "My story")
    expect(
      await app.read<boolean>('return document.querySelector("[data-surface]").innerText.includes("Not posted")'),
    ).toBe(true)
  },
  LONG,
)

test(
  "a post that ends late leaves the Story I began after it",
  async () => {
    const app = await open("/", 1440, 900)
    await app.read('nawahFake.trouble.slow.set("stories.post", 3000); return 1')
    await write(app, "First")
    await app.key("Escape")
    await press(app, "My story")
    await press(app, "Text")
    await app.read('document.querySelector("[data-stage] textarea").focus(); return 1')
    await app.view.type("Second")
    await until("posted", () => app.read<boolean>('return document.body.innerText.includes("Story posted")'))
    await sleep(300)
    expect(await app.read<string>('return document.querySelector("[data-stage] textarea")?.value ?? "closed"')).toBe(
      "Second",
    )
  },
  LONG,
)

test(
  "two quick ticks in Close friends both count",
  async () => {
    const app = await open("/?friends", 1440, 900)
    const saved = () => app.read<string>("return [...nawahFake.storyBook.settings.closeFriends].sort().join()")
    const before = (await saved()).split(",")
    expect(before.length).toBeGreaterThan(1)
    await press(app, "My story")
    await press(app, "Text")
    await press(app, "Change")
    await press(app, "Close friends")
    await press(app, "Choose close friends")
    await app.read(
      `[...document.querySelectorAll("[role=checkbox][aria-checked=true]")].slice(0, 2).forEach((e) => e.click()); return 1`,
    )
    await sleep(500)
    expect((await saved()).split(",").filter(Boolean).length).toBe(before.length - 2)
  },
  LONG,
)

test(
  "who may not see a Story is picked from all my Contacts, also those I have no chat with",
  async () => {
    const app = await open("/?crowd=20", 1440, 900)
    await press(app, "My story")
    await press(app, "Text")
    await press(app, "Change")
    await press(app, "Except")
    // Channels have names too, and aren't people.
    expect(
      await app.read<boolean>('return document.querySelector("[data-surface]").innerText.includes("Tech Daily")'),
    ).toBe(false)
    await app.read(`[...document.querySelectorAll("input")].at(-1).focus(); return 1`)
    await app.view.type("Basim")
    await until("contacts", () => app.read<boolean>(`return document.querySelectorAll("[role=checkbox]").length > 0`))
  },
  LONG,
)

test(
  "a subscriber's profile opens",
  async () => {
    const app = await open("/feed/ch_dev?side=channel-subscribers", 1440, 900)
    // Known only from this list.
    await app.read(
      `nawahFake.crowd(3); const p = [...nawahFake.people.keys()].at(-1); nawahFake.contacts.delete(p); nawahFake.channels.setMember("ch_dev", p, "subscriber"); return 1`,
    )
    await press(app, "Back")
    await app.read(
      `[...document.querySelectorAll("button, a")].find((e) => seen(e) && e.innerText.startsWith("Subscribers")).click(); return 1`,
    )
    await sleep(500)
    const name = await app.read<string>(`return [...nawahFake.people.values()].at(-1).displayName`)
    await press(app, name)
    await comes(() => app.read<boolean>('return document.querySelector("[data-profile]") !== null'), true)
  },
  LONG,
)

test(
  "my own Story can be shared, or copied where the browser can't share",
  async () => {
    const app = await open("/", 390, 844)
    await app.read(
      "Object.defineProperty(navigator, 'share', { value: (d) => { globalThis.shared = d.text; return Promise.resolve() }, configurable: true }); return 1",
    )
    await press(app, "My story")
    await app.read(
      `[...document.querySelectorAll("button")].find((e) => e.innerText.startsWith("Shipping folders")).click(); return 1`,
    )
    await sleep(500)
    await press(app, "Story menu")
    await press(app, "Share")
    await comes(() => app.read<boolean>('return globalThis.shared?.startsWith("Shipping folders") ?? false'), true)
  },
  LONG,
)

test(
  "what arrived while nobody looked is read once somebody does",
  async () => {
    // Not on the Feed yet: what it shows before the tab is hidden would count as seen.
    const app = await open("/contacts", 390, 844)
    await app.read(
      `globalThis.eye = "hidden"; Object.defineProperty(document, "visibilityState", { get: () => eye }); Object.defineProperty(document, "hidden", { get: () => eye === "hidden" }); document.dispatchEvent(new Event("visibilitychange")); return 1`,
    )
    await app.tap("Feed")
    await until("the posts", () => app.read<boolean>('return document.querySelector("[data-post]") !== null'))
    await app.tap("5 new posts")
    await sleep(900)
    const unread = () => app.read<number>(`return nawahFake.channels.getRow("ch_tech").unreadPosts`)
    expect(await unread()).toBeGreaterThan(0)
    await app.read(`eye = "visible"; document.dispatchEvent(new Event("visibilitychange")); return 1`)
    await comes(async () => (await unread()) === 0, true)
  },
  LONG,
)

test(
  "someone removed from a private Channel can be kept out: the old link stops working",
  async () => {
    const app = await open("/feed/ch_dev?side=channel-subscribers", 1440, 900)
    const code = () => app.read<string>('return nawahFake.channels.inviteCode("ch_dev")')
    await app.read(
      'const c = nawahFake.channels; c.update({ ...c.getRow("ch_dev").channel, channelId: "ch_dev", visibility: "private", handle: null }); return 1',
    )
    const before = await code()
    await press(app, "Menu of \u2068Omar Haddad\u2069")
    await press(app, "Remove from Channel")
    expect(await app.read<boolean>('return document.body.innerText.includes("still lets them back in")')).toBe(true)
    await press(app, "Remove and make a new link")
    await comes(async () => (await code()) !== before, true)
    expect(await app.read<boolean>('return nawahFake.channels.members.get("ch_dev").has("p_omar")')).toBe(false)
  },
  LONG,
)

test(
  "a Story deleted while I look at it is gone from my profile",
  async () => {
    const app = await open("/", 1440, 900)
    const me = await app.read<string>("return nawahFake.meId")
    await app.read(
      `history.pushState(null, "", "/contacts/${me}?fake=1"); dispatchEvent(new PopStateEvent("popstate")); return 1`,
    )
    const shown = () => app.read<number>('return document.querySelectorAll("[data-profile] li").length')
    await until("my Stories", async () => (await shown()) > 0)
    const before = await shown()
    await app.read('document.querySelector("[data-profile] li button").click(); return 1')
    await sleep(500)
    await press(app, "Story menu")
    await press(app, "Delete story")
    await press(app, "Delete story", true)
    await comes(shown, before - 1)
  },
  LONG,
)
