import { afterAll, expect } from "bun:test"
import { applyBootstrap, bootstrap, type Call, emptyStore, NawahClient, type Store } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import { Effect, ManagedRuntime } from "effect"
import { saveStore } from "../../src/session/saved.ts"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 150_000
type App = Awaited<ReturnType<typeof open>>

const openRoom = async (app: App) => {
  await app.tap("Nawah Team, Group")
  await sleep(SLIDE)
  if (!(await app.has("Hide the chat list"))) {
    await app.tap("general")
    await sleep(SLIDE)
  }
  await until("the messages", () =>
    app.read<boolean>('return pane("main").querySelector("[data-message-id]") !== null'),
  )
}
/** What is under the middle of the window: the conversation, not the edge that a finger pulls it back by. */
const reachable = (app: App) =>
  app.read<boolean>(
    'const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return pane("main").contains(e) && !e.closest("[data-grip]")',
  )
const listWidth = (app: App) =>
  app.read<number>("return Number(document.querySelector('[aria-label=\"Resize the chat list\"]')?.ariaValueNow)")

test(
  "the first screen comes with what it needs, and the other pages after it",
  async () => {
    const app = await open("/", 390, 844)
    // What the page itself asks for, unpacked.
    const first = await app.read<number>(`
      return fetch(location.href).then((r) => r.text()).then(async (html) => {
        const files = [...new Set([...html.matchAll(/(?:href|src)="([^"]+\\.js)"/g)].map((m) => m[1]))]
        const sizes = await Promise.all(files.map((f) => fetch(f).then((r) => r.arrayBuffer()).then((x) => x.byteLength)))
        return Math.round(sizes.reduce((sum, n) => sum + n, 0) / 1024)
      })`)
    // 2,540 as this is written; before the pages came by themselves it was 3,310.
    expect(first).toBeGreaterThan(500)
    expect(first).toBeLessThan(2750)
    const files = () =>
      app.read<number>('return performance.getEntriesByType("resource").filter((r) => r.name.endsWith(".js")).length')
    // A page that isn't here yet opens all the same.
    await app.tap("Settings")
    await until("Settings", () => app.read<boolean>('return pane("list").textContent.includes("Privacy")'))
    await until("the rest", async () => (await files()) > 30)
    // A Bot's character is drawn once there is time for it.
    await app.tap("Chats")
    await until("the character", () =>
      app.read<boolean>('return pane("list").querySelector(\'img[src^="data:image/svg"]\') !== null'),
    )
  },
  LONG,
)

test(
  "a resize while a chat slides in leaves it usable",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Atlas, Bot")
    await sleep(120)
    await app.resize(420, 844)
    await sleep(SLIDE)
    await comes(() => reachable(app), true)
    await comes(() => app.read<number>('return pane("main").querySelector("[data-grip]").offsetWidth'), 20)
  },
  LONG,
)

test(
  "a resize while a chat slides away lets go of it, and the list stands in its place",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.tap("Back")
    await sleep(120)
    await app.resize(420, 844)
    await sleep(SLIDE)
    await comes(() => app.read<number>('return pane("main").querySelectorAll("[data-message-id]").length'), 0)
    await comes(async () => (await app.box("list")).x, 0)
  },
  LONG,
)

test(
  "Back while a chat still slides in turns it around where it is",
  async () => {
    const app = await open("/", 390, 844)
    // In the page: from here a press can come after the slide has landed.
    const places = await app.read<Array<number | null>>(`
      const main = pane("main")
      const x = () => (main.checkVisibility({ visibilityProperty: true }) ? main.getBoundingClientRect().x : null)
      named("Hussein Al-Hakim").click()
      return new Promise((done) => {
        const seen = []
        let left = false
        const step = () => {
          const at = x()
          if (!left && at !== null && at < 300) { left = true; history.back() }
          if (left) seen.push(at)
          if (left && (at === null || seen.length > 600)) done(seen)
          else requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      })`)
    // It was seen all the way out, not gone from the middle of the window.
    expect(places.at(-1)).toBe(null)
    expect(places.at(-2)!).toBeGreaterThan(380)
    await comes(() => app.has("Hussein Al-Hakim"), true)
  },
  LONG,
)

test(
  "the browser plays a chat's slide by itself, and the messages are there before it has landed",
  async () => {
    const app = await open("/", 390, 844)
    const seen = await app.read<{ played: boolean; x: number | null; left: number; transform: string }>(`
      const main = pane("main")
      const playing = () => main.getAnimations().filter((a) => a.playState === "running").length
      let played = false
      let x = null
      named("Hussein Al-Hakim").click()
      return new Promise((done) => {
        const end = performance.now() + 1800
        const step = () => {
          if (playing() > 0) played = true
          // Its messages are drawn: where is the pane then?
          if (x === null && main.querySelector("[role=log] [data-message-id]")) x = main.getBoundingClientRect().x
          if (performance.now() < end) requestAnimationFrame(step)
          else done({ played, x, left: main.getAnimations().length, transform: getComputedStyle(main).transform })
        }
        requestAnimationFrame(step)
      })`)
    expect(seen.played).toBe(true)
    expect(seen.x!).toBeGreaterThan(1)
    // At rest nothing carries a transform: what is fixed in it belongs to the window.
    expect(seen.left).toBe(0)
    expect(seen.transform).toBe("none")
  },
  LONG,
)

/** What a chat's badge looks like for every frame of the next moment, after `act`: how much of it shows, how wide it is, what
 *  it says, and where its row is. */
const badgeFrames = (app: App, act: string) =>
  app.read<Array<{ o: number; w: number; says: string; y: number }>>(`
    const d = nawahFake
    const chat = [...d.conversations.values()].find((x) => x.kind === "chat" && d.participants.get(x.id).has("p_mama"))
    const say = () => d.emit({ _tag: "MessageUpserted", message: d.insertMessage({ conversationId: chat.id, authorId: "p_mama", body: "Are you there?" }) })
    const read = () => d.markRead(chat.id, d.messages.get(chat.id).at(-1).seq)
    const row = () => [...pane("list").querySelectorAll("[role=listitem] a")].find((e) => e.textContent.includes("Mama"))
    const frames = []
    ${act}
    return new Promise((done) => {
      const end = performance.now() + 700
      const step = () => {
        const badge = [...row().querySelectorAll("span[dir=ltr]")].filter((e) => !e.closest(".rail-only")).at(-1)
        let o = badge ? 1 : 0
        for (let x = badge; x && x !== row(); x = x.parentElement) o *= Number(getComputedStyle(x).opacity)
        frames.push({ o, w: badge?.getBoundingClientRect().width ?? 0, says: badge?.textContent ?? "", y: Math.round(row().getBoundingClientRect().y) })
        if (performance.now() < end) requestAnimationFrame(step)
        else done(frames)
      }
      requestAnimationFrame(step)
    })`)

