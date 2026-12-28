// What a conversation does at its edges: what counts as read, what goes away while it is open, and what waits for Undo.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, SLIDE, stop, test, until } from "./app.ts"
import { type App, focus, inChat, LONG, onServer, openChat } from "./talk.ts"

afterAll(stop)

/** How many messages after the one I read last, as the server has it. */
const left = (app: App, who = "p_zahraa") =>
  onServer<number>(
    app,
    `const c = chat("${who}"); const at = d.participants.get(c.id).get("p_ali"); return list(c).filter((m) => m.seq > at).length`,
  )
const wheel = (app: App, y: number, pane = "main") =>
  app
    .box(pane)
    .then((b) =>
      app.view.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: b.x + b.w / 2, y: 400, deltaX: 0, deltaY: y }),
    )
/** Whether the list shows this chat as unread. */
const badge = (app: App, name: string) =>
  app.read<boolean>(
    `return [...pane("list").querySelectorAll("[data-unread]")].some((e) => e.textContent.includes(${JSON.stringify(name)}))`,
  )
/** Opens the menu of the message with these words and picks `items` in it. */
const pick = async (app: App, pane: string, words: string, ...items: ReadonlyArray<string>) => {
  await app.read(
    `const e = [...pane("${pane}").querySelectorAll("[data-message-id]")].find((x) => x.textContent.includes(${JSON.stringify(words)})); (e.querySelector("[data-stop]") ?? e).focus()`,
  )
  await app.key("Enter")
  for (const item of items) await app.pick(item)
}
const openThread = async (app: App, rootId: string) => {
  await app.read(
    `history.pushState({}, "", location.pathname + "?thread=${rootId}&fake=1"); dispatchEvent(new PopStateEvent("popstate"))`,
  )
  await sleep(SLIDE)
}

test(
  "a long chat is read as it scrolls into view, not when it is opened",
  async () => {
    const app = await open("/?long=600", 390, 844)
    expect(await left(app)).toBe(40)
    await openChat(app, "Zahraa Ali")
    await sleep(1000)
    const first = await left(app)
    expect(first).toBeGreaterThan(20)
    expect(first).toBeLessThan(40)
    await wheel(app, 700)
    await comes(async () => (await left(app)) < first, true)
    expect(await left(app)).toBeGreaterThan(0)
    // The line stays over the same message.
    expect(await inChat<number>(app, 'return main.querySelectorAll("[data-unread]").length')).toBeLessThanOrEqual(1)
    await app.read('document.querySelector("[data-jump]").click()')
    await comes(() => left(app), 0)
  },
  LONG,
)

test(
  "what arrives while I read further up stays unread, in the list too, until I go down",
  async () => {
    const app = await open("/?long=600", 1440, 900)
    await openChat(app, "Zahraa Ali")
    await app.read('document.querySelector("[data-jump]").click()')
    await comes(() => left(app), 0)
    await sleep(800)
    await wheel(app, -2500)
    await sleep(600)
    await onServer(app, 'say(chat("p_zahraa"), "p_zahraa", "Are you there?")')
    await sleep(900)
    expect(await left(app)).toBe(1)
    expect(await badge(app, "Zahraa Ali")).toBe(true)
    await app.read('document.querySelector("[data-jump]").click()')
    await comes(() => left(app), 0)
    await comes(() => badge(app, "Zahraa Ali"), false)
  },
  LONG,
)

test(
  "a chat that fits on the screen is read when it is shown",
  async () => {
    const app = await open("/", 390, 844)
    await onServer(app, 'd.receiveRequest("p_mahdi", "Hello Ali"); d.accepted(chat("p_mahdi").id)')
    expect(await left(app, "p_mahdi")).toBe(1)
    await openChat(app, "Mahdi")
    await comes(() => left(app, "p_mahdi"), 0)
  },
  LONG,
)

