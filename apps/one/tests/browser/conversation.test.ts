// What a conversation promises (specs/ui): it opens where I left off and never jumps, draws only what is near the screen,
// and every action on a message works with keys, and can be taken back where it says so.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"
import { type App, focus, inChat, LONG, openChat } from "./talk.ts"

afterAll(stop)
const type = (app: App, text: string) => app.view.cdp("Input.insertText", { text })
const shiftTab = (app: App) => app.view.press("Tab", { modifiers: ["Shift"] })
/** Puts the focus on a message with the keyboard: from the composer back into the list, to its end, then up to it. */
const goTo = async (app: App, words: string) => {
  await app.read('pane("main").querySelector("[contenteditable]").focus()')
  for (let i = 0; i < 12 && !(await app.read<boolean>("return document.activeElement.dataset.stop !== undefined")); i++)
    await shiftTab(app)
  for (let was = ""; was !== (await focus(app));) {
    was = await focus(app)
    await app.key("ArrowDown")
  }
  for (let i = 0; i < 20 && !(await focus(app)).includes(words); i++) await app.key("ArrowUp")
  expect(await focus(app)).toContain(words)
}

/** The menu has the focus, so its letters work. */
const menuReady = (app: App) =>
  until("the menu", () => app.read<boolean>('return document.activeElement.closest("[data-surface]") !== null'))

test(
  "a long chat opens at the first unread message, stays there, and draws only what is near",
  async () => {
    const app = await open("/?long=3000", 390, 844)
    await openChat(app, "Zahraa Ali")
    const line = () =>
      inChat<number>(
        app,
        'return Math.round(main.querySelector("[data-unread]").getBoundingClientRect().top - main.querySelector("[data-topbar]").getBoundingClientRect().bottom)',
      )
    const at = await line()
    expect(at).toBeGreaterThanOrEqual(0)
    expect(at).toBeLessThan(60)
    await app.read(
      '(() => { const d = nawahFake; const c = [...d.conversations.values()].find((x) => x.kind === "chat" && d.participants.get(x.id).has("p_zahraa")).id; d.emit({ _tag: "MessageUpserted", message: d.insertMessage({ conversationId: c, authorId: "p_zahraa", body: "One more" }) }) })()',
    )
    await sleep(1200)
    expect(Math.abs((await line()) - at)).toBeLessThanOrEqual(1)
    expect(await inChat<number>(app, "return all.length")).toBeLessThan(200)
    // The way back says how many are below, and leads there.
    await until("the way back", () => app.read<boolean>('return document.querySelector("[data-jump]") !== null'))
    await app.read('document.querySelector("[data-jump]").click()')
    await comes(
      () => inChat<boolean>(app, 'return msgWith("One more")?.getBoundingClientRect().bottom < innerHeight'),
      true,
    )
  },
  LONG,
)

test(
  "on a phone four times slower it still opens at the first unread message",
  async () => {
    const app = await open("/?long=3000", 390, 844)
    await app.view.cdp("Emulation.setCPUThrottlingRate", { rate: 4 })
    await openChat(app, "Zahraa Ali")
    const under = await inChat<number>(
      app,
      'return Math.round((main.querySelector("[data-unread]")?.getBoundingClientRect().top ?? -999) - main.querySelector("[data-topbar]").getBoundingClientRect().bottom)',
    )
    expect(under).toBeGreaterThanOrEqual(0)
    expect(under).toBeLessThan(60)
  },
  LONG,
)

