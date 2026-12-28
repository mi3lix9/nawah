// What a screen reader is told of the open chat: each thing once, and nothing of what was loaded.
import { afterAll, expect } from "bun:test"
import { open, sleep, SLIDE, stop, test, until } from "./app.ts"
import { type App, LONG, onServer, openChat } from "./talk.ts"

afterAll(stop)

/** Notes what comes into any live region of the page, as a screen reader hears it. */
const listen = (app: App) =>
  app.read(`
    window.heard = []
    const region = (e) => {
      const r = e?.closest("[aria-live], [role=status], [role=alert], [role=log]")
      return !r || r.getAttribute("aria-live") === "off" || r.closest("[inert], [aria-hidden=true]") ? null : r
    }
    const spoken = (e) => (e.innerText ?? e.textContent).replace(/[\\u2066-\\u2069]/g, "").replace(/\\s+/g, " ").trim()
    new MutationObserver((all) => {
      const now = new Set()
      for (const m of all) for (const e of [m.target.nodeType === 1 ? m.target : m.target.parentElement]) { const r = region(e); if (r) now.add(r) }
      for (const m of all) for (const n of m.addedNodes) if (n.nodeType === 1) for (const a of [n, ...n.querySelectorAll("[role=alert]")]) if (a.matches("[role=alert]")) now.add(a)
      for (const r of now) if (spoken(r) !== "" && spoken(r) !== r.lastSaid) { r.lastSaid = spoken(r); window.heard.push(spoken(r)) }
    }).observe(document.body, { childList: true, subtree: true, characterData: true })
    return true`)
const heard = (app: App) => app.read<ReadonlyArray<string>>("return window.heard")
const hears = async (app: App, words: string) => {
  await until(words, async () => (await heard(app)).some((x) => x.includes(words)))
  // What would be said twice comes right after.
  await sleep(900)
}

interface Node {
  readonly ignored: boolean
  readonly name?: { readonly value: string }
  readonly nodeId: string
  readonly childIds?: ReadonlyArray<string>
  readonly properties?: ReadonlyArray<{ readonly name: string; readonly value: { readonly value: unknown } }>
}
/** What the accessibility tree has in its polite regions. */
const politeWords = async (app: App) => {
  const { nodes } = (await app.view.cdp("Accessibility.getFullAXTree")) as { nodes: ReadonlyArray<Node> }
  const of = new Map(nodes.map((n) => [n.nodeId, n]))
  const words = (n: Node | undefined): string =>
    !n ? "" : [n.ignored ? "" : (n.name?.value ?? ""), ...(n.childIds ?? []).map((id) => words(of.get(id)))].join(" ")
  return nodes
    .filter((n) => n.properties?.some((p) => p.name === "live" && p.value.value === "polite"))
    .map(words)
    .join(" | ")
}

test(
  "a new message in the open chat is said with its name, several are counted, mine and old ones aren't",
  async () => {
    const app = await open("/", 390, 844)
    await listen(app)
    await openChat(app, "Hussein Al-Hakim")
    await sleep(1500)
    expect(await heard(app)).toEqual([])
    await onServer(app, 'const c = chat("p_hussein"); say(c, "p_hussein", "Dinner at **eight**?"); return 1')
    await hears(app, "Hussein Al-Hakim: Dinner at eight?")
    expect(await politeWords(app)).toContain("Dinner at eight?")
    expect((await heard(app)).filter((x) => x.includes("Dinner")).length).toBe(1)
    await onServer(
      app,
      'const c = chat("p_hussein"); for (const x of "123") say(c, "p_hussein", "Line " + x); return 1',
    )
    await hears(app, "3 new messages")
    // Elsewhere, and mine.
    const so = (await heard(app)).length
    await onServer(app, 'const c = chat("p_mama") ?? chat("p_zahraa"); say(c, "p_zahraa", "Not here"); return 1')
    await onServer(app, 'const c = chat("p_hussein"); say(c, d.meId, "From my phone"); return 1')
    await sleep(3500)
    expect((await heard(app)).slice(so)).toEqual([])
  },
  LONG,
)

