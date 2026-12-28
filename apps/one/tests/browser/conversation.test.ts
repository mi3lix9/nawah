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

/** Opens the menu of a message with the keys; again when the composer took the focus back in between, after an edit. */
const menuOf = (app: App, words: string) =>
  until(`the menu of ${words}`, async () => {
    await goTo(app, words)
    await app.key("Enter")
    for (const end = Date.now() + 2000; Date.now() < end; await sleep(40))
      if (await app.read<boolean>('return document.activeElement.closest("[data-surface]") !== null')) return true
    return false
  })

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

/** Sends two lines, and tells for every frame until it stands: where the message above is, and the new one's height and
 *  opacity. */
const sendTwoLines = async (app: App) => {
  await openChat(app, "Hussein Al-Hakim")
  await sleep(600)
  await app.read('pane("main").querySelector("[data-editor]").focus()')
  await type(app, "Two lines of words that go up from the composer")
  await sleep(600)
  return inChat<Array<{ y: number; h: number; o: number; t: number }>>(
    app,
    `const above = [...main.querySelectorAll("[data-bubble]")].at(-1)
    const seenOf = (e) => { let o = 1; for (let x = e; x && x !== main; x = x.parentElement) o *= Number(getComputedStyle(x).opacity); return o }
    const at = () => {
      const mine = [...main.querySelectorAll("[data-bubble]")].findLast((e) => e.textContent.includes("from the composer"))
      return { y: Math.round(above.getBoundingClientRect().y), h: mine ? Math.round(mine.getBoundingClientRect().height) : 0, o: mine ? seenOf(mine) : 0, t: performance.now() - began }
    }
    const began = performance.now()
    const frames = [at()]
    const end = performance.now() + 900
    named("Send").click()
    return new Promise((done) => {
      const step = () => { frames.push(at()); if (performance.now() < end) requestAnimationFrame(step); else done(frames) }
      requestAnimationFrame(step)
    })`,
  )
}

test(
  "what I send goes up in one movement, as tall from the first frame as it stays",
  async () => {
    const app = await open("/", 390, 844)
    const frames = await sendTwoLines(app)
    const ys = frames.map((f) => f.y)
    // Up, and never down on the way, but for a few pixels: two frames of a spring don't fall on whole ones. (The composer
    // gives back 24.)
    expect(ys.at(-1)!).toBeLessThan(ys[0]!)
    expect(Math.max(...ys)).toBeLessThanOrEqual(ys[0]! + 5)
    expect([...new Set(frames.map((f) => f.h).filter((h) => h > 0))]).toHaveLength(1)
  },
  LONG,
)

test(
  "with reduced motion the list stands at once where it goes, and what I send fades in",
  async () => {
    const app = await open("/", 390, 844)
    await app.view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    })
    const frames = await sendTwoLines(app)
    // One step, to where it stays, but for the lines the composer gives back (24 px): that is read before it is laid out.
    const places = frames.map((f) => f.y).filter((y, i, all) => y !== all[i - 1])
    expect(places.length).toBeLessThanOrEqual(4)
    expect(Math.min(...places.slice(1))).toBeGreaterThanOrEqual(Math.min(places.at(-1)!, places[0]!) - 30)
    // It comes from nothing, and never goes back. (A busy machine may draw its first frame when the fade is over.)
    const shown = frames.filter((f) => f.o > 0)
    const faded = shown.map((f) => f.o)
    if (shown[0]!.t < 100) expect(faded[0]!).toBeLessThan(0.9)
    expect(faded.every((o, i) => i === 0 || o >= faded[i - 1]! - 0.01)).toBe(true)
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
      // It gets there in a few frames, the last but one 3 px off, and a busy machine takes longer for them. The list
      // moves by whole pixels while it measures its rows, so it can be a little more than one off.
      await comes(async () => Math.abs(((await top(was.id))?.y ?? Infinity) - was.y) < 2, true)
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
    await menuOf(app, "From the keyboard")
    await app.key("Backspace")
    await until("the question", () => app.has("Delete for everyone"))
    // In the page: Undo is there for six seconds, and on a busy machine two presses from here take longer.
    const undone = await inChat<boolean>(
      app,
      `named("Delete for everyone").click()
      // Mine: the answer to it may quote its words.
      const there = () => [...main.querySelectorAll("[data-side=me]")].some((e) => e.textContent.includes("From the keyboard"))
      return new Promise((done) => {
        const end = performance.now() + 5500
        const step = () => {
          const undo = named("Undo")
          if (!there() && undo) return undo.click(), done(true)
          if (performance.now() > end) done(false)
          else requestAnimationFrame(step)
        }
        step()
      })`,
    )
    // It had gone, and Undo was there to press.
    expect(undone).toBe(true)
    await comes(
      () =>
        inChat<boolean>(
          app,
          'return all.some((e) => e.dataset.side === "me" && e.textContent.includes("From the keyboard"))',
        ),
      true,
    )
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
      await app.tap("More about this chat")
      await app.pick("Who is in this Room")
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
          `${bubble}; const e = all.filter((e) => at(e) >= -1).sort((a, b) => at(a) - at(b))[0]; return { id: e.dataset.messageId, y: at(e) }`,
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