test(
  "the message I read stays on top when the window changes",
  async () => {
    const app = await open("/?long=600", 390, 844)
    await openChat(app, "Zahraa Ali")
    const top = (id?: string) =>
      inChat<{ id: string; y: number } | null>(
        app,
        `const bar = main.querySelector("[data-topbar]").getBoundingClientRect().bottom; const e = ${id ? `all.find((x) => x.dataset.messageId === "${id}")` : "all.find((x) => x.getBoundingClientRect().top > bar)"}; return e ? { id: e.dataset.messageId, y: e.getBoundingClientRect().top - bar } : null`,
      )
    // Once it stands still: the chat is still coming in, and moves by some pixels.
    await sleep(SLIDE)
    const was = (await top())!
    for (const [w, h] of [
      [1024, 768],
      [390, 844],
    ] as const) {
      await app.resize(w, h)
      await sleep(SLIDE)
      const now = await top(was.id)
      expect(now).not.toBeNull()
      expect(Math.abs(now!.y - was.y)).toBeLessThanOrEqual(1)
    }
  },
  LONG,
)

test(
  "with keys alone: reply, react, change and delete a message, and take the delete back",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await goTo(app, "Wadi Hanifa")
    await app.key("Enter")
    await menuReady(app)
    await app.key("r")
    await comes(() => focus(app), "composer:")
    await comes(() => app.has("Reply"), true)
    await type(app, "From the keyboard")
    await app.key("Enter")
    await until("my message", () => inChat<boolean>(app, 'return msgWith("From the keyboard") !== undefined'))
    // The last of mine, changed in the composer; Escape would leave it.
    await app.key("ArrowUp")
    await comes(() => focus(app), "composer:From the keyboard")
    await type(app, ", again")
    await app.key("Enter")
    await comes(
      () => inChat<boolean>(app, 'return /again.*edited/.test(msgWith("From the keyboard").textContent)'),
      true,
    )
    // The composer is mine again, empty.
    await comes(() => focus(app), "composer:")
    await goTo(app, "From the keyboard")
    await app.key("Enter")
    await menuReady(app)
    await app.key("Backspace")
    await app.tap("Delete for everyone")
    await comes(() => inChat<boolean>(app, 'return msgWith("From the keyboard") === undefined'), true)
    await app.tap("Undo")
    await comes(() => inChat<boolean>(app, 'return msgWith("From the keyboard") !== undefined'), true)
  },
  LONG,
)

test(
  "Reply in Thread opens the Thread ready to type",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await goTo(app, "Pushed the fix")
    await app.key("Enter")
    await menuReady(app)
    await app.key("t")
    await until("the Thread's composer", () =>
      app.read<boolean>(
        'return pane("side").contains(document.activeElement) && document.activeElement.isContentEditable',
      ),
    )
  },
  LONG,
)

/** Opens the menu of the message with these words by keys, and picks what starts with `item`. */
const pick = async (app: App, words: string, ...items: ReadonlyArray<string>) => {
  await goTo(app, words)
  await app.key("Enter")
  for (const item of items) await app.pick(item)
}

test(
  "a message of somebody else can go only for me, and comes back with Undo",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await pick(app, "Wadi Hanifa", "Delete")
    await until("the question", () => app.has("Delete only for me"))
    // Not mine, and nobody manages a Chat.
    expect(await app.has("Delete for everyone")).toBe(false)
    await app.tap("Delete only for me")
    await comes(() => inChat<boolean>(app, 'return msgWith("Wadi Hanifa") === undefined'), true)
    await app.tap("Undo")
    await comes(() => inChat<boolean>(app, 'return msgWith("Wadi Hanifa") !== undefined'), true)
    await pick(app, "Wadi Hanifa", "Delete")
    await app.tap("Delete only for me")
    await app.tap("Close")
    await comes(
      () =>
        app.read<boolean>(
          'const m = [...nawahFake.messages.values()].flat().find((x) => x.body.startsWith("Wadi Hanifa")); return m.deletedAt === null && nawahFake.hidden.has(m.id)',
        ),
      true,
    )
  },
  LONG,
)