test(
  "a badge comes and goes with a small movement, its number just changes, and its row stands still",
  async () => {
    const app = await open("/", 390, 844)
    await until("Mama's chat", () => app.has("Mama"))
    await sleep(SLIDE)
    const came = await badgeFrames(app, "say()")
    expect(came.at(-1)!.o).toBe(1)
    expect(came.some((f) => f.o > 0.1 && f.o < 0.9 && f.w < came.at(-1)!.w)).toBe(true)
    // No bounce: that is for reactions.
    expect(Math.max(...came.map((f) => f.w))).toBeLessThanOrEqual(came.at(-1)!.w + 0.5)
    const again = await badgeFrames(app, "say()")
    expect(again.every((f) => f.o === 1 && f.w === again[0]!.w)).toBe(true)
    const went = await badgeFrames(app, "read()")
    expect(went.some((f) => f.o > 0.1 && f.o < 0.9)).toBe(true)
    expect(went.at(-1)!.o).toBe(0)
    expect(new Set([...came, ...again, ...went].map((f) => f.y)).size).toBe(1)
    // Reduced motion: only a fade.
    await app.view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    })
    await sleep(300)
    const faded = await badgeFrames(app, "say()")
    expect(faded.some((f) => f.o > 0.1 && f.o < 0.9)).toBe(true)
    // (Its first frame is drawn before it is told to stand at its size.)
    expect(
      new Set(
        faded
          .slice(2)
          .filter((f) => f.o > 0)
          .map((f) => f.w),
      ).size,
    ).toBe(1)
  },
  LONG,
)

test(
  "with reduced motion nothing travels once a finger lets a chat go: it fades, away or back",
  async () => {
    for (const [by, gone] of [
      [230, true],
      [70, false],
    ] as const) {
      const app = await open("/", 390, 844)
      await app.view.cdp("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      })
      await app.tap("Hussein Al-Hakim")
      await sleep(SLIDE)
      // Pulled slowly, and held: no flick.
      await until("the chat to follow", async () => {
        await touch(app, "touchStart", 6, 500)
        for (let i = 1; i <= 10; i++) await touch(app, "touchMove", 6 + (by * i) / 10, 500)
        await sleep(150)
        await touch(app, "touchMove", 6 + by, 500)
        const follows = (await app.box("main")).x > 40
        if (!follows) await touch(app, "touchEnd")
        return follows
      })
      await app.read(`
        window.seenAt = []
        const main = pane("main")
        const step = () => {
          const there = main.checkVisibility({ visibilityProperty: true })
          if (there) seenAt.push([Math.round(main.getBoundingClientRect().x), Number(getComputedStyle(main).opacity)])
          requestAnimationFrame(step)
        }
        step()`)
      await touch(app, "touchEnd")
      await sleep(SLIDE)
      const frames = await app.read<Array<[number, number]>>("return seenAt")
      const held = frames[0]![0]
      // It fades where it was held, and is never seen in between.
      expect(frames.some(([x, o]) => x === held && o > 0 && o < 0.95)).toBe(true)
      expect(frames.filter(([x, o]) => x !== held && x !== 0 && o > 0.02)).toEqual([])
      await comes(() => app.path(), gone ? "/?fake=1" : await app.path())
      expect((await app.path()).startsWith("/c/")).toBe(!gone)
    }
  },
  LONG,
)

test(
  "folding and unfolding the window slides the panes, and keeps my chat, my words and the keyboard",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.read('pane("main").querySelector("[data-editor]").focus()')
    await app.view.cdp("Input.insertText", { text: "Not sent yet" })
    const path = await app.path()
    const watched = async (w: number) => {
      await app.read(`
        window.on = true
        window.seenAt = []
        const main = pane("main"), list = pane("list")
        const step = () => {
          const l = list.getBoundingClientRect(), m = main.getBoundingClientRect()
          const listSeen = list.checkVisibility({ visibilityProperty: true })
          seenAt.push([innerWidth, listSeen ? Math.round(l.right) : null, Math.round(m.x)])
          if (on) requestAnimationFrame(step)
        }
        step()`)
      await app.resize(w, 844)
      await sleep(SLIDE)
      return app.read<Array<[number, number | null, number]>>(`on = false; return seenAt.filter(([w]) => w === ${w})`)
    }
    const wide = await watched(844)
    const at = wide.at(-1)![2]
    expect(at).toBeGreaterThan(300)
    expect(wide.some(([, , x]) => x > 2 && x < at - 2)).toBe(true)
    // The list comes in beside the chat, never under its words.
    expect(wide.filter(([, right, x]) => right !== null && right > x + 1)).toEqual([])
    const narrow = await watched(390)
    expect(narrow.at(-1)![2]).toBe(0)
    expect(narrow.some(([, , x]) => x > 2 && x < at - 2)).toBe(true)
    expect(await app.path()).toBe(path)
    expect(
      await app.read<string>(
        'return document.activeElement.closest("[data-pane=main]") && document.activeElement.textContent',
      ),
    ).toBe("Not sent yet")
  },
  LONG,
)

test(
  "with reduced motion a chat fades in over a list that stands still",
  async () => {
    const app = await open("/", 390, 844)
    await app.view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    })
    await sleep(300)
    const seen = await app.read<{ list: Array<number>; main: Array<number>; faded: boolean }>(`
      const list = new Set(), main = new Set()
      let faded = false
      named("Hussein Al-Hakim").click()
      return new Promise((done) => {
        const end = performance.now() + 1200
        const step = () => {
          list.add(pane("list").getBoundingClientRect().x)
          if (pane("main").checkVisibility({ visibilityProperty: true })) main.add(pane("main").getBoundingClientRect().x)
          const o = Number(getComputedStyle(pane("main")).opacity)
          if (o > 0 && o < 1) faded = true
          if (performance.now() < end) requestAnimationFrame(step)
          else done({ list: [...list], main: [...main], faded })
        }
        requestAnimationFrame(step)
      })`)
    expect(seen).toEqual({ list: [0], main: [0], faded: true })
    // And Back fades it out where it stands.
    const out = await app.read<Array<number>>(`
      const shades = []
      history.back()
      return new Promise((done) => {
        const step = () => {
          const main = pane("main")
          if (main.checkVisibility({ visibilityProperty: true }) && main.getBoundingClientRect().x === 0)
            shades.push(Number(getComputedStyle(main).opacity))
          else return done(shades)
          requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      })`)
    // (A busy machine draws few of the steps.)
    expect(out.some((o) => o > 0 && o < 0.95)).toBe(true)
    await comes(() => app.has("Hussein Al-Hakim"), true)
  },
  LONG,
)

test(
  "a chat under its side pane isn't read: it stays unread in the list",
  async () => {
    // 700 wide: the list, and the Threads over the conversation.
    const app = await open("/g/g_family?side=threads", 700, 840)
    await until("the chat to load", () =>
      app.read<boolean>('return pane("main").querySelector("[data-message-id]") !== null'),
    )
    await sleep(SLIDE)
    await comes(() => app.has("Alshaikh Family, Group, 1 room with unread messages"), true)
    // Uncovered, it is.
    await app.tap("Close")
    await sleep(SLIDE)
    await comes(() => app.has("Alshaikh Family, Group, 1 room with unread messages"), false)
  },
  LONG,
)

test(
  "the gap beside the list sets its width, by mouse and by keys, and keeps the keyboard",
  async () => {
    const app = await open("/", 1440, 900)
    await openRoom(app)
    await comes(() => listWidth(app), 350)
    const list = await app.box("list")
    await app.drag([list.x + list.w + 4, 450], -40)
    await comes(() => listWidth(app), 310)
    await app.read("document.querySelector('[aria-label=\"Resize the chat list\"]').focus()")
    for (let i = 0; i < 3; i++) await app.key("ArrowRight")
    await comes(() => listWidth(app), 370)
    await comes(async () => (await app.box("list")).w, 370)
  },
  LONG,
)