/** The pill's top edge and the last message's bottom, as they are painted, for the frames after `act`. */
const pillFrames = (app: App, act: string) =>
  inChat<Array<[number, number]>>(
    app,
    `const pill = main.querySelector(".write-pill")
    const last = [...main.querySelectorAll("[data-bubble]")].at(-1)
    const at = () => {
      // The row's own top is the pill's; without one it is the glass.
      const glass = pill.querySelector(":scope > .glass") ?? pill
      return [Math.round(glass.getBoundingClientRect().y), Math.round(last.getBoundingClientRect().bottom)]
    }
    const frames = [at()]
    const painted = new MessageChannel()
    painted.port1.onmessage = () => frames.push(at());
    ${act}
    return new Promise((done) => {
      const end = performance.now() + 700
      const step = () => { painted.port2.postMessage(0); if (performance.now() < end) requestAnimationFrame(step); else done(frames) }
      requestAnimationFrame(step)
    })`,
  )

test(
  "what I reply to comes up over the composer together with the list, and goes down with it",
  async () => {
    const app = await open("/", 390, 844)
    await openChat(app, "Hussein Al-Hakim")
    await goTo(app, "Pushed the fix")
    await app.key("Enter")
    await menuReady(app)
    await sleep(SLIDE)
    const up = await pillFrames(
      app,
      '[...document.querySelectorAll("[role=menuitem]")].find((e) => e.textContent.startsWith("Reply")).click()',
    )
    await sleep(300)
    const down = await pillFrames(app, 'named("Cancel reply").click()')
    for (const [frames, way] of [
      [up, -1],
      [down, 1],
    ] as const) {
      const [first, last] = [frames[0]!, frames.at(-1)!]
      const by = Math.abs(last[0] - first[0])
      expect(by).toBeGreaterThan(40)
      expect(last[1] - first[1]).toBe(last[0] - first[0])
      // Not in one step, never past the ends, and never apart by more than a frame of it.
      expect(
        frames.filter(([pill]) => Math.abs(pill - first[0]) > 4 && Math.abs(pill - last[0]) > 4).length,
      ).toBeGreaterThan(0)
      const gap = first[0] - first[1]
      for (const [pill, message] of frames) {
        expect((message - first[1]) * way).toBeGreaterThanOrEqual(-3)
        expect(Math.abs(pill - message - gap)).toBeLessThanOrEqual(by / 3)
      }
    }
  },
  LONG,
)

test("the reply count of a Thread where an Approval waits says whose OK, before the Thread was ever opened", async () => {
  const app = await open("/g/g_team", 390, 844)
  await app.tap("releases")
  await until("the reply line", () =>
    app.read<boolean>(
      'return [...document.querySelectorAll("[data-replies]")].some((e) => e.textContent.startsWith("Waits for \u2068Hussein"))',
    ),
  )
}, 90_000)

