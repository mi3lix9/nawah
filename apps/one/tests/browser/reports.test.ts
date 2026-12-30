// Reporting, answering reports, being suspended and being banned (specs/safety/REPORTS.md).
import { afterAll, expect } from "bun:test"
import { comes, open, SLIDE, sleep, stop, test, until } from "./app.ts"

afterAll(stop)
type App = Awaited<ReturnType<typeof open>>
const there = (app: App, selector: string) =>
  until(selector, () => app.read<boolean>(`return document.querySelector(${JSON.stringify(selector)}) !== null`))
const shows = (app: App, words: string) =>
  comes(() => app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`), true)
/** Types into this field, once it is there and has the focus. */
const write = async (app: App, field: string, text: string) => {
  await until(field, () =>
    app.read<boolean>(
      `const e = document.querySelector(${JSON.stringify(field)}); e?.focus(); return e !== null && document.activeElement === e`,
    ),
  )
  await app.type(text)
  await comes(() => app.read<string>(`return document.querySelector(${JSON.stringify(field)}).value`), text)
}
/** The newest message in this room by somebody `who` picks (a JS condition on `m`). */
const messageIn = (app: App, room: string, who: string) =>
  app.read<{ id: string; words: string }>(`
    const c = [...nawahFake.rooms.values()].find((r) => r.name === "${room}" && r.groupId === "g_team").conversationId
    const m = nawahFake.messages.get(c).filter((m) => m.threadRootId === null && m.deletedAt === null && ${who}).at(-1)
    return { id: m.id, words: m.body }`)
/** A right click on the words of a message. */
const menuOf = (app: App, words: string) =>
  until(words, () =>
    app.read<boolean>(`
      const e = [...document.querySelectorAll('[data-pane="main"] *')].filter((x) => seen(x) && x.textContent.includes(${JSON.stringify(words)})).at(-1)
      if (!e) return false
      e.scrollIntoView({ block: "center" })
      const r = e.getBoundingClientRect()
      e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.x + 5, clientY: r.y + 5 }))
      return true`),
  )

test("a message: exactly what is sent is shown, then it is gone and its answer comes to the Inbox", async () => {
  const app = await open("/g/g_team", 1100, 800)
  await app.tap("general")
  await sleep(SLIDE)
  const m = await messageIn(app, "general", 'm.kind === "text" && m.authorId === "p_hussein"')
  await menuOf(app, m.words.slice(0, 20))
  await app.pick("Report")
  await there(app, "[data-earlier]")
  expect(await app.read<number>('return document.querySelectorAll("[data-earlier] [data-reported]").length')).toBe(5)
  await app.tap("Send the 5 messages")
  await comes(() => app.read<boolean>('return document.querySelector("[data-earlier]") === null'), true)
  // Nothing goes without a reason.
  expect(await app.read<boolean>('return named("Send report").disabled')).toBe(true)
  await app.tap("Harassment")
  await app.tap("Send report")
  await there(app, "[data-report-sent]")
  expect(await app.has("Block")).toBe(true)
  await app.tap("Close")
  await comes(() => app.read<boolean>(`return pane("main").innerText.includes(${JSON.stringify(m.words)})`), false)
  await app.read(`
    const [id] = [...nawahFake.reports.cases].find(([, c]) => c.target.id === "${m.id}")
    nawahFake.reports.decide(id, { action: "dismiss", reason: "", days: null, deleteItem: false, madeUp: false })`)
  await comes(() => app.read<boolean>('return nawahFake.inbox.some((i) => i.notice === "report-dismissed")'), true)
}, 60_000)

test("somebody I blocked: their folded message can be opened and reported; so can a Bot's reply", async () => {
  const app = await open("/g/g_team?blocks", 1100, 800)
  await app.tap("general")
  await there(app, "[data-blocked]")
  await app.read('document.querySelector("[data-blocked]").click()')
  await sleep(300)
  const words = await app.read<string>(`
    const c = [...nawahFake.rooms.values()].find((r) => r.name === "general" && r.groupId === "g_team").conversationId
    return nawahFake.messages.get(c).find((m) => nawahFake.blocked.has(m.authorId) && pane("main").innerText.includes(m.body.slice(0, 15)))?.body ?? ""`)
  expect(words).not.toBe("")
  await menuOf(app, words.slice(0, 15))
  await app.pick("Report")
  await there(app, "[data-report=message]")

  const bot = await open("/g/g_team", 1100, 800)
  await bot.tap("general")
  await sleep(SLIDE)
  await bot.read(`
    const c = [...nawahFake.rooms.values()].find((r) => r.name === "general" && r.groupId === "g_team").conversationId
    const message = nawahFake.insertMessage({ conversationId: c, authorId: "b_reviewer", body: "A bad answer of a Bot", kind: "bot-reply", botTurnId: "turn_bad" })
    nawahFake.emit({ _tag: "MessageUpserted", message })`)
  await menuOf(bot, "A bad answer of a Bot")
  await bot.pick("Report")
  await there(bot, "[data-report=message]")
  await shows(bot, "What is sent")
}, 60_000)

test("a Story, from its own menu", async () => {
  const app = await open("/", 390, 844)
  await app.read(
    'nawahFake; [...document.querySelectorAll("button")].find((b) => seen(b) && b.textContent.includes("Zahraa"))?.click()',
  )
  await app.tap("Story menu")
  await app.pick("Report")
  await there(app, "[data-report=story]")
  await app.tap("Sexual content")
  await app.tap("Send report")
  await there(app, "[data-report-sent]")
}, 45_000)

test("the owner's list: a child first, its picture covered until opened, and suspending asks for a reason", async () => {
  const app = await open("/settings/server", 390, 844)
  await app.tap("Reports")
  await there(app, "[data-reports=open] a")
  expect(await app.read<string>('return document.querySelector("[data-reports] a").innerText')).toContain(
    "Child in danger",
  )
  await app.read('document.querySelector("[data-reports] a").click()')
  await there(app, "[data-guide]")
  expect(await app.read<number>('return document.querySelectorAll("[data-reported] img").length')).toBe(0)
  await app.tap("Show the pictures")
  await comes(() => app.read<number>('return document.querySelectorAll("[data-reported] img").length'), 1)
  await app.tap("Suspend the person")
  await there(app, "[data-decide=suspend]")
  await sleep(SLIDE)
  await write(app, "[data-decide] textarea", "Abuse")
  await app.read(
    '[...document.querySelectorAll("button")].filter((b) => seen(b) && b.textContent === "Suspend the person").at(-1).click()',
  )
  await shows(app, "Suspended until")
}, 60_000)

test("an appeal from both sides", async () => {
  const app = await open("/settings/reports", 1100, 800)
  await there(app, "[data-reports=open] a")
  await app.read(
    '[...document.querySelectorAll("[data-reports] a")].find((a) => a.innerText.includes("Appeal")).click()',
  )
  await there(app, "[data-appeal] textarea")
  await write(app, "[data-appeal] textarea", "You are right")
  await app.tap("Accept and undo")
  await shows(app, "Undone")

  const mine = await open("/settings/decisions?reports=suspended", 390, 844)
  await mine.tap("Appeal")
  await write(mine, "[data-my-decision] textarea", "I am sorry")
  await mine.tap("Send appeal")
  await shows(mine, "You appealed.")
  expect(await mine.has("Appeal")).toBe(false)
}, 60_000)

test("suspended: no message box; banned: signing in says why and takes one appeal", async () => {
  const app = await open("/?reports=suspended", 390, 844)
  await app.tap("Hussein Al-Hakim, ")
  await shows(app, "Your account is suspended")
  expect(await app.read<boolean>('return pane("main").querySelector("[data-composer]") === null')).toBe(true)

  const out = await open("/?signedout", 390, 844)
  await out.tap("Get started")
  await write(out, "[name=email]", "banned@nawah.dev")
  await write(out, "[name=password]", "a good password")
  await out.key("Enter")
  await there(out, "[data-my-decision=ban]")
  await out.tap("Appeal")
  await write(out, "[data-my-decision] textarea", "It wasn't me")
  await out.tap("Send appeal")
  await shows(out, "You appealed.")
}, 60_000)

test("a Group's settings show its reports without who sent them; nobody answers: no Report anywhere", async () => {
  const app = await open("/g/g_team/settings/reports", 1100, 800)
  await there(app, "[data-group-report]")
  expect(await app.read<string>('return pane("main").innerText')).not.toContain("Third time today")
  await app.tap("Delete it")
  await there(app, "[data-decide=delete]")

  const none = await open("/contacts/p_hussein?reports=none", 1100, 800)
  await none.tap("Block").catch(() => {})
  expect(await none.has("Report")).toBe(false)
}, 60_000)