test(
  "a page of older messages is not said",
  async () => {
    const app = await open("/?long=300", 390, 844)
    await openChat(app, "Zahraa Ali")
    await listen(app)
    const count = () => app.read<number>('return pane("main").querySelectorAll("[data-message-id]").length')
    expect(await count()).toBeGreaterThan(0)
    for (let i = 0; i < 6; i++) {
      await app.view.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 400, deltaX: 0, deltaY: -3000 })
      await sleep(300)
    }
    await sleep(1500)
    expect(await heard(app)).toEqual([])
  },
  LONG,
)

test(
  "a Bot's OK is asked for once, and its answer said once, when it is whole",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Atlas")
    await sleep(SLIDE)
    await app.tap("New Thread")
    await sleep(SLIDE)
    await listen(app)
    await app.read('pane("main").querySelector(".md-editor").focus()')
    await app.type("check the site")
    await app.tap("Send")
    await hears(app, "Atlas needs your OK: bun run test")
    expect((await heard(app)).filter((x) => /needs|OK|wait/i.test(x)).length).toBe(1)
    await app.read("window.heard = []")
    await app.tap("Allow once")
    await until("the answer", async () => (await heard(app)).some((x) => x.startsWith("Atlas: ")))
    await sleep(2500)
    expect((await heard(app)).filter((x) => x.startsWith("Atlas: ")).length).toBe(1)
  },
  LONG,
)

test(
  "in a Thread its replies are said, not the Room's under it",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await app.tap("general")
    await sleep(SLIDE)
    await app.read('[...document.querySelectorAll("[data-replies]")].filter(seen).at(-1).click()')
    await sleep(SLIDE)
    await listen(app)
    const root = await app.read<string>('return new URLSearchParams(location.search).get("thread")')
    await onServer(
      app,
      `const r = [...d.rooms.values()].find((x) => x.name === "general"); const c = { id: r.conversationId }; say(c, "p_hussein", "In the Room"); say(c, "p_hussein", "In the Thread", { threadRootId: ${JSON.stringify(root)} }); return 1`,
    )
    await hears(app, "Hussein Al-Hakim: In the Thread")
    expect((await heard(app)).some((x) => x.includes("In the Room"))).toBe(false)
  },
  LONG,
)

/** The headings of the first level in the accessibility tree, by name. */
const titles = async (app: App) => {
  const { nodes } = (await app.view.cdp("Accessibility.getFullAXTree")) as {
    nodes: ReadonlyArray<Node & { readonly role?: { readonly value: string } }>
  }
  return nodes
    .filter((n) => !n.ignored && n.role?.value === "heading")
    .filter((n) => n.properties?.some((p) => p.name === "level" && p.value.value === 1))
    .map((n) => n.name?.value)
}

test(
  "the name of a Chat, a Room, a Bot or a Channel is the one heading of the page",
  async () => {
    for (const [path, tap, name] of [
      ["/", "Hussein Al-Hakim", "Hussein Al-Hakim"],
      ["/g/g_team", "general", "general"],
      ["/", "Atlas", "Atlas"],
      ["/", "Nawah Dev", "Nawah Dev"],
    ] as const)
      for (const width of [390, 1440]) {
        const app = await open(path, width, 844)
        await app.tap(tap)
        await sleep(SLIDE)
        await until(name, async () => (await titles(app)).includes(name))
        expect(await titles(app)).toEqual([name])
        // Not in a button, which would make it a part of the button's name.
        const inButton = 'return [...document.querySelectorAll("button h1")].filter(seen).length'
        expect(await app.read<number>(inButton)).toBe(0)
      }
  },
  LONG,
)

test(
  "each tab has one heading, its name, also where the search stands in its place",
  async () => {
    for (const [path, name] of [
      ["/", "Chats"],
      ["/feed", "Feed"],
      ["/contacts", "Contacts"],
      ["/settings", "Settings"],
    ] as const) {
      const app = await open(path, 390, 844)
      await sleep(SLIDE)
      await until(name, async () => (await titles(app)).includes(name))
      expect(await titles(app)).toEqual([name])
      // Beside the list the page has it: Profile, a feed.
      const wide = await open(path, 1440, 900)
      await sleep(SLIDE)
      await until("a heading", async () => (await titles(wide)).length > 0)
      expect((await titles(wide)).length).toBe(1)
    }
  },
  LONG,
)