/** In a Bot's Thread with many messages, while the Bot asks for an OK in another one: "1 Approval waiting" comes. */
const asksElsewhere = async (width: number, height: number) => {
  const app = await open("/", width, height)
  await openChat(app, "Atlas, Bot")
  await app.read(`
    const d = nawahFake
    const bot = [...d.bots.values()].find((b) => b.handle === "atlas")
    const chat = [...d.conversations.values()].find((c) => c.botId === bot.id)
    const say = (body, threadRootId = null) => {
      const m = d.insertMessage({ conversationId: chat.id, threadRootId, authorId: d.meId, body })
      d.emit({ _tag: "MessageUpserted", message: m })
      return m
    }
    const open = document.querySelector("[data-thread=full] [data-message-id]").dataset.messageId
    for (let i = 0; i < 40; i++) say("Note number " + i, open)
    window.ask = () => d.startTurn(bot.id, chat, say("check the site"))
    window.answer = () => d.decide([...d.approvals.values()].findLast((a) => a.state === "pending" && a.botId === bot.id).id, "deny")`)
  await until("the notes", () => inChat<boolean>(app, 'return msgWith("Note number 39") !== undefined'))
  await sleep(800)
  return app
}
/** From `what` until the line is there (or gone), frame by frame: where a message that is on screen and the header stand,
 *  and how much of the line is seen. */
const whileLine = (app: App, what: "ask" | "answer") =>
  inChat<ReadonlyArray<{ y: number; bar: number; line: number }>>(
    app,
    `const read = all.findLast((e) => e.getBoundingClientRect().bottom < innerHeight - 160)
    const bar = main.querySelector("[data-topbar]")
    const lineNow = () => [...main.querySelectorAll("button")].find((e) => e.textContent.includes("Approval waiting"))
    const frames = []
    return new Promise((done) => {
      const end = performance.now() + 15000
      let still = 0
      const step = () => {
        const line = lineNow()
        const seen = line ? Number(getComputedStyle(line.parentElement).opacity) : 0
        frames.push({ y: read.getBoundingClientRect().y, bar: bar.getBoundingClientRect().y, line: seen })
        still = seen === ${what === "ask" ? 1 : 0} ? still + 1 : 0
        if (still > 30 || performance.now() > end) done(frames)
        else requestAnimationFrame(step)
      }
      window.${what}()
      ${what === "answer" ? "setTimeout(step, 0)" : "step()"}
    })`,
  )

test(
  "while a Bot writes a long answer, what stands already is left alone",
  async () => {
    const app = await open("/", 390, 844)
    await openChat(app, "Hussein Al-Hakim")
    const seen = await inChat<{ touched: number; kept: boolean; end: string }>(
      app,
      `const d = nawahFake
      const c = [...d.conversations.values()].find((x) => (d.messages.get(x.id) ?? []).some((m) => m.id === all.at(-1).dataset.messageId))
      const part = (i) => "## Part " + i + "\\n\\nSome **words** about it.\\n\\n- one\\n- two\\n\\n"
      const text = Array.from({ length: 30 }, (_, i) => part(i)).join("")
      const m = d.insertMessage({ conversationId: c.id, authorId: [...d.bots.keys()][0], body: text, kind: "bot-reply", botTurnId: "turn_long", streaming: true })
      d.publish(m)
      const wait = (ms) => new Promise((done) => setTimeout(done, ms))
      return (async () => {
        await wait(1500)
        const row = main.querySelector('[data-message-id="' + m.id + '"]')
        const first = row.querySelector("h2")
        // Its style set again would give every word in it its styles again.
        let touched = 0
        const watch = new MutationObserver((all) => (touched += all.length))
        for (const el of row.querySelectorAll(".talk-row")) watch.observe(el, { attributes: true, attributeFilter: ["style"] })
        for (let n = 1; n <= 10; n++) {
          d.replace({ ...m, body: text + "The end comes word by word ".repeat(n), streaming: true })
          await wait(60)
        }
        await wait(300)
        return { touched, kept: first.isConnected, end: row.textContent.slice(-60) }
      })()`,
    )
    expect(seen.end).toContain("word by word")
    expect(seen.touched).toBe(0)
    expect(seen.kept).toBe(true)
  },
  LONG,
)

