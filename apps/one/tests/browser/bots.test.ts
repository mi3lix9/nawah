// A Bot's turn, its Approvals and New Bot in the real app, with the keyboard alone.
import { afterAll, expect } from "bun:test"
import { comes, open, SLIDE, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
const LONG = 45_000
type App = Awaited<ReturnType<typeof open>>

const focused = (app: App) =>
  app.read<string>(
    'const e = document.activeElement; return (e.getAttribute("aria-label") || (e.id && document.querySelector(`label[for="${e.id}"]`)?.textContent) || e.textContent).trim()',
  )
/** Tab until what has the focus is called this. */
const tabTo = async (app: App, name: string) => {
  for (let i = 0; i < 90; i++) {
    if ((await focused(app)).startsWith(name)) return
    await app.view.press("Tab")
    await sleep(15)
  }
  throw new Error(`Tab never reached ${name}`)
}
const press = async (app: App, name: string) => {
  await tabTo(app, name)
  await app.key("Enter")
}
const shows = (app: App, words: string) =>
  until(words, () => app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`))
const type = (app: App, text: string) => app.view.cdp("Input.insertText", { text })

/** The Bot's chat on its start screen, and a first message to it. */
const say = async (app: App, text: string) => {
  await until("a message box", () =>
    app.read<boolean>(
      'const e = pane("main").querySelector(".md-editor"); e?.focus(); return document.activeElement === e',
    ),
  )
  await type(app, text)
  await sleep(80)
  await app.key("Enter")
}
const chat = async (width: number, height: number) => {
  const app = await open("/", width, height)
  await app.tap("Atlas")
  await sleep(SLIDE)
  await app.tap("New Thread")
  await sleep(300)
  return app
}

test(
  "an Approval is answered with the keyboard, says what Always allow covers, and keeps the focus",
  async () => {
    const app = await chat(390, 844)
    await say(app, "check the site")
    await shows(app, "Can I run this command on")
    await press(app, "Always allow…")
    await shows(app, "Every \u2066bun run test\u2069 command")
    await tabTo(app, "Only this command")
    await app.key("ArrowDown")
    await press(app, "Always allow")
    await shows(app, "Always allowed")
    await comes(() => app.read<boolean>('return document.activeElement?.closest("[data-answered]") !== null'), true)
  },
  LONG,
)

test(
  "what I read stays where it is while a long answer is written",
  async () => {
    const app = await chat(1024, 768)
    await say(app, "long answer")
    const list =
      '[...pane("main").querySelectorAll("[role=log] *")].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY))'
    await until("a long answer", () => app.read<boolean>(`return ${list}.scrollHeight > 3 * innerHeight`))
    await app.read(`${list}.scrollTop -= 900`)
    await sleep(200)
    const at = () =>
      app.read<{ top: number; length: number }>(
        `const l = ${list}; window.mark ??= [...l.querySelectorAll(".turn-caret > *")].find((e) => e.getBoundingClientRect().top > 200); return { top: window.mark.getBoundingClientRect().top, length: l.textContent.length }`,
      )
    const before = await at()
    await sleep(1500)
    const after = await at()
    expect(after.length).toBeGreaterThan(before.length + 500)
    expect(Math.abs(after.top - before.top)).toBeLessThan(2)
  },
  LONG,
)

test(
  "a long answer is whole down to its round end in every frame while it is written",
  async () => {
    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      const app = await chat(w, h)
      await say(app, "long answer")
      await until("a long answer", () => app.read<boolean>('return pane("main").innerText.includes("Part 41:")'))
      // One plays a row that grew by cutting it (`clip-path`) and letting the cut out again.
      const seen = (await app.view.evaluate(`(async () => {
        const main = document.querySelector("[data-pane=main]")
        const seen = { cut: 0, grew: 0 }
        const last = () => [...main.querySelectorAll("[data-bubble]")].at(-1)
        const height = last().offsetHeight
        for (let i = 0; i < 60; i++) {
          await new Promise(requestAnimationFrame)
          for (let e = last(); e !== main; e = e.parentElement) {
            const by = /^inset\\(\\S+ \\S+ ([\\d.]+)px/.exec(e.style.clipPath)
            if (by) seen.cut = Math.max(seen.cut, Number(by[1]))
          }
        }
        seen.grew = last().offsetHeight - height
        return seen
      })()`)) as { cut: number; grew: number }
      expect(seen.grew).toBeGreaterThan(200)
      expect([w, seen.cut]).toEqual([w, 0])
    }
  },
  LONG,
)

test(
  "the caret stands after the last word, in a list too",
  async () => {
    const app = await chat(390, 844)
    await say(app, "long answer")
    // Drawn on what holds the words, not on the row of the list's item, where it would go to its far end.
    const inList = await until("a list being written", () =>
      app.read<{ words: boolean; row: boolean } | null>(`
        const item = document.querySelector(".turn-caret > :last-child > :is(ul, ol):last-child > li:last-child")
        const has = (e) => getComputedStyle(e, "::after").content !== "none"
        return item?.lastElementChild.lastElementChild && { words: has(item.lastElementChild.lastElementChild), row: has(item) }`),
    )
    expect(inList).toEqual({ words: true, row: false })
  },
  LONG,
)

test(
  "a turn that breaks says what to do, and a message its computer can't take can be cancelled",
  async () => {
    const app = await chat(390, 844)
    await say(app, "go offline")
    await shows(app, "Its computer went offline in the middle")
    await shows(app, "Turn on")
    await say(app, "are you there")
    await shows(app, "Atlas\u2069 is waiting for")
    await press(app, "Cancel the message")
    await comes(() => app.has("Cancel the message"), false)
  },
  LONG,
)

test(
  "New Bot, from what it does to its chat",
  async () => {
    const app = await open("/settings/bots", 390, 844)
    await press(app, "New Bot")
    await shows(app, "What should your Bot do?")
    await press(app, "Next")
    await shows(app, "Write one line, or pick an idea below.")
    await tabTo(app, "What should your Bot do?")
    await type(app, "Tell me every morning what needs me")
    await press(app, "Next")
    await shows(app, "Who is it for?")
    await press(app, "Next")
    await shows(app, "Give it a name and a face")
    await tabTo(app, "Name")
    // Letters no handle can have: it gets one by itself.
    await type(app, "سنّي")
    await press(app, "Next")
    await shows(app, "Where does it work?")
    await press(app, "Create the Bot")
    await until("its chat", async () => (await app.path()).startsWith("/c/"))
    await shows(app, "What can I do for you?")
  },
  LONG,
)

/** The open Thread's name and what is under the Bot's, in its top bar. */
const bar = (app: App) => app.read<string>('return pane("main").querySelector("[data-topbar]").innerText')

test(
  "while the Bot works Stop is in the message box, writing brings Send back, and one press stops it",
  async () => {
    const app = await chat(390, 844)
    await say(app, "long answer")
    const box = (name: string) =>
      app.read<boolean>(
        `return [...pane("main").querySelectorAll("[data-composer] button")].some((e) => seen(e) && e.getAttribute("aria-label") === "${name}")`,
      )
    await until("Stop", () => box("Stop Atlas"))
    expect(await bar(app)).not.toContain("Stop")
    // Its Thread has a message box of its own, and I was writing: I go on there.
    await type(app, "x")
    await comes(() => box("Send"), true)
    expect(await box("Stop Atlas")).toBe(false)
    await app.key("Backspace")
    await comes(() => box("Stop Atlas"), true)
    await app.tap("Stop Atlas")
    await shows(app, "Stopped")
    await comes(() => box("Stop Atlas"), false)
    // What it should do instead is written next.
    expect(await app.read<boolean>('return document.activeElement === pane("main").querySelector(".md-editor")')).toBe(
      true,
    )
  },
  LONG,
)

test(
  "in a low window the card I answer isn't covered by the line that leads to it",
  async () => {
    const app = await chat(844, 390)
    await say(app, "ask me something")
    await shows(app, "Which checks should I run after?")
    await sleep(700)
    await comes(() => app.read<boolean>('return document.body.innerText.includes("1 Approval waiting")'), false)
    await app.tap("New Thread")
    await shows(app, "1 Approval waiting")
  },
  LONG,
)

test(
  "on a phone Escape goes back a page in a Bot window, then closes it",
  async () => {
    const app = await open("/settings/bots", 390, 844)
    await app.tap("Atlas")
    await app.tap("Automatic tasks")
    await app.tap("Morning briefing")
    const pages = ["Automatic tasks", "Bot settings"]
    for (const title of pages) {
      await app.key("Escape")
      await comes(() => app.read<string>('return document.querySelector("[role=dialog] h2")?.innerText ?? ""'), title)
    }
    await app.key("Escape")
    await comes(() => app.read<boolean>('return document.querySelector("[role=dialog]") === null'), true)
  },
  LONG,
)

test(
  "a Bot's Thread and its start screen say that the connection is gone",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Atlas")
    await app.read("nawahFake.trouble.setOnline(false)")
    await shows(app, "You're offline")
    await app.tap("New Thread")
    await shows(app, "What can I do for you?")
    await shows(app, "You're offline")
  },
  LONG,
)

test(
  "Stop is there while the Bot works in another Thread, says which, and stops that one",
  async () => {
    const app = await chat(390, 844)
    await say(app, "long answer")
    await until("Stop", () => app.has("Stop Atlas"))
    await app.tap("New Thread")
    await until("Stop for the other Thread", () => app.has("Stop \u2068Atlas\u2069 in “\u2068long answer"))
    expect(await bar(app)).toContain("Works in “\u2068long answer")
    await app.tap("Stop \u2068Atlas\u2069 in")
    await comes(() => app.has("Stop"), false)
  },
  LONG,
)

test(
  "an Approval that closes doesn't move another's button while it is pressed",
  async () => {
    const app = await chat(390, 844)
    await say(app, "three things")
    const cards = '[...document.querySelectorAll("[id^=approval-]")].filter(seen)'
    await until("three Approvals", () => app.read<boolean>(`return ${cards}.length === 3`))
    // The next in line is one line now, and opens as soon as the first is answered.
    await sleep(500)
    const at = await app.read<{ x: number; y: number; w: number; h: number }>(
      `window.pressed = ${cards}[1]; return box(window.pressed)`,
    )
    await sleep(200)
    // Its middle: a pressed button is drawn a little smaller.
    const place = () =>
      app.read<{ x: number; y: number; w: number }>(
        "const r = box(window.pressed); return { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w }",
      )
    const before = await place()
    const mouse = (type: string) =>
      app.view.cdp("Input.dispatchMouseEvent", {
        type,
        ...{ x: at.x + at.w / 2, y: at.y + at.h / 2, button: "left", buttons: 1, clickCount: 1 },
      })
    await mouse("mousePressed")
    // Somebody answers the first one elsewhere at that moment.
    await app.read(`[...${cards}[0].querySelectorAll("button")].find((b) => b.textContent === "Allow once").click()`)
    await sleep(500)
    const now = await place()
    expect(now.w).toBeGreaterThan(0)
    expect(Math.abs(now.x - before.x)).toBeLessThan(1)
    expect(Math.abs(now.y - before.y)).toBeLessThan(1)
    await mouse("mouseReleased")
    await until("the first one's answer", () =>
      app.read<boolean>('return document.querySelector("[data-answered]") !== null'),
    )
    await until("the next one, open", () =>
      app.read<boolean>(`return ${cards}.at(-2).textContent.includes("Allow once")`),
    )
  },
  LONG,
)

test(
  "who may use a Bot, and guest mode, say whose computer and AI plan it runs on",
  async () => {
    const app = await open("/settings/bots", 1024, 768)
    await app.tap("Atlas")
    const says = "it works on \u2068ali-laptop\u2069 and uses your AI plan"
    await shows(app, "Where does the Bot work?")
    await shows(app, says)
    await app.tap("People")
    await shows(app, "Who can use it?")
    await shows(app, says)
  },
  LONG,
)

test(
  "what doesn't load says so and can be tried again: a Thread and the list of Threads",
  async () => {
    const app = await open("/?fail=threads.list,threads.inConversation", 1024, 768)
    /** The server is well again. */
    const heal = () => app.read("nawahFake.trouble.fail.clear()")
    await app.tap("Atlas")
    const failed = (id: string) => () =>
      app.read<boolean>(`return /Couldn't load this|The messages didn't load/.test(pane("${id}").innerText)`)
    await until("the Thread's failure", failed("main"))
    // The message box stays at the bottom.
    expect(await app.read<number>('return innerHeight - box(pane("main").querySelector(".md-editor")).y')).toBeLessThan(
      120,
    )
    await app.tap("All Threads")
    await until("the list's failure", failed("side"))
    await heal()
    await app.tap("Try again")
    await until("a list", async () => !(await failed("main")()) || !(await failed("side")()))
    await app.tap("Try again")
    await until("both", async () => !(await failed("main")()) && !(await failed("side")()))
  },
  LONG,
)

test(
  "Connections that don't load aren't shown as none",
  async () => {
    const app = await open("/settings/bots?fail=connections.list", 1024, 768)
    await app.tap("Atlas")
    await app.tap("Connections")
    await shows(app, "Couldn't load this")
    await app.read("nawahFake.trouble.fail.clear()")
    await app.tap("Try again")
    await comes(() => app.read<boolean>('return document.body.innerText.includes("Couldn\'t load this")'), false)
  },
  LONG,
)

test(
  "a computer's models that don't load are missed out loud",
  async () => {
    const app = await open("/settings/bots?fail=connectors.models", 1024, 768)
    await app.tap("Atlas")
    await app.tap("More options")
    await shows(app, "Couldn't load this")
    await app.read("nawahFake.trouble.fail.clear()")
    await app.tap("Try again")
    await comes(() => app.read<boolean>('return document.body.innerText.includes("Couldn\'t load this")'), false)
  },
  LONG,
)

test(
  "a Connection in Bot settings opens its page in the Group's settings",
  async () => {
    const app = await open("/settings/bots", 1024, 768)
    await app.tap("Atlas")
    await app.tap("Connections")
    await app.tap("Telegram")
    await comes(async () => /^\/g\/[^/]+\/settings\/connections\/new-telegram$/.test(await app.path()), true)
    await comes(() => app.read<boolean>('return document.body.innerText.includes("Group not found")'), false)
  },
  LONG,
)

test("a turn that waits for an Approval shows no writing cursor", async () => {
  const app = await open("/", 390, 844)
  await app.tap("Atlas, Bot")
  await sleep(900)
  await app.tap("New Thread")
  await app.type("check the site")
  await app.key("Enter")
  await until("the Approval", () => app.has("Allow once"))
  expect(await app.read<number>('return document.querySelectorAll(".turn-caret").length')).toBe(0)
}, 90_000)
