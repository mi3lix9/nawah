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
    const was = (await top())!
    for (const [w, h] of [
      [1024, 768],
      [390, 844],
    ] as const) {
      await app.resize(w, h)
      await sleep(SLIDE)
      const now = await top(was.id)
      expect(now).not.toBeNull()
      // The browser rounds a scroll to a pixel, there and back.
      expect(Math.abs(now!.y - was.y)).toBeLessThanOrEqual(1.5)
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
  "a Bot that asks for an OK moves neither its header nor what I read",
  async () => {
    const app = await open("/", 390, 844)
    await openChat(app, "Atlas, Bot")
    // Long enough to read further up.
    await app.read(`
      const root = document.querySelector("[data-thread=full] [data-message-id]").dataset.messageId
      const d = nawahFake
      for (const list of d.messages.values()) {
        const m = list.find((x) => x.id === root)
        if (m) for (let i = 0; i < 40; i++) d.emit({ _tag: "MessageUpserted", message: d.insertMessage({ conversationId: m.conversationId, threadRootId: root, authorId: d.meId, body: "Note number " + i }) })
      }`)
    await until("the notes", () => inChat<boolean>(app, 'return msgWith("Note number 39") !== undefined'))
    await sleep(600)
    await app.read('[...pane("main").querySelectorAll("[data-editor]")].filter(seen).at(-1).focus()')
    await type(app, "Please run the tests")
    await sleep(300)
    await app.read('named("Send").click()')
    await sleep(300)
    await app.view.cdp("Input.synthesizeScrollGesture", {
      x: 195,
      y: 400,
      yDistance: 900,
      speed: 4000,
      gestureSourceType: "mouse",
    })
    const places = await inChat<Array<string>>(
      app,
      `const read = all.find((e) => e.getBoundingClientRect().y > 250)
      const bar = main.querySelector("[data-topbar]")
      const places = new Set()
      return new Promise((done) => {
        const end = performance.now() + 20000
        const step = () => {
          places.add(Math.round(bar.getBoundingClientRect().y) + " " + Math.round(read.getBoundingClientRect().y))
          const strip = main.querySelector("[role=region]")
          const there = strip && getComputedStyle(strip.parentElement).opacity === "1"
          if (there || performance.now() > end) done(there ? [...places] : ["no strip"])
          else requestAnimationFrame(step)
        }
        step()
      })`,
    )
    expect(places).toHaveLength(1)
    expect(places[0]).not.toBe("no strip")
  },
  LONG,
)