test(
  "a Bot that asks for an OK moves neither its header nor what I read further up",
  async () => {
    const app = await asksElsewhere(390, 844)
    await app.view.cdp("Input.synthesizeScrollGesture", {
      ...{ x: 195, y: 400, yDistance: 900, speed: 4000, gestureSourceType: "mouse" },
    })
    await sleep(400)
    for (const what of ["ask", "answer"] as const) {
      const frames = await whileLine(app, what)
      expect(frames.at(-1)!.line).toBe(what === "ask" ? 1 : 0)
      expect([...new Set(frames.map((f) => `${Math.round(f.bar)} ${Math.round(f.y)}`))]).toHaveLength(1)
    }
  },
  LONG,
)

test(
  "at the end of a chat the messages rise with the line of an Approval, and sink with it, without a jump",
  async () => {
    const app = await asksElsewhere(390, 844)
    for (const what of ["ask", "answer"] as const) {
      const frames = await whileLine(app, what)
      expect(new Set(frames.map((f) => f.bar)).size).toBe(1)
      const way = frames.at(-1)!.y - frames[0]!.y
      expect(Math.round(way)).toBe(what === "ask" ? -50 : 50)
      // It is on its way for some frames, never further than its end by more than the spring's own swing, and so is the line.
      const [low, high] = [Math.min(...frames.map((f) => f.y)), Math.max(...frames.map((f) => f.y))]
      expect(high - low).toBeLessThan(60)
      expect(frames.filter((f) => f.y > low + 2 && f.y < high - 2).length).toBeGreaterThan(2)
      expect(frames.filter((f) => f.line > 0.02 && f.line < 0.98).length).toBeGreaterThan(2)
    }
  },
  LONG,
)

test(
  "a message I send comes out from under the message box, whole in every frame",
  async () => {
    const app = await open("/", 390, 844)
    await openChat(app, "Mama")
    await app.read('[...pane("main").querySelectorAll("[data-editor], .md-editor")].filter(seen).at(-1).focus()')
    await type(app, "Hello there")
    await sleep(400)
    const cut = app.view.evaluate(`(async () => {
      const main = document.querySelector("[data-pane=main]")
      const mine = () => [...main.querySelectorAll("[data-bubble]")].findLast((e) => e.innerText.startsWith("Hello there"))
      const cut = []
      for (let i = 0; i < 90; i++) {
        await new Promise((done) => requestAnimationFrame(() => {
          const after = new MessageChannel()
          after.port1.onmessage = done
          after.port2.postMessage(0)
        }))
        const e = mine()
        if (!e) continue
        const box = e.getBoundingClientRect()
        const over = main.querySelector("[data-composer]").getBoundingClientRect().top
        let end = Infinity
        for (let up = e.parentElement; up !== main; up = up.parentElement) {
          const style = getComputedStyle(up)
          const { bottom } = up.getBoundingClientRect()
          const by = /^inset\\((?:\\S+ \\S+ )?([\\d.]+)px/.exec(style.clipPath)
          if (by) end = Math.min(end, bottom - Number(by[1]))
          if (style.overflowY === "clip") end = Math.min(end, bottom + (parseFloat(style.overflowClipMargin) || 0))
        }
        // Behind the message box nobody sees where it ends.
        cut.push(Math.round(Math.min(box.bottom, over) - end))
      }
      return { frames: cut.length, most: Math.max(...cut) }
    })()`) as Promise<{ frames: number; most: number }>
    await sleep(100)
    await app.key("Enter")
    const { frames, most } = await cut
    expect(frames).toBeGreaterThan(40)
    expect(most).toBeLessThan(1)
  },
  LONG,
)