const longThread = (app: App, replies: number) =>
  onServer<string>(
    app,
    `const c = chat("p_zahraa"); const root = list(c).at(-3); for (let i = 1; i <= ${replies}; i++) say(c, i % 3 ? "p_zahraa" : "p_ali", "Reply number " + i + ".", { threadRootId: root.id }); return root.id`,
  )
const threadLeft = (app: App, root: string) =>
  onServer<boolean>(app, `return (d.lastReplySeq.get("${root}") ?? 0) > (d.threadReads.get("${root}") ?? 0)`)

test(
  "a Thread with more than 100 replies says how many, loads the older ones, and is read at its end",
  async () => {
    const app = await open("/?long=300", 1440, 900)
    await openChat(app, "Zahraa Ali")
    const root = await longThread(app, 230)
    await openThread(app, root)
    const side = (words: string) =>
      app.read<boolean>(
        `return [...pane("side").querySelectorAll("[data-message-id]")].some((e) => e.textContent.includes("${words}"))`,
      )
    await comes(() => side("Reply number 230."), true)
    await comes(() => threadLeft(app, root), false)
    // Slow enough to be at the very top before the next page is there.
    await app.view.cdp("Emulation.setCPUThrottlingRate", { rate: 4 })
    await until("the first reply", async () => {
      await wheel(app, -3000, "side")
      await sleep(120)
      return side("Reply number 1.")
    })
    await app.view.cdp("Emulation.setCPUThrottlingRate", { rate: 1 })
    expect(await app.read<string>('return pane("side").textContent')).toContain("230 replies")
    await onServer(app, `say(chat("p_zahraa"), "p_zahraa", "One below", { threadRootId: "${root}" })`)
    await sleep(900)
    expect(await threadLeft(app, root)).toBe(true)
  },
  LONG,
)

test(
  "the count over a Thread is all its replies, also before the older ones are here",
  async () => {
    const app = await open("/?long=300", 1440, 900)
    await openChat(app, "Zahraa Ali")
    const root = await onServer<string>(
      app,
      'const c = chat("p_zahraa"); const root = list(c).at(-3); for (let i = 1; i <= 230; i++) d.insertMessage({ conversationId: c.id, authorId: "p_ali", body: "ok", threadRootId: root.id }); d.emit({ _tag: "MessageUpserted", message: d.find(root.id) }); return root.id',
    )
    // One line each: the head is near enough to be drawn only after some scrolling.
    await openThread(app, root)
    await sleep(400)
    await until("the count", async () => {
      await wheel(app, -4000, "side")
      await sleep(150)
      return app.read<boolean>('return /230 replies/.test(pane("side").textContent)')
    })
  },
  LONG,
)

test(
  "my one message of a waiting request can be taken back, not hidden",
  async () => {
    const app = await open("/", 390, 844)
    // Everybody in the demo shares a Group with me, so the server is told that this one doesn't.
    await onServer(
      app,
      'const c = { ...d.openChat("p_mahdi"), request: { from: "p_ali", to: "p_mahdi" } }; d.conversations.set(c.id, c); d.requestSent.add(c.id); say(c, "p_ali", "Hi stranger"); d.emitHomeFor(c.id)',
    )
    await openChat(app, "Mahdi")
    await until("the wait", () => app.has("Take back my message"))
    await pick(app, "main", "Hi stranger", "Delete")
    await until("the question", () => app.has("Delete for everyone"))
    expect(await app.has("Delete only for me")).toBe(false)
  },
  LONG,
)

test(
  "a request that goes away while it is open says so, and leads back",
  async () => {
    const app = await open("/", 390, 844)
    await onServer(app, 'd.receiveRequest("p_mahdi", "Can I ask?")')
    await app.tap("1 person wants to chat")
    await openChat(app, "Mahdi")
    // Turned down on another device.
    await onServer(app, 'd.deleteRequest(chat("p_mahdi").id)')
    await until("what happened", () => app.read<boolean>('return /isn.t here any more/.test(pane("main").textContent)'))
    await app.tap("Back to chats")
    await comes(() => app.read<string>("return location.pathname"), "/")
  },
  LONG,
)