test(
  "somebody who asks to chat: no composer until I accept, then I can write at once",
  async () => {
    const app = await open("/", 390, 844)
    await app.read('nawahFake.receiveRequest("p_mahdi", "Can I ask about the book club?")')
    // The card over the list, then the person in it.
    await app.tap("1 person wants to chat")
    await openChat(app, "Mahdi")
    expect(await inChat<boolean>(app, 'return main.querySelector("[contenteditable]") === null')).toBe(true)
    // Its one message, and what its menu has.
    await app.read('pane("main").querySelector("[data-stop]").focus()')
    await app.key("Enter")
    await sleep(500)
    // Nothing answers it before that: no reactions, no reply.
    expect(await app.has("React with 👍")).toBe(false)
    expect(await app.has("Reply")).toBe(false)
    await app.key("Escape")
    await sleep(500)
    await app.tap("Accept")
    await comes(() => focus(app), "composer:")
  },
  LONG,
)

test(
  "a request I turn down leaves with its chat",
  async () => {
    const app = await open("/", 1440, 900)
    await app.read('nawahFake.receiveRequest("p_mahdi", "Can I ask about the book club?")')
    // The card over the list, then the person in it.
    await app.tap("1 person wants to chat")
    await openChat(app, "Mahdi")
    await app.read(
      '[...pane("main").querySelectorAll("[data-gate] button")].find((b) => b.textContent === "Delete").click()',
    )
    await until("the question", () => app.read<boolean>('return document.querySelector("[role=alertdialog]") !== null'))
    await app.read(
      '[...document.querySelectorAll("[role=alertdialog] button")].find((b) => b.textContent === "Delete").click()',
    )
    await comes(() => app.has("Mahdi"), false)
  },
  LONG,
)

test(
  "one Thread is muted from its own menu, and heard again",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Nawah Team")
    const root = await app.read<string>(
      'return [...nawahFake.messages.values()].flat().find((m) => m.body.startsWith("Plan for this week")).id',
    )
    await app.read(
      `history.pushState({}, "", location.pathname + "?thread=${root}&fake=1"); dispatchEvent(new PopStateEvent("popstate"))`,
    )
    await sleep(SLIDE)
    const muted = () => app.read<boolean>('return pane("side").querySelector("[aria-label=Muted]") !== null')
    const choose = async (...names: ReadonlyArray<string>) => {
      await app.tap("Thread actions")
      for (const name of names) await app.pick(name)
    }
    await choose("Mute", "For 8 hours")
    await comes(muted, true)
    expect(await app.read<boolean>(`return nawahFake.thread("${root}").mutedUntil > Date.now()`)).toBe(true)
    await sleep(SLIDE)
    await choose("Unmute")
    await comes(muted, false)
  },
  LONG,
)

test(
  "a member's card takes the focus from its row and gives it back, also after the full profile",
  async () => {
    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      const app = await open("/g/g_team", w, h)
      await openChat(app, "general")
      const row = () =>
        app.read<boolean>('return document.activeElement === document.querySelector("[data-member=p_hussein]")')
      const inCard = () =>
        app.read<boolean>(
          'const d = document.activeElement.closest("[role=dialog]"); return d !== null && !d.matches("[data-surface]") && d.getAttribute("aria-label") === "Hussein Al-Hakim"',
        )
      // Beside a wide conversation the list is open already.
      if (w === 390) {
        await app.tap("More about this chat")
        await app.pick("Members")
      }
      await until("the list", () =>
        app.read<boolean>('const r = document.querySelector("[data-member=p_hussein]"); r?.focus(); return !!r'),
      )
      await app.key("Enter")
      await comes(inCard, true)
      await app.key("Escape")
      await comes(row, true)
      await app.key("Enter")
      await comes(inCard, true)
      // Its first control: photo and name, which open the profile.
      await app.key("Tab")
      await app.key("Enter")
      await until("the profile", () => app.read<boolean>('return document.querySelector("[data-surface]") !== null'))
      await sleep(SLIDE)
      await app.key("Escape")
      await comes(row, true)
    }
  },
  LONG,
)