test(
  "a press reaches 44 of every name over a message, and the whole notice and more of a name in one",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await openChat(app, "general")
    const reach = (css: string) =>
      app.read<ReadonlyArray<number>>(
        `return [...pane("main").querySelectorAll(${JSON.stringify(css)})].map((e) => {
          e.scrollIntoView({ block: "center" })
          const r = e.getClientRects()[0], x = r.x + Math.min(r.width / 2, 20), y = r.y + r.height / 2
          const mine = (y) => e.contains(document.elementFromPoint(x, y))
          let up = 0, down = 0
          while (up < 60 && mine(y - up - 1)) up++
          while (down < 60 && mine(y + down + 1)) down++
          return up + down + 1
        })`,
      )
    const names = await reach("[data-sender] button")
    expect(names.length).toBeGreaterThan(4)
    expect(Math.min(...names)).toBeGreaterThanOrEqual(43)
    expect(Math.min(...(await reach("[data-notice]:not([data-notice=pinned]) button")))).toBeGreaterThanOrEqual(28)
    // In a sentence: its own line, and no press on the words around it.
    expect(Math.min(...(await reach(".mention")))).toBeGreaterThanOrEqual(18)
  },
  LONG,
)

test(
  "closing what the button beside a message opened leads back to that button, a right click's to the message",
  async () => {
    const app = await open("/g/g_team", 1440, 900)
    await app.tap("general")
    await sleep(SLIDE)
    const last = '[...pane("main").querySelectorAll("[data-message-id]")].at(-1)'
    const button = `${last}.querySelector("[data-beside] button:last-child")`
    const at = () =>
      app.read<string>(
        `const on = document.activeElement; return on === ${button} ? "button" : on.closest("[data-message-id]") === ${last} ? "message" : on.outerHTML.slice(0, 80)`,
      )
    const surfaces = () => app.read<number>('return document.querySelectorAll("[data-surface]").length')
    await until("the button", () => app.read<boolean>(`return ${button} !== null`))
    await app.read(`${button}.click()`)
    await until("the menu", async () => (await surfaces()) === 1)
    await app.key("Escape")
    await comes(surfaces, 0)
    await comes(at, "button")
    // A sheet that the menu opened.
    await app.read(`${button}.click()`)
    await app.pick("More")
    await app.pick("Forward")
    await until("the sheet", () => app.read<boolean>('return document.querySelector("[role=dialog]") !== null'))
    await sleep(500)
    await app.key("Escape")
    await comes(surfaces, 0)
    await comes(at, "button")
    // A right click has no button.
    await app.read(
      `${last}.querySelector("[data-bubble]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 700, clientY: 700 }))`,
    )
    await until("the menu", async () => (await surfaces()) === 1)
    await app.key("Escape")
    await comes(surfaces, 0)
    await comes(at, "message")
  },
  LONG,
)

test(
  "under a notice that wraps, at the start of a Room too, the first message stays where it is",
  async () => {
    for (const [w, h, w2, h2] of [
      [390, 844, 768, 1024],
      [768, 1024, 390, 844],
    ] as const) {
      const app = await open("/g/g_team", w, h)
      await app.tap("general")
      await sleep(SLIDE)
      // Back at its start: over the first message are the notices of the Group.
      await app.view.cdp("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: w - 150,
        y: 500,
        deltaX: 0,
        deltaY: -4000,
      })
      await sleep(900)
      const top = () =>
        app.read<{ at: number; notice: number }>(
          `const m = pane("main"), bar = m.querySelector("[data-topbar]").getBoundingClientRect().bottom
           return { at: m.querySelector("[data-stop]").getBoundingClientRect().top - bar, notice: Math.max(...[...m.querySelectorAll("[data-notice]")].map((e) => e.offsetHeight)) }`,
        )
      const was = await top()
      await app.resize(w2, h2)
      await sleep(1300)
      const now = await top()
      // Or this proves nothing.
      expect(now.notice).not.toBe(was.notice)
      expect(Math.abs(now.at - was.at)).toBeLessThanOrEqual(2)
      await app.resize(w, h)
      await sleep(1300)
      expect(Math.abs((await top()).at - was.at)).toBeLessThanOrEqual(2)
    }
  },
  LONG,
)