test(
  "the gap beside a Thread sets its width, and the conversation keeps its 400",
  async () => {
    const app = await open("/", 1440, 900)
    await openRoom(app)
    await app.tap("1 reply · Standup time")
    await sleep(SLIDE)
    await comes(async () => (await app.box("side")).w, 360)
    const side = await app.box("side")
    await app.drag([side.x - 4, 450], -60)
    await comes(async () => (await app.box("side")).w, 420)
    await until("the thread", () =>
      app.read<boolean>("document.querySelector('[aria-label=\"Resize the thread\"]').focus(); return true"),
    )
    for (let i = 0; i < 2; i++) await app.key("ArrowRight")
    await comes(async () => (await app.box("side")).w, 380)
    await app.drag([(await app.box("side")).x - 4, 450], -900)
    await comes(async () => (await app.box("main")).w, 400)
    await comes(() => app.has("Hide the chat list"), true)
  },
  LONG,
)

test(
  "Escape ends a selection before it leaves the chat",
  async () => {
    const app = await open("/", 390, 844)
    await openRoom(app)
    await until("the message", () => app.has("1 reply"))
    // Its menu, by the right button.
    await app.read(
      'const m = named("1 reply").closest("[data-bubble]"); const r = box(m); m.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.x + 20, clientY: r.y + 20 }))',
    )
    await app.pick("More")
    await app.pick("Select")
    await until("the selection", () => app.has("Cancel selection"))
    const path = await app.path()
    await app.key("Escape")
    await comes(() => app.has("Cancel selection"), false)
    await comes(() => app.path(), path)
    await app.key("Escape")
    await sleep(SLIDE)
    await comes(() => app.path(), "/g/g_team")
  },
  LONG,
)

test(
  "Details opened in a narrow window close with one press in a wide one",
  async () => {
    const app = await open("/", 1024, 768)
    await openRoom(app)
    // It failed once on a busy machine and never in 180 tries to repeat it: if it does again, this says what was pressed.
    await app.read(
      'window.moves = []; for (const k of ["pushState", "replaceState"]) { const f = history[k]; history[k] = function (s, t, u) { moves.push(k + " " + u); return f.apply(this, arguments) } } addEventListener("click", (e) => moves.push("click " + (e.target.closest("button, a")?.getAttribute("aria-label") ?? e.target.tagName)), true); return 1',
    )
    await app.tap("More about this chat")
    await app.pick("Who is in this Room")
    await sleep(SLIDE)
    await until("Details", async () => (await app.path()).includes("side=members")).catch(async () => {
      throw new Error(`Details didn't open: ${await app.path()} ${await app.read("return JSON.stringify(moves)")}`)
    })
    await app.resize(1440, 900)
    await sleep(400)
    await app.tap("More about this chat")
    await app.pick("Who is in this Room")
    await sleep(SLIDE)
    await comes(async () => (await app.path()).includes("side="), false)
    await comes(() => app.has("Close details"), false)
  },
  LONG,
)

test(
  "a closed list leaves the strip of chat photos, which still opens chats",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.tap("Hide the chat list")
    await sleep(SLIDE)
    await comes(async () => (await app.box("list")).w, 60)
    await comes(async () => (await app.box("list")).x, 8)
    await comes(async () => (await app.box("main")).x, 68)
    await app.tap("Atlas, Bot")
    await sleep(SLIDE)
    await comes(() => app.has("Show the chat list"), true)
    await app.tap("Show the chat list")
    await sleep(SLIDE)
    await comes(async () => (await app.box("list")).w, 350)
  },
  LONG,
)

test(
  "a tap on the open tab goes to the top of its list, and adds nothing to the history",
  async () => {
    const app = await open("/", 844, 390)
    const scrolled = 'const n = pane("list").querySelector("nav[aria-label=Chats] > div");'
    await app.read(`${scrolled} n.scrollTop = 300`)
    expect(await app.read<number>(`${scrolled} return n.scrollTop`)).toBeGreaterThan(200)
    const entries = await app.read<number>("return history.length")
    await app.tap("Chats, ")
    await until("the top", () => app.read<boolean>(`${scrolled} return n.scrollTop === 0`))
    await comes(() => app.read<number>("return history.length"), entries)
  },
  LONG,
)

test(
  "a member's card stands beside the side pane, however wide that is",
  async () => {
    // A short window has a side pane of 320.
    const app = await open("/", 1440, 450)
    await openRoom(app)
    await app.tap("More about this chat")
    await app.pick("Who is in this Room")
    await until("the members", () =>
      app.read<boolean>('const m = pane("side").querySelectorAll("[data-member]")[1]; m.click(); return true'),
    )
    await until("the card", () =>
      app.read<boolean>('return document.querySelector("[data-members-scrim] + [role=dialog]") !== null'),
    )
    await comes(
      () =>
        app.read<number>(
          'const c = document.querySelector("[data-members-scrim] + [role=dialog]"); return Math.round(pane("side").getBoundingClientRect().x - c.getBoundingClientRect().right)',
        ),
      8,
    )
  },
  LONG,
)

/** What is typed in a chat's message box. */
const draft = (app: App) =>
  app.read<string>('return pane("main").querySelector("[contenteditable], textarea")?.textContent ?? ""')