test(
  "a Group I am removed from says so, and leads back",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Nawah Team")
    await onServer(app, 'd.leave([...d.groups.values()].find((g) => g.name === "Nawah Team").id)')
    await until("what happened", () =>
      app.read<boolean>("return /no longer in|not in .* any more/i.test(document.body.textContent)"),
    )
    await comes(
      () => app.read<boolean>('return document.querySelector("[data-pane=main] [role=status]") === null'),
      true,
    )
  },
  LONG,
)

test(
  "a Room I can no longer see says so, and leads on",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Nawah Team")
    await until("the Room's address", async () => (await app.path()).includes("/r/"))
    await onServer(
      app,
      'const g = [...d.groups.values()].find((x) => x.name === "Nawah Team"); const id = location.pathname.split("/").at(-1); const room = d.rooms.get(id); d.participants.get(room.conversationId).delete("p_ali"); d.emit({ _tag: "HomeRowRemoved", conversationId: room.conversationId, groupId: null })',
    )
    await until("what happened", () =>
      app.read<boolean>('return /can.t open this Room/.test(pane("main").textContent)'),
    )
  },
  LONG,
)

test(
  "a Thread's first message leaves it with its delete, and comes back with Undo",
  async () => {
    const app = await open("/?long=300", 1440, 900)
    await openChat(app, "Zahraa Ali")
    const root = await onServer<string>(
      app,
      'const c = chat("p_zahraa"); const m = say(c, "p_ali", "The first words"); say(c, "p_zahraa", "An answer", { threadRootId: m.id }); return m.id',
    )
    await openThread(app, root)
    const there = () => app.read<boolean>('return pane("side").textContent.includes("The first words")')
    await comes(there, true)
    await pick(app, "side", "The first words", "Delete")
    await app.tap("Delete for everyone")
    await comes(there, false)
    expect(await app.read<boolean>('return pane("side").textContent.includes("An answer")')).toBe(true)
    await app.tap("Undo")
    await comes(there, true)
  },
  LONG,
)