test(
  "a change that is saved late leaves the focus where I went meanwhile",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    // A slow server, then a slow page: the frame in which the composer takes the focus again comes late.
    for (const late of [
      'nawahFake.trouble.slow.set("messages.edit", 1200)',
      "nawahFake.trouble.slow.clear(); const next = requestAnimationFrame; window.requestAnimationFrame = (f) => setTimeout(() => next(f), 400)",
    ]) {
      await app.read('pane("main").querySelector("[contenteditable]").focus()')
      await app.key("ArrowUp")
      await until("the edit", async () => /^composer:./.test(await focus(app)))
      await type(app, " x")
      await app.read(late)
      await app.key("Enter")
      if (late.includes("next")) await comes(() => focus(app), "composer:")
      await app.key("Tab")
      await shiftTab(app)
      await app.read('document.querySelector("[data-stop]").focus()')
      await app.key("ArrowDown")
      const there = await focus(app)
      expect(there).not.toContain("composer:")
      await sleep(1600)
      expect(await focus(app)).toBe(there)
    }
  },
  LONG,
)

test(
  "a sender's card shows for a mouse that moves to them, not when they scroll under one at rest",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await openChat(app, "general")
    const mouse = (x: number, y: number) => app.view.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })
    const card = () => app.read<boolean>('return document.querySelector("[data-sender-card]") !== null')
    /** The last photo but one. */
    const face = () =>
      inChat<{ x: number; y: number }>(
        app,
        'const r = [...main.querySelectorAll("[data-sender-open][aria-hidden]")].at(-2).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }',
      )
    const at = await face()
    await mouse(at.x, at.y + 40)
    await inChat(
      app,
      'for (let e = all.at(-1); e !== main; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 40 && getComputedStyle(e).overflowY !== "visible") { e.scrollTop -= 40; break }',
    )
    await comes(async () => Math.round((await face()).y - at.y), 40)
    await sleep(900)
    expect(await card()).toBe(false)
    await mouse(at.x + 2, at.y + 40)
    await comes(card, true)
  },
  LONG,
)

test(
  "a message right under the bar stays where it is at another width, however the ones around it wrap",
  async () => {
    // [from, to]: a phone unfolds and folds.
    const sizes = [
      [390, 844, 768, 1024],
      [884, 1104, 412, 915],
    ] as const
    for (const [w, h, w2, h2] of sizes) {
      const app = await open("/", w, h)
      await app.tap("Hussein Al-Hakim")
      await sleep(SLIDE)
      const bubble = `const m = pane("main"), bar = m.querySelector("[data-topbar]").getBoundingClientRect().bottom
        const at = (e) => (e.querySelector("[data-bubble]") ?? e).getBoundingClientRect().top - bar
        const all = [...m.querySelectorAll("[data-message-id]")]`
      const first = () =>
        app.read<{ id: string; y: number }>(
          `${bubble}; const e = all.filter((e) => at(e) >= -10).sort((a, b) => at(a) - at(b))[0]; return { id: e.dataset.messageId, y: at(e) }`,
        )
      const wheel = async (deltaY: number) => {
        await app.view.cdp("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: w - 150,
          y: 400,
          deltaX: 0,
          deltaY,
        })
        await sleep(600)
      }
      // A long message further up, then it and its neighbours at the edge itself.
      for (let i = 0; i < 4; i++) {
        await wheel(-230)
        const near = await first()
        await wheel(near.y - 4)
        const { id, y } = await first()
        const now = () => app.read<number>(`${bubble}; return at(all.find((e) => e.dataset.messageId === "${id}"))`)
        const room = () =>
          app.read<number>(
            `let e = pane("main").querySelector("[data-message-id]"); while (!/auto|scroll/.test(getComputedStyle(e).overflowY)) e = e.parentElement; return e.scrollHeight - e.scrollTop - e.clientHeight`,
          )
        await app.resize(w2, h2)
        await sleep(1300)
        // At the end of the chat there is nothing left to scroll by.
        if ((await room()) > 2) expect(Math.abs((await now()) - y)).toBeLessThanOrEqual(2)
        await app.resize(w, h)
        await sleep(1300)
        expect(Math.abs((await now()) - y)).toBeLessThanOrEqual(2)
      }
    }
  },
  LONG,
)