const type = (app: App, text: string) => app.view.type(text)
const says = (app: App, words: string) =>
  app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`)
const focused = (app: App) => app.read<string>('return document.activeElement?.getAttribute("aria-label") ?? ""')

test(
  "search opens over a chat and closes back to it, with its unsent text",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.read('pane("main").querySelector("[contenteditable], textarea").focus()')
    await type(app, "half a thought")
    await comes(() => draft(app), "half a thought")
    const path = await app.path()
    await app.read("document.activeElement.blur()")
    await app.key("/")
    await comes(() => focused(app), "Search")
    await type(app, "release")
    await until("a Room", () => app.has("releases"))
    // The first Escape clears the words, the next leaves the field, the last closes the search.
    for (let i = 0; i < 3; i++) await app.key("Escape")
    await sleep(SLIDE)
    await comes(() => app.path(), path)
    await comes(() => draft(app), "half a thought")
    await comes(() => reachable(app), true)
  },
  LONG,
)

test(
  "what is found opens in one press, and its words are kept for next time",
  async () => {
    const app = await open("/", 1440, 900)
    await app.read(
      'dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }))',
    )
    await comes(() => focused(app), "Search")
    await type(app, "Omar")
    await app.tap("Omar Haddad")
    await sleep(SLIDE)
    await comes(async () => (await app.path()).startsWith("/c/"), true)
    await comes(() => app.has("Close search"), false)
    await app.key("/")
    await comes(() => app.has("Omar"), true)
  },
  LONG,
)

test(
  "the arrow on a closed list's strip opens the list and keeps the open chat",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    const path = await app.path()
    await app.tap("Hide the chat list")
    await sleep(SLIDE)
    await comes(async () => (await app.box("list")).w, 60)
    await app.tap("Open the chat list")
    await sleep(SLIDE)
    await comes(async () => (await app.box("list")).w, 350)
    await comes(() => app.path(), path)
  },
  LONG,
)

test(
  "chats are selected and read together, and Escape ends the selection",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Filter chats")
    await app.tap("Select chats")
    await app.tap("Hussein Al-Hakim")
    await until("the count", () => app.read<boolean>('return document.body.innerText.includes("1 selected")'))
    await app.tap("Read")
    await comes(() => app.has("Hussein Al-Hakim, Unread"), false)
    await comes(() => app.has("Hussein Al-Hakim"), true)
    await app.tap("Filter chats")
    await app.tap("Select chats")
    await until("the selection", () => app.has("Cancel"))
    // The menu it was chosen from takes the first Escape while it is still on its way out.
    await sleep(SLIDE)
    await app.key("Escape")
    await comes(() => app.has("Filter chats"), true)
  },
  LONG,
)

test(
  "of 1,200 chats only those near the screen are drawn, at the top and far down",
  async () => {
    const app = await open("/?chats=many", 390, 844)
    const rows = () => app.read<number>('return pane("list").querySelectorAll("nav a.side-row").length')
    await until("the chats", async () => (await rows()) > 5)
    expect(await rows()).toBeLessThan(40)
    await app.read('pane("list").querySelector("nav[aria-label=Chats] > div").scrollTop = 40000')
    await until("a chat far down", () => app.read<boolean>('return /Person [3-9]\\d\\d/.test(pane("list").innerText)'))
    expect(await rows()).toBeLessThan(40)
    await app.tap("Back to top")
    await until("the top", () => app.has("Mama, Pinned"))
  },
  LONG,
)

test(
  "a mention in the Inbox opens where it was said, and is read then",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("2 things need you")
    await sleep(SLIDE)
    await comes(() => app.path(), "/inbox")
    await app.tap("Hussein Al-Hakim mentioned you")
    await sleep(SLIDE)
    await comes(async () => /^\/(c|g)\//.test(await app.path()), true)
    await app.tap("Back")
    await sleep(SLIDE)
    await comes(() => app.has("2 things need you"), false)
  },
  LONG,
)

test(
  "one pane: Back from a Bot chat shows the list, not an empty screen",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Atlas, Bot")
    await sleep(SLIDE)
    // The list is under the chat: out of reach, for the keyboard and a screen reader too.
    await comes(() => app.has("Mama, Pinned"), false)
    await app.tap("Back")
    await sleep(SLIDE)
    for (const name of ["Mama, Pinned", "Contacts"]) await comes(() => app.has(name), true)
    await comes(() => app.has("Back"), false)
  },
  LONG,
)

test(
  "a phone on its side has the list and the chat, and more than one row",
  async () => {
    const app = await open("/", 844, 390)
    await app.tap("Atlas, Bot")
    await sleep(SLIDE)
    for (const name of ["Mama, Pinned", "Hussein Al-Hakim, Unread", "Contacts"]) await comes(() => app.has(name), true)
    // Beside its list a chat needs no Back; its first button hides the list.
    await comes(
      () => app.read<boolean>('return document.querySelector("[aria-label=Back]")?.checkVisibility() ?? false'),
      false,
    )
    await app.tap("Hide the chat list")
    await sleep(SLIDE)
    // The photos stay, to open another chat; the tabs come back with the list.
    await comes(() => app.has("Mama, Pinned"), true)
    await comes(() => app.has("Contacts"), false)
    await app.tap("Show the chat list")
    await sleep(SLIDE)
    await comes(() => app.has("Contacts"), true)
  },
  LONG,
)

const touch = (app: App, type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
  app.view.cdp("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] })
const middleOf = (app: App, name: string) =>
  until(name, () =>
    app.read<{ x: number; y: number } | null>(
      `const e = named(${JSON.stringify(name)}); if (!e) return null; const r = box(e); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }`,
    ),
  )
/** A finger that rests half a second first is a long press: where a busy machine makes it one, or takes no notice of it,
 *  it swipes again, until `done`. */
const swipe = async (app: App, name: string, by: number, done: () => Promise<boolean>) => {
  for (let turn = 0; turn < 4; turn++) {
    const at = await middleOf(app, name)
    await touch(app, "touchStart", at.x, at.y)
    for (let i = 1; i <= 8; i++) await touch(app, "touchMove", at.x + (by * i) / 8, at.y)
    await touch(app, "touchEnd")
    await sleep(500)
    if (await done()) return
    if (await app.read<boolean>('return document.querySelector("[data-surface]") !== null')) await app.key("Escape")
    await sleep(SLIDE)
  }
}

test(
  "a swipe on a chat acts on it and opens nothing: toward the end reads it, toward the start uncovers Pin and Mute",
  async () => {
    const app = await open("/", 390, 844)
    await swipe(app, "Hussein Al-Hakim, Unread", 130, async () => !(await app.has("Hussein Al-Hakim, Unread")))
    await comes(() => app.has("Hussein Al-Hakim, Unread"), false)
    await swipe(app, "Hussein Al-Hakim", -150, () => app.has("Pin"))
    await app.tap("Pin")
    await comes(() => app.has("Hussein Al-Hakim, Pinned"), true)
    await comes(() => app.path(), "/?fake=1")
  },
  LONG,
)

test(
  "a long press on a chat opens its menu, and the chat stays closed",
  async () => {
    const app = await open("/", 390, 844)
    const at = await middleOf(app, "Hussein Al-Hakim")
    await until("the menu", async () => {
      await touch(app, "touchStart", at.x, at.y)
      // The finger is still down.
      for (const end = Date.now() + 2000; Date.now() < end && !(await app.has("Copy link"));) await sleep(40)
      const there = await app.has("Copy link")
      // One the row didn't hear is moved away first, or it would be a press that opens the chat.
      if (!there) await touch(app, "touchMove", at.x, at.y + 60)
      await touch(app, "touchEnd")
      return there
    })
    await sleep(SLIDE)
    await comes(() => app.path(), "/?fake=1")
  },
  LONG,
)

test(
  "the list's width can be set without dragging",
  async () => {
    const app = await open("/", 1440, 900)
    await app.read("document.querySelector('[aria-label=\"Resize the chat list\"]').focus()")
    await app.key("Enter")
    await app.tap("Wide")
    await comes(async () => (await app.box("list")).w, 420)
    await app.key("Escape")
    await sleep(SLIDE)
    // The keyboard is back on the gap; a drag doesn't open the choice.
    await comes(() => focused(app), "Resize the chat list")
    await app.drag([432, 300], -30)
    await sleep(SLIDE)
    await comes(() => app.has("Wide"), false)
    await comes(async () => (await app.box("list")).w, 390)
  },
  LONG,
)

test(
  "search finds a message of a chat that was never opened, and opens it there",
  async () => {
    const app = await open("/", 390, 844)
    await app.key("/")
    await comes(() => focused(app), "Search")
    await type(app, "kabsa")
    await until("the message", () => app.read<boolean>('return pane("list").querySelector("mark") !== null'))
    await app.read('pane("list").querySelector("mark").closest("button").click()')
    await sleep(SLIDE)
    await comes(async () => /^\/(c|g|ch|feed)\//.test(await app.path()), true)
  },
  LONG,
)

test(
  "a stranger's request waits in its own card, and accepting it makes it a chat",
  async () => {
    const app = await open("/?asks", 390, 844)
    await until("the card", () => app.has("1 person wants to chat"))
    await comes(() => app.has("Mahdi"), false)
    await app.tap("1 person wants to chat")
    await app.tap("Accept")
    await sleep(SLIDE)
    await comes(async () => (await app.path()).startsWith("/c/"), true)
    await app.tap("Back")
    await sleep(SLIDE)
    await comes(() => app.has("Mahdi"), true)
    await comes(() => app.has("1 person wants to chat"), false)
  },
  LONG,
)

test(
  "a deleted request asks first, and is gone",
  async () => {
    const app = await open("/?asks", 1440, 900)
    await app.tap("1 person wants to chat")
    await app.tap("Delete")
    await until("the question", () => app.read<boolean>('return document.body.innerText.includes("Delete this chat?")'))
    await sleep(400)
    await app.read(
      '[...document.querySelectorAll("[role=alertdialog] button")].find((b) => b.textContent === "Delete").click()',
    )
    await comes(() => app.read<boolean>('return document.body.innerText.includes("Nobody is waiting")'), true)
  },
  LONG,
)

test(
  "a Group on Nothing stops counting on the tab, and keeps its unread, quietly",
  async () => {
    const app = await open("/", 1440, 900)
    const count = () => app.read<number>('return Number(/([0-9]+) unread/.exec(said(named("Chats")))?.[1] ?? 0)')
    await until("the count", count)
    /** The button shows once the keyboard is on it; Enter opens its menu. */
    const openMenu = async (of: string) => {
      await until(`the menu of ${of}`, () =>
        app.read<boolean>(
          `const b = document.querySelector('[aria-label="Menu of ${of}"]'); b?.focus(); return document.activeElement === b && b !== null`,
        ),
      )
      await app.key("Enter")
      await sleep(400)
    }
    const before = await count()
    await openMenu("Book Club")
    await app.tap("Tell me about")
    await sleep(300)
    await app.tap("Nothing")
    await comes(count, before - 1)
    await comes(() => app.has("Book Club, Group, Muted"), true)
  },
  LONG,
)

test(
  "my invite link is one press into New Chat",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("New Chat, Group or Bot")
    await app.tap("Invite someone")
    await until("the link", () => app.read<boolean>('return document.body.innerText.includes("/u/")'))
  },
  LONG,
)

test(
  "a chat with unsent text says so in the list, until it is sent or gone",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    await app.read('pane("main").querySelector("[contenteditable], textarea").focus()')
    await type(app, "half a thought")
    await comes(() => draft(app), "half a thought")
    await app.tap("Back")
    await sleep(SLIDE)
    await comes(async () => (await says(app, "Draft:")) && (await says(app, "half a thought")), true)
  },
  LONG,
)

test(
  "a Group I never opened can be left from its menu, and it asks first",
  async () => {
    const app = await open("/", 1440, 900)
    await until("the chats", () => app.has("Book Club"))
    await app.read("document.querySelector('[aria-label=\"Menu of Book Club\"]').click()")
    await app.tap("Leave Group")
    await until("the question", () => app.read<boolean>('return document.body.innerText.includes("Leave Book Club?")'))
    await sleep(400)
    await app.read('document.querySelector("[role=alertdialog] button").click()')
    await comes(() => app.has("Book Club"), false)
  },
  LONG,
)

/** What a device keeps of someone who was signed in to `server`. */
const signedInBefore = (store: Store) => (server: string) => {
  const kept: Record<string, string> = { "nawah.session": "a token" }
  saveStore(
    {
      read: () => null,
      write: (k, v) => {
        if (v !== null) kept[`nawah.${k}`] = v
        return true
      },
    },
    { kind: "real", url: server, name: null },
    store,
  )
  return kept
}

test(
  "started without its server, a signed-in person sees their chats, and that they are offline",
  async () => {
    const db = new FakeDb()
    // The demo's "qa" is shorter than a handle may be; a server has none like it.
    db.bots.set("b_qa", { ...db.bots.get("b_qa")!, handle: "qa_bot" })
    const rt = ManagedRuntime.make(layerFake(db))
    const store = (await rt.runPromise(
      Effect.flatMap(NawahClient, (c) => bootstrap(c.call as Call)).pipe(
        Effect.map((r) => applyBootstrap(emptyStore, r)),
      ) as never,
    )) as Store
    await rt.dispose()
    const app = await open("/", 390, 844, signedInBefore(store))
    for (const name of ["Mama, Pinned", "Hussein Al-Hakim, Unread", "Nawah Team"])
      await comes(() => app.has(name), true)
    await until("the word that I'm offline", () => says(app, "You're offline"))
    expect(await says(app, "Get started")).toBe(false)
    // Search still finds what is here.
    await app.key("/")
    await type(app, "omar")
    await comes(() => app.has("Omar Haddad"), true)
  },
  LONG,
)

test(
  "started without its server and without saved chats, it says so, and never that nobody is signed in",
  async () => {
    const app = await open("/", 390, 844, () => ({ "nawah.session": "a token" }))
    await until("why", () => says(app, "Can't reach the server"))
    expect(await says(app, "Get started")).toBe(false)
  },
  LONG,
)

test(
  "a company server: search finds Rooms and people, Select chats selects, and the Inbox is one press away",
  async () => {
    const app = await open("/?workspace", 390, 844)
    await app.tap("2 things need you")
    await sleep(SLIDE)
    await comes(() => app.path(), "/inbox")
    await app.tap("Back")
    await sleep(SLIDE)
    await app.key("/")
    await comes(() => focused(app), "Search")
    await type(app, "gener")
    await comes(() => app.read<boolean>('return !!pane("list").querySelector("section[aria-label=Rooms] mark")'), true)
    // Its one Group is no kind to choose.
    await comes(() => app.has("Groups"), false)
    await app.tap("Close search")
    await app.tap("Filter chats")
    await app.tap("Select chats")
    await app.tap("Hussein Al-Hakim")
    await comes(() => app.has("1 selected"), true)
    // No pins on a company's list.
    await comes(() => app.has("Pin"), false)
    await app.tap("Cancel")
    await comes(() => app.has("Filter chats"), true)
  },
  LONG,
)

test(
  "a swipe over the Folder tabs goes to the next one and back",
  async () => {
    const app = await open("/", 390, 844)
    const on = () => app.read<string>('return said([...document.querySelectorAll("[aria-pressed=true]")].find(seen))')
    await until("the tabs", async () => (await on()) !== "")
    const first = await on()
    await swipe(app, "Unread", -90, async () => (await on()).startsWith("Unread"))
    await until("Unread", async () => (await on()).startsWith("Unread"))
    await swipe(app, "Unread", 90, async () => (await on()) === first)
    await comes(on, first)
  },
  LONG,
)

test(
  "each chat says which one of how many it is, also far down where only some are drawn",
  async () => {
    const app = await open("/?chats=many", 390, 844)
    const places = () =>
      app.read<string>(
        'const all = [...pane("list").querySelectorAll("[aria-posinset]")]; return all.length === 0 ? "" : all[0].ariaPosInSet + "/" + all[0].ariaSetSize',
      )
    await until("the list", async () => (await places()).startsWith("1/12"))
    const size = (await places()).split("/")[1]
    await app.read('pane("list").querySelector("nav[aria-label=Chats] > div").scrollTop = 40000')
    await until("a place far down", async () => Number((await places()).split("/")[0]) > 300)
    expect((await places()).split("/")[1]).toBe(size!)
  },
  LONG,
)

test(
  "⌘K stays shut under a sheet, and closing the search gives the keyboard back",
  async () => {
    const app = await open("/", 1440, 900)
    const find = () =>
      app.read(
        'document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }))',
      )
    await app.tap("New Chat, Group or Bot")
    await sleep(SLIDE)
    await find()
    await sleep(300)
    expect(await app.has("Close search")).toBe(false)
    await app.key("Escape")
    await sleep(SLIDE)
    await app.read("document.querySelector('[aria-label=\"Resize the chat list\"]').focus()")
    await find()
    await comes(() => focused(app), "Search")
    await app.tap("Close search")
    await comes(() => focused(app), "Resize the chat list")
  },
  LONG,
)

test(
  "a person's page leaves the same gap to the list as every other page",
  async () => {
    const gap = async (path: string) => {
      const app = await open(path, 1440, 900)
      const at = () =>
        app.read<number>(
          `const l = box(pane("list")), r = [...pane("main").querySelectorAll("*")].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)); let c = r; while (c && parseFloat(getComputedStyle(c).borderTopLeftRadius) < 10) c = c.parentElement; return c ? Math.round(box(c).x - l.x - l.w) : -1`,
        )
      return until("the card", async () => ((await at()) >= 0 ? { gap: await at() } : null))
    }
    const settings = await gap("/settings/theme")
    expect(settings.gap).toBeGreaterThan(0)
    expect(await gap("/contacts/p_hussein")).toEqual(settings)
    expect(await gap("/stories")).toEqual(settings)
  },
  LONG,
)

test(
  "My story is in My account, also in a short window, where the Story row is folded",
  async () => {
    for (const [w, h] of [
      [844, 390],
      [390, 844],
      [1440, 900],
    ] as const) {
      const app = await open("/", w, h)
      await app.tap("My account")
      const row = 'const s = document.querySelector("[data-surface]"); return s?.getAttribute("aria-label") ?? ""'
      await until("My account", async () => (await app.read<string>(row)) === "My account")
      await app.read(
        'const b = [...document.querySelectorAll("[data-surface] button")].find((e) => e.textContent.startsWith("My story")); b.scrollIntoView(); b.click()',
      )
      await until("the Story sheet", async () => (await app.read<string>(row)) === "My story")
    }
  },
  LONG,
)

/** As a real key: what it does by itself happens too. */
const CTRL_K =
  'const e = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(e); return e.defaultPrevented'

test(
  "Ctrl+K in the message box opens the search, and makes a link of chosen words",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Hussein Al-Hakim")
    await sleep(SLIDE)
    const box = 'document.querySelector("[data-pane=main] [role=textbox][contenteditable]")'
    await until("the message box", () => app.read<boolean>(`return ${box} !== null`))
    await app.read(`${box}.focus()`)
    await app.read(CTRL_K)
    await comes(() => focused(app), "Search")
    expect(await app.read<string>(`return ${box}.textContent`)).toBe("")
    await app.tap("Close search")
    await app.read(`${box}.focus()`)
    await app.type("our site")
    // The key comes at once, before the app has drawn the choice.
    await app.read(`getSelection().selectAllChildren(document.activeElement); ${CTRL_K}`)
    await comes(() => app.read<string>(`return ${box}.textContent`), "[our site](url)")
    expect(await app.has("Close search")).toBe(false)
  },
  LONG,
)

test(
  "Ctrl+K and / open the search on the pages of Group settings, and closing it leads back",
  async () => {
    const app = await open("/g/g_team/settings/rooms", 1440, 900)
    await until("the page", () => app.has("Banned people"))
    await app.read(CTRL_K)
    await comes(() => focused(app), "Search")
    await app.tap("Close search")
    await comes(() => app.has("Banned people"), true)
    await app.key("/")
    await comes(() => focused(app), "Search")
    await app.tap("Close search")
    // While something is typed "/" is a letter.
    await app.read('document.querySelector("[aria-label=\\"Search settings\\"]").focus()')
    await app.key("/")
    await sleep(300)
    expect(await app.has("Close search")).toBe(false)
  },
  LONG,
)

/** What the search's list has under this heading, by name. */
const listed = (app: Awaited<ReturnType<typeof open>>, heading: string) =>
  app.read<ReadonlyArray<string>>(
    `return [...document.querySelectorAll('section[aria-label="${heading}"] button')].filter(seen).map((e) => e.textContent)`,
  )

test(
  "on a phone a Room is two presses from a chat, and a chat two from a Room: the search in the header lists them",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Hussein Al-Hakim")
    await app.tap("Search this chat")
    await until("a Room", async () =>
      (await listed(app, "Recent chats and Rooms")).some((x) => x.includes("Nawah Team")),
    )
    const names = await listed(app, "Recent chats and Rooms")
    expect(names.some((x) => x.includes("Hussein"))).toBe(false)
    await app.tap(names.find((x) => x.includes("Nawah Team"))!)
    await comes(async () => /^\/g\/g_team\/r\//.test(await app.path()), true)
    await sleep(SLIDE)
    await app.tap("Search #")
    await until("the list", async () => (await listed(app, "Recent chats and Rooms")).length > 0)
    await app.tap("Hussein Al-Hakim")
    await comes(async () => (await app.path()).startsWith("/c/"), true)
    // Any other Room by its name.
    await sleep(SLIDE)
    await app.tap("Search this chat")
    await comes(() => focused(app), "Search this chat")
    await app.type("gener")
    await until("general", async () => (await listed(app, "Chats and Rooms")).some((x) => x.includes("general")))
    // Beside the chat list, which has them, the search is this chat's alone.
    await app.resize(1440, 900)
    await comes(async () => (await listed(app, "Chats and Rooms")).length, 0)
  },
  LONG,
)

test(
  "the chat list's search has recent Rooms too",
  async () => {
    const app = await open("/", 390, 844)
    await app.read('const e = pane("list").querySelector("input"); e.focus(); e.click(); return 1')
    await until("a Room", async () => (await listed(app, "Recent Rooms")).length > 0)
    await app.tap((await listed(app, "Recent Rooms"))[0]!)
    await comes(async () => /^\/g\/[^/]+\/r\//.test(await app.path()), true)
  },
  LONG,
)

test("1440: the strip of a closed list has a search button, which opens the search in the list's place", async () => {
  const app = await open("/g/g_team", 1440, 900)
  await app.tap("general")
  await sleep(SLIDE)
  await app.read('document.querySelector("[data-pane=main] [data-topbar] button").click()')
  await comes(() => app.has("Open the chat list"), true)
  await sleep(SLIDE)
  await app.tap("Search")
  await comes(
    () => app.read<string>("return document.activeElement.ariaLabel ?? document.activeElement.placeholder"),
    "Search",
  )
}, 90_000)

test("1920: Folder tabs that don't all fit have an arrow at the edge, which brings the others", async () => {
  const app = await open("/", 1920, 1080)
  const arrow =
    "document.querySelector('[aria-label=Folders]')?.parentElement.querySelector(\"button[aria-hidden=true]\")"
  await until("the arrow", () => app.read<boolean>(`return !!${arrow}`))
  await app.read(`${arrow}.click()`)
  await comes(() => app.read<boolean>('return document.querySelector("[aria-label=Folders]").scrollLeft > 0'), true)
}, 90_000)

test("text at 200% grows, and the names under the tabs stay whole", async () => {
  const app = await open("/", 320, 640)
  const size = (selector: string) =>
    app.read<number>(`return parseFloat(getComputedStyle(document.querySelector('${selector}')).fontSize)`)
  const before = await size("[data-pane=list] [role=listitem] a")
  await app.read("document.documentElement.style.fontSize = '32px'")
  await comes(async () => (await size("[data-pane=list] [role=listitem] a")) >= before, true)
  await comes(
    () =>
      app.read<string>(
        'return [...document.querySelectorAll("[data-pane=list] nav a span.truncate")].filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth && e.closest("nav").querySelector("a[aria-current=page]")).map((e) => e.textContent).filter((t) => ["Chats", "Feed", "Contacts", "Settings"].includes(t)).join()',
      ),
    "",
  )
  // Initials stay inside their photo, which keeps its size.
  expect(
    await app.read<string>(`
      return [...document.querySelectorAll("[data-pane=list] [role=listitem] span.text-on-color")].filter((e) => {
        const r = document.createRange(); r.selectNodeContents(e)
        return e.checkVisibility() && e.textContent && r.getBoundingClientRect().width > e.clientWidth * 0.75
      }).map((e) => e.textContent).join()`),
  ).toBe("")
  // Times and the word "Bot" stop growing, so the names beside them keep their room.
  expect(
    await app.read<string>(`
      return [...document.querySelectorAll("[data-pane=list] [role=listitem] span")].filter((e) =>
        e.children.length === 0 && e.checkVisibility() && /^(\\d\\d:\\d\\d [AP]M|Bot)$/.test(e.textContent) && parseFloat(getComputedStyle(e).fontSize) > 17
      ).map((e) => e.textContent).join()`),
  ).toBe("")
  // A count fits its badge.
  expect(
    await app.read<string>(`
      return [...document.querySelectorAll("[data-pane=list] [data-badge]")].filter((e) =>
        e.checkVisibility() && e.textContent && parseFloat(getComputedStyle(e).fontSize) > e.clientHeight
      ).map((e) => e.textContent).join()`),
  ).toBe("")
  // A line of the composer grows with its text.
  expect(
    await app.read<string>('return getComputedStyle(document.documentElement).getPropertyValue("--write-line")'),
  ).toBe("1.5rem")
  // Padding and controls keep their size: the words get the width.
  expect(
    await app.read<string>('return getComputedStyle(document.documentElement).getPropertyValue("--space-4")'),
  ).toBe("16px")
}, 90_000)

/** Words that break inside, among what is on screen in `selector`: the word, and how many lines it stands on. */
const broken = (selector: string) => `
  const out = []
  for (const e of document.querySelectorAll('${selector}')) {
    if (!e.checkVisibility()) continue
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode())
      for (const m of n.data.matchAll(/[\\p{L}]+/gu)) {
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length)
        if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(m[0])
      }
  }
  return out.join()`

test("text at 200%: names of pages, tiles, choices and rows with a button keep their words whole on the smallest phone", async () => {
  for (const [path, selector] of [
    ["/g/g_team/settings/members", "h1"],
    ["/g/g_team/settings/bots", "h1, [role=group] > div:first-child"],
    ["/settings/notifications", "h1"],
    ["/g/g_team/settings/stickers", "h1"],
    ["/g/g_team/settings/roles", "h1"],
    ["/contacts/p_hussein", "[data-pane=main] button.text-center"],
  ] as const) {
    const app = await open(path, 320, 640)
    await app.read("document.documentElement.style.fontSize = '32px'")
    await until(path, () => app.read<boolean>(`return document.querySelector("${selector}") !== null`))
    await sleep(SLIDE)
    expect(`${path}: ${await app.read<string>(broken(selector))}`).toBe(`${path}: `)
  }
  const theme = await open("/settings/theme", 320, 640)
  await theme.read("document.documentElement.style.fontSize = '32px'")
  await until("the choices", () => theme.has("System"))
  await sleep(SLIDE)
  expect(
    await theme.read<boolean>(
      'const g = [...document.querySelectorAll("[role=radiogroup]")].find((e) => e.textContent.includes("System")); return g.scrollWidth <= g.clientWidth + 1',
    ),
  ).toBe(true)
  // An emoji to pick stays inside its button, and doesn't lie on the next one.
  const panel = await open("/g/g_family", 390, 844)
  await panel.tap("Emoji and stickers")
  await panel.read("document.documentElement.style.fontSize = '32px'")
  await until("the emoji", () =>
    panel.read<boolean>('return document.querySelectorAll("[role=gridcell] button").length > 20'),
  )
  expect(
    await panel.read<number>(
      'return Math.max(...[...document.querySelectorAll("[role=gridcell] button")].filter((e) => e.checkVisibility()).map((e) => parseFloat(getComputedStyle(e).fontSize)))',
    ),
  ).toBeLessThanOrEqual(30)
  // A window of words alone that scrolls is reached with Tab, and the keys scroll it.
  const words = await open("/?fresh", 320, 640)
  await words.read("document.documentElement.style.fontSize = '32px'")
  await words.tap("Meet a Bot")
  await comes(
    () =>
      words.read<boolean>(
        'const e = [...document.querySelectorAll("[role=dialog] .overflow-y-auto")].find((x) => x.checkVisibility()); return !!e && e.scrollHeight > e.clientHeight && e.tabIndex === 0',
      ),
    true,
  )
  // The names under what can be added stay in their own columns.
  const adding = await open("/g/g_family", 390, 844)
  await adding.tap("Add photos, files and more")
  await adding.read("document.documentElement.style.fontSize = '32px'")
  await until("Location", () => adding.has("Location"))
  await sleep(SLIDE)
  expect(
    await adding.read<string>(`
      return [...document.querySelectorAll("[role=dialog] button")].filter((e) => {
        const r = document.createRange(); r.selectNodeContents(e)
        return ["File", "Location", "Contact", "Poll"].includes(e.textContent) && r.getBoundingClientRect().width > e.getBoundingClientRect().width
      }).map((e) => e.textContent).join()`),
  ).toBe("")
  const invite = await open("/g/g_team/settings/invite", 320, 640)
  await invite.read("document.documentElement.style.fontSize = '32px'")
  await until("Share", () => invite.has("Share"))
  await sleep(SLIDE)
  expect(
    await invite.read<boolean>(
      'const e = [...document.querySelectorAll("button")].find((x) => x.checkVisibility() && x.textContent.trim() === "Share"); return e.getBoundingClientRect().right <= innerWidth - 12',
    ),
  ).toBe(true)
  const inbox = await open("/inbox", 320, 640)
  await inbox.read("document.documentElement.style.fontSize = '32px'")
  await until("the Inbox", () => inbox.has("Hussein Al-Hakim"))
  await sleep(SLIDE)
  // Its name is whole, beside "Mark all read".
  expect(
    await inbox.read<boolean>(
      'const h = [...document.querySelectorAll("[data-pane=main] h1")].find((e) => e.textContent === "Inbox"); return h.clientWidth > 0 && h.scrollWidth <= h.clientWidth',
    ),
  ).toBe(true)
  // The time stands beside the name or under it, never on it.
  expect(
    await inbox.read<number>(`
      let over = 0
      for (const li of document.querySelectorAll("[data-pane=main] li")) {
        const name = li.querySelector(".font-bold"), time = [...li.querySelectorAll("span.text-muted")].find((e) => /\\d:\\d/.test(e.textContent))
        if (!name || !time) continue
        const t = time.getBoundingClientRect()
        const r = document.createRange(); r.selectNodeContents(name)
        for (const n of r.getClientRects()) if (n.right > t.left + 1 && n.left < t.right && n.bottom > t.top + 2 && n.top < t.bottom - 2) over++
      }
      return over`),
  ).toBe(0)
}, 150_000)

test("with one chat, and so no Folder tabs, the list still says what needs me, in a low window too", async () => {
  for (const [w, h] of [
    [844, 390],
    [390, 844],
  ] as const) {
    const app = await open("/?chats=one", w, h)
    await until("what needs me", () => app.has("2 things need you"))
  }
}, 150_000)

test(
  "the line under a Group's name is whole in a narrow window with two panes",
  async () => {
    const app = await open("/g/g_team", 700, 900)
    const line =
      'const e = [...document.querySelectorAll("header a span")].find((x) => /^4 members/.test(x.textContent));'
    await until("the line", () => app.read<boolean>(`${line} return e !== undefined`))
    await until("its font", () => app.read<boolean>('return document.fonts.status === "loaded"'))
    await sleep(SLIDE)
    expect(
      await app.read<number>(
        `${line} const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width - e.getBoundingClientRect().width`,
      ),
    ).toBeLessThanOrEqual(0)
  },
  LONG,
)

test(
  "from a Thread on a phone another chat is two presses, and my status, notifications and theme three",
  async () => {
    const thread = async () => {
      const app = await open("/g/g_team", 390, 844)
      await app.tap("general")
      await sleep(SLIDE)
      await app.read('[...document.querySelectorAll("[data-replies]")].filter(seen).at(-1).click()')
      await until("the Thread", async () => (await app.path()).includes("thread="))
      await sleep(SLIDE)
      return app
    }
    const app = await thread()
    await app.tap("Search this chat")
    await until("a chat", async () => (await listed(app, "Recent chats and Rooms")).some((x) => x.includes("Hussein")))
    await app.tap("Hussein Al-Hakim")
    await comes(async () => (await app.path()).startsWith("/c/"), true)

    const other = await thread()
    const path = await other.path()
    await other.tap("Thread actions")
    await other.pick("My account")
    await until("the notifications", () => other.has("Notifications"))
    await until("a status", () => other.has("🍽️"))
    await other.tap("Dark")
    await comes(() => other.read<boolean>('return named("Dark").getAttribute("aria-checked") === "true"'), true)
    expect(await other.path()).toBe(path)
    // Beside the chat list, my photo is there, and the chat's own Search.
    await other.key("Escape")
    await other.resize(1440, 900)
    await sleep(SLIDE)
    await other.tap("Thread actions")
    await sleep(400)
    expect(
      await other.read<boolean>(
        'return [...document.querySelectorAll("[role^=menuitem]")].some((e) => e.textContent === "My account")',
      ),
    ).toBe(false)
  },
  LONG,
)

test(
  "who picks a person in New Chat and types at once writes to them, while the chat still slides in too",
  async () => {
    for (const width of [390, 1440]) {
      const app = await open("/", width, 844)
      await app.tap("New Chat, Group or Bot")
      await until("a person", () =>
        app.read<boolean>(
          'return [...document.querySelectorAll("[role=dialog] button")].some((e) => e.textContent.includes("Mama"))',
        ),
      )
      await sleep(500)
      const box = 'pane("main").querySelector("[role=textbox][contenteditable]")'
      await app.read(
        '[...document.querySelectorAll("[role=dialog] button")].find((e) => e.textContent.includes("Mama")).click()',
      )
      // As fast as somebody types, from the moment of the press.
      for (const key of "Hi there, how are you") {
        await app.view.cdp("Input.dispatchKeyEvent", { type: "keyDown", key, text: key, unmodifiedText: key })
        await app.view.cdp("Input.dispatchKeyEvent", { type: "keyUp", key })
        await sleep(45)
      }
      await comes(() => app.read<string>(`return ${box}?.textContent ?? ""`), "Hi there, how are you")
      await comes(() => app.read<boolean>(`return document.activeElement === ${box}`), true)
      await app.key("Enter")
      await until("my message", () =>
        app.read<boolean>(
          'return [...pane("main").querySelectorAll("[data-message-id]")].some((e) => e.textContent.includes("Hi there, how are you"))',
        ),
      )
    }
    // From the list nothing takes the keyboard: the messages stay whole on a phone.
    const list = await open("/", 390, 844)
    await list.tap("Mama")
    await sleep(SLIDE)
    expect(await list.read<boolean>("return document.activeElement.isContentEditable")).toBe(false)
  },
  LONG,
)

test(
  "the search of Settings, of the Feed and of Group settings finds chats and Rooms under what it is for",
  async () => {
    for (const [path, field] of [
      ["/settings", "Search settings"],
      ["/feed", "Search my Channels"],
      ["/g/g_team/settings", "Search settings"],
    ] as const) {
      const find = async (words: string) => {
        const app = await open(path, 390, 844)
        const input = `[...document.querySelectorAll('input[aria-label="${field}"]')].find(seen)`
        await until(field, () => app.read<boolean>(`return ${input} !== undefined`))
        await app.read(`${input}.focus()`)
        await app.type(words)
        return app
      }
      const room = await find("desig")
      await until("the Room", async () =>
        (await listed(room, "Chats and Rooms")).some((x) => x.includes("design · Nawah Team")),
      )
      await room.read(
        '[...document.querySelectorAll("section[aria-label=\\"Chats and Rooms\\"] button")].filter(seen)[0].click()',
      )
      await comes(async () => /^\/g\/g_team\/r\//.test(await room.path()), true)
      const chat = await find("hussein")
      await until("the chat", async () =>
        (await listed(chat, "Chats and Rooms")).some((x) => x.includes("Hussein Al-Hakim")),
      )
      await chat.read(
        '[...document.querySelectorAll("section[aria-label=\\"Chats and Rooms\\"] button")].filter(seen)[0].click()',
      )
      await comes(async () => (await chat.path()).startsWith("/c/"), true)
    }
    // What the field is for comes first.
    const both = await open("/settings", 390, 844)
    await until("the search", () =>
      both.read<boolean>('const e = [...document.querySelectorAll("input")].find(seen); e?.focus(); return !!e'),
    )
    await both.type("not")
    await until("a setting", () => both.has("Notifications"))
    // Until something is typed the page is as it was.
    const plain = await open("/settings", 390, 844)
    expect(await listed(plain, "Recent chats and Rooms")).toEqual([])
  },
  LONG,
)