test(
  "Up passes over a message whose delete still waits for Undo",
  async () => {
    const app = await open("/", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    await onServer(app, 'const c = chat("p_hussein"); say(c, "p_ali", "Stays here"); say(c, "p_ali", "Goes away")')
    await until("my message", () => inChat<boolean>(app, 'return msgWith("Goes away") !== undefined'))
    await pick(app, "main", "Goes away", "Delete")
    await app.tap("Delete for everyone")
    await comes(() => inChat<boolean>(app, 'return msgWith("Goes away") === undefined'), true)
    await app.read('pane("main").querySelector("[contenteditable]").focus()')
    await app.key("ArrowUp")
    await comes(() => focus(app), "composer:Stays here")
  },
  LONG,
)

test(
  "a slow forward leaves alone what I opened since, and doesn't change the page",
  async () => {
    const app = await open("/?long=50", 1440, 900)
    await openChat(app, "Hussein Al-Hakim")
    const path = await app.path()
    await onServer(app, 'd.trouble.slow.set("messages.forward", 2000)')
    await pick(app, "main", "Wadi Hanifa", "More", "Forward")
    await until("Zahraa", () =>
      app.read<boolean>(
        'const e = [...document.querySelectorAll("[role=checkbox]")].find((x) => x.textContent.includes("Zahraa Ali")); e?.click(); return e !== undefined',
      ),
    )
    await app.tap("Forward to Zahraa")
    await sleep(100)
    await app.key("Escape")
    await sleep(500)
    await pick(app, "main", "Wadi Hanifa", "Delete")
    await until("the question", () => app.has("Delete only for me"))
    await until("the forward", () =>
      onServer<boolean>(app, 'return list(chat("p_zahraa")).some((m) => m.body.startsWith("Wadi Hanifa"))'),
    )
    await sleep(600)
    expect(await app.has("Delete only for me")).toBe(true)
    expect(await app.path()).toBe(path)
  },
  LONG,
)

test(
  "with every loaded message deleted for me, the older ones come",
  async () => {
    const app = await open("/?long=400", 390, 844)
    await openChat(app, "Zahraa Ali")
    const none = () => app.read<boolean>('return /No messages yet/.test(pane("main").textContent)')
    // The older ones can't be loaded just then.
    await onServer(
      app,
      'd.trouble.fail.add("messages.list"); const c = chat("p_zahraa"); d.hide(list(c).slice(-200).map((m) => m.id))',
    )
    await until("the reason", () => app.has("Try again"))
    expect(await none()).toBe(false)
    await onServer(app, 'd.trouble.fail.delete("messages.list")')
    await app.tap("Try again")
    await until("older messages", () => inChat<boolean>(app, "return all.length > 5"))
    expect(await none()).toBe(false)
  },
  LONG,
)

test(
  "a jump that can't get there says so",
  async () => {
    const app = await open("/?long=600", 1440, 900)
    await onServer(app, 'const c = chat("p_zahraa"); d.pin(list(c)[3].id, true, true, false)')
    await app.read(
      'window.lost = []; addEventListener("unhandledrejection", (e) => window.lost.push(String(e.reason)))',
    )
    await openChat(app, "Zahraa Ali")
    await until("the pin", () =>
      app.read<boolean>('return pane("main").querySelector("[data-pin-line] button") !== null'),
    )
    await onServer(app, "d.trouble.setOnline(false)")
    await sleep(300)
    await app.read('pane("main").querySelector("[data-pin-line] button").click()')
    await until("why not", () =>
      app.read<boolean>(
        'return document.body.textContent.includes("Couldn\u2019t get to that message") || document.body.textContent.includes("Couldn\u0027t get to that message")',
      ),
    )
    // Back online it goes there.
    await onServer(app, "d.trouble.setOnline(true)")
    await sleep(300)
    await app.read('pane("main").querySelector("[data-pin-line] button").click()')
    await until("the pinned message", () => inChat<boolean>(app, 'return msgWith("(4)") !== undefined'))
    expect(await app.read<number>("return window.lost.length")).toBe(0)
  },
  LONG,
)

test(
  "a notice stands clear of what is in the composer's place",
  async () => {
    const app = await open("/", 390, 844)
    await openChat(app, "Hussein Al-Hakim")
    await app.tap("More about this chat")
    await app.pick("Block")
    await until("the question", () =>
      app.read<boolean>(
        'const b = [...document.querySelectorAll("[role*=dialog] button")].find((x) => x.textContent === "Block" && !x.closest("[role=menu], [role^=menuitem]")); b?.click(); return b !== undefined',
      ),
    )
    const space = () =>
      app.read<number>(
        'return pane("main").querySelector("[data-gate]").getBoundingClientRect().top - document.querySelector("[data-notice]").getBoundingClientRect().bottom',
      )
    await until("the notice", async () => (await space()) !== null)
    await sleep(500)
    expect(await space()).toBeGreaterThanOrEqual(0)
  },
  LONG,
)

test(
  "photos and a poll stay inside their bubble, in a narrow window and in a Thread's pane",
  async () => {
    for (const [w, h] of [
      [700, 900],
      [844, 390],
      [1440, 900],
    ] as const) {
      const app = await open("/g/g_team", w, h)
      const root = await onServer<string>(
        app,
        `const pic = (name) => d.addMedia({ name, kind: "image", width: 1200, height: 900 }, "image/svg+xml", 0, "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="#3b82f6"/></svg>'))
        const c = { id: [...d.rooms.values()].find((r) => r.name === "general" && r.groupId === "g_team").conversationId }
        const root = list(c).find((m) => m.body.startsWith("Plan for this week")).id
        const poll = { question: "Where to on Friday?", options: [{ id: "a", text: "The sea" }, { id: "b", text: "The desert" }], multiple: false, anonymous: false, quiz: false }
        for (const threadRootId of [null, root]) for (const who of ["p_hussein", d.meId]) {
          say(c, who, "Photos", { threadRootId, content: { _tag: "media", items: [pic("a.jpg"), pic("b.jpg"), pic("c.jpg")] } })
          say(c, who, "", { threadRootId, content: { _tag: "poll", poll, tallies: [], mine: [], voters: 0, closed: false } })
        }
        return root`,
      )
      const past = () =>
        app.read<string>(`
          const wide = [...document.querySelectorAll(".talk-bubble")].filter((b) => {
            const r = b.getBoundingClientRect()
            return [...b.querySelectorAll("*")].some((e) => { const q = e.getBoundingClientRect(); return !e.closest("pre") && q.width > 0 && (q.right > r.right + 0.5 || q.left < r.left - 0.5) })
          })
          return wide.map((b) => b.innerText.slice(0, 20)).join()`)
      await openChat(app, "general")
      expect(await inChat<number>(app, 'return main.querySelectorAll("[data-album]").length')).toBeGreaterThan(0)
      expect(await past()).toBe("")
      await app.read(
        `history.pushState(null, "", location.pathname + "?thread=${root}"); dispatchEvent(new PopStateEvent("popstate"))`,
      )
      await until("the Thread's photos", () =>
        app.read<boolean>('return pane("side")?.querySelector("[data-album]") !== null'),
      )
      await sleep(SLIDE)
      expect(await past()).toBe("")
    }
  },
  LONG,
)

test(
  "a full stop stays with the #tag or @name before it at every width, and a long tag still breaks",
  async () => {
    const app = await open("/", 844, 390)
    await openChat(app, "Hussein Al-Hakim")
    await onServer(
      app,
      `const c = chat("p_hussein"); say(c, "p_hussein", "New rule: no spoilers past chapter 5 in #books. Thanks"); say(c, "p_hussein", "It is all in #" + "long".repeat(12) + ".")`,
    )
    await until("the tags", () => inChat<boolean>(app, 'return main.querySelectorAll(".hashtag").length >= 2'))
    const [alone, past] = await inChat<[number, number]>(
      app,
      `const [short, long] = [...main.querySelectorAll(".hashtag")].slice(-2)
      const stop = document.createRange()
      stop.setStart(short.nextSibling, 0)
      stop.setEnd(short.nextSibling, 1)
      let alone = 0, past = 0
      for (let w = 100; w < 400; w++) {
        for (const e of [short, long]) e.closest("p").style.width = w + "px"
        if (stop.getBoundingClientRect().top > short.getBoundingClientRect().bottom - 6) alone++
        if (long.getBoundingClientRect().right > long.closest("p").getBoundingClientRect().right + 1) past++
      }
      return [alone, past]`,
    )
    expect(alone).toBe(0)
    expect(past).toBe(0)
  },
  LONG,
)

test(
  "on an Arabic page a cut English text has room for its …, and stands where it would without",
  async () => {
    const app = await open("/", 390, 844, undefined, { "nawah.locale": "ar" })
    await openChat(app, "Hussein Al-Hakim")
    const [room, moved] = await app.read<[number, number]>(`
      const holder = document.createElement("div")
      holder.style.width = "200px"
      const words = "Release checklist: tag, changelog, then deploy the server before the app"
      holder.innerHTML = '<span dir="auto" class="line-clamp-2">' + words + '</span><span dir="auto" class="block">' + words + "</span>"
      document.body.append(holder)
      const right = (e) => { const r = document.createRange(); r.selectNodeContents(e); return Math.max(...[...r.getClientRects()].map((x) => x.right)) }
      const [cut, whole] = holder.children
      const s = getComputedStyle(cut)
      return [parseFloat(s.paddingRight) / parseFloat(s.fontSize), Math.abs(right(cut) - right(whole))]`)
    expect(room).toBeGreaterThanOrEqual(1)
    expect(moved).toBeLessThanOrEqual(1)
  },
  LONG,
)

test(
  "a cut text keeps the dots under its Arabic letters, and takes no more room for them",
  async () => {
    const app = await open("/", 390, 844, undefined, { "nawah.locale": "ar" })
    await openChat(app, "Hussein Al-Hakim")
    const [dots, moved] = await app.read<[number, number]>(`
      const holder = document.createElement("div")
      holder.style.width = "300px"
      const words = "لا شيء علي"
      holder.innerHTML = ["truncate", "line-clamp-2"].map((c) => '<div class="flex flex-col"><span dir="auto" class="' + c + ' text-sub leading-snug">' + words + "</span></div>").join("") + '<div class="flex flex-col"><span dir="auto" class="text-sub leading-snug">' + words + "</span></div>"
      document.body.append(holder)
      const [one, two, whole] = [...holder.children]
      const pen = document.createElement("canvas").getContext("2d")
      const short = (row) => {
        const e = row.firstChild, s = getComputedStyle(e)
        pen.font = s.font
        const m = pen.measureText(words)
        const base = (parseFloat(s.lineHeight) - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent
        return base + m.actualBoundingBoxDescent - e.getBoundingClientRect().height
      }
      const tall = (row) => row.getBoundingClientRect().height
      return [Math.max(short(one), short(two)), Math.max(Math.abs(tall(one) - tall(whole)), Math.abs(tall(two) - tall(whole)))]`)
    // How much of them is cut: less than a pixel.
    expect(dots).toBeLessThan(1)
    expect(moved).toBeLessThan(0.5)
  },
  LONG,
)

test(
  "Select keeps the message I chose in sight, with the focus on it",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await app.tap("general")
    await sleep(SLIDE)
    await until("the messages", () =>
      inChat<boolean>(app, 'return all.length > 0 && getComputedStyle(log).opacity !== "0"'),
    )
    await pick(app, "main", "before lunch", "More", "Select")
    await comes(
      () =>
        app.read<boolean>(
          'const e = document.activeElement; return e.matches("[role=checkbox][aria-checked=true]") && e.textContent.includes("before lunch") && e.getBoundingClientRect().bottom < innerHeight',
        ),
      true,
    )
  },
  LONG,
)