test("the button beside a wide message of mine has 44 to press, clear of the strip that takes a swipe back", async () => {
  for (const width of [390, 320]) {
    const app = await open("/", width, 844)
    await openChat(app, "Hussein Al-Hakim")
    await app.read('pane("main").querySelector("[contenteditable]").focus()')
    await type(app, "A message that is long enough to take all of the width there is for one, and then some more words")
    await app.key("Enter")
    await until("my message", () => inChat<boolean>(app, 'return msgWith("some more words") !== undefined'))
    const reach = () =>
      inChat<number>(
        app,
        `const row = msgWith("some more words"), b = [...row.parentElement.closest(".talk-row, [data-side]")?.querySelectorAll("button") ?? row.querySelectorAll("button")].find((e) => e.getAttribute("aria-label") === "React")
        if (!b) return 0
        const r = b.getBoundingClientRect(), y = r.y + r.height / 2; let n = 0
        for (let x = 0; x < innerWidth; x++) if (b.contains(document.elementFromPoint(x, y))) n++
        return n`,
      )
    await comes(async () => (await reach()) >= 44, true)
  }
}, 90_000)

test(
  "in a long Thread the first whole reply stays at another width, also right under one that the bar cuts",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await app.tap("general")
    await sleep(SLIDE)
    await app.read(
      '[...document.querySelectorAll("[data-replies]")].find((e) => e.textContent.includes("2 replies")).click()',
    )
    await sleep(SLIDE)
    const list = `const s = pane("side"), all = [...s.querySelectorAll("[data-message-id]")], bar = s.querySelector("[data-topbar]").getBoundingClientRect().bottom
      const at = (e) => (e.querySelector("[data-bubble]") ?? e).getBoundingClientRect().top - bar
      let rolls = all[0]; while (rolls && !/auto|scroll/.test(getComputedStyle(rolls).overflowY)) rolls = rolls.parentElement`
    // Each takes four lines on a phone and fewer beside a list.
    await app.read(`const d = nawahFake, r = [...d.rooms.values()].find((x) => x.name === "general"), root = new URLSearchParams(location.search).get("thread")
      for (let i = 0; i < 30; i++) d.emit({ _tag: "MessageUpserted", message: d.insertMessage({ conversationId: r.conversationId, threadRootId: root, authorId: i % 2 ? "p_hussein" : "p_omar", body: i + " the release notes need one more look before lunch and then we can ship it to everybody who asked for it" }) })
      return 1`)
    await sleep(1200)
    for (let i = 0; i < 6; i++) {
      await app.view.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 400, deltaX: 0, deltaY: -250 })
      await sleep(150)
    }
    await sleep(500)
    // The bar cuts this one by five.
    await app.read(`${list}; const e = all.filter((e) => at(e) >= 0)[0]; rolls.scrollTop += at(e) + 5; return 1`)
    await sleep(700)
    const was = await app.read<{ id: string; y: number; cut: number }>(
      `${list}; const e = all.filter((e) => at(e) >= -1)[0]; return { id: e.dataset.messageId, y: at(e), cut: Math.max(...all.map(at).filter((y) => y < -1)) }`,
    )
    expect(Math.abs(was.cut + 5)).toBeLessThan(1.5)
    const now = () => app.read<number>(`${list}; return at(all.find((e) => e.dataset.messageId === "${was.id}"))`)
    for (const [w, h] of [
      [768, 1024],
      [390, 844],
    ] as const) {
      await app.resize(w, h)
      await sleep(1300)
      expect(Math.abs((await now()) - was.y)).toBeLessThanOrEqual(2)
    }
  },
  LONG,
)