test(
  "what a chat shares stands inside its pane in a low window, and a file's name isn't broken inside a word",
  async () => {
    const app = await open("/contacts/p_hussein?shared=12", 844, 390)
    await app.tap("Photos, files")
    await sleep(SLIDE)
    for (const [tab, rows] of [
      ["Voice", "[role=group][aria-label^=Voice]"],
      ["Files", "[data-shared] > div > div"],
    ] as const) {
      await app.tap(tab)
      await comes(
        () =>
          app.read<boolean>(
            `const area = document.querySelector("[data-shared-media]").getBoundingClientRect(); const all = [...document.querySelectorAll("[data-shared-media] ${rows}")]; return all.length > 0 && all.every((e) => { const r = e.getBoundingClientRect(); return r.right <= area.right - 10 && r.left >= area.left + 10 })`,
          ),
        true,
      )
    }
  },
  LONG,
)

test(
  "in a low window the emoji for a Story keep the bar with their kinds in sight",
  async () => {
    const app = await open("/", 844, 390)
    await app.tap("3 people with stories")
    await app.tap("More reactions")
    const flags =
      '[...document.querySelectorAll("[data-surface] button")].find((b) => b.getAttribute("aria-label") === "Flags")'
    await until("the kinds", () => app.read<boolean>(`return ${flags} !== undefined`))
    // The panel is drawn in parts: once it stands.
    await sleep(SLIDE)
    const under = await app.read<number>(
      `const b = ${flags}; return b.getBoundingClientRect().bottom - b.closest("[data-surface]").getBoundingClientRect().bottom`,
    )
    expect(under).toBeLessThanOrEqual(0)
  },
  LONG,
)
