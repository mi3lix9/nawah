// Settings that are changed again while the change before is still on its way, or that change on another device meanwhile.
import { afterAll, expect, test } from "bun:test"
import { comes, open, sleep, stop, until } from "./app.ts"

afterAll(stop)
const LONG = 40_000
type App = Awaited<ReturnType<typeof open>>

const isOn = (app: App, name: string) =>
  app.read<string>(`return named(${JSON.stringify(name)})?.getAttribute("aria-checked") ?? "none"`)
const says = (app: App, words: string) =>
  app.read<boolean>(`return document.body.innerText.includes(${JSON.stringify(words)})`)
/** Presses all of these before any answer comes. */
const quickly = (app: App, ...names: ReadonlyArray<string>) =>
  app.read(
    `(async () => { for (const n of ${JSON.stringify(names)}) { named(n).click(); await new Promise((r) => setTimeout(r, 60)) } })(); return true`,
  )
/** Types over what a field has, as one change. */
const type = (app: App, label: string, text: string) =>
  app.read(`const e = [...document.querySelectorAll("[data-pane=main] input, [data-surface] input")].find((e) => (e.getAttribute("aria-label") ?? e.labels?.[0]?.textContent ?? "").startsWith(${JSON.stringify(label)}))
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, ${JSON.stringify(text)}); e.dispatchEvent(new Event("input", { bubbles: true })); return true`)
const slow = (app: App, tag: string, ms: number) => app.read(`nawahFake.trouble.slow.set("${tag}", ${ms}); return true`)
const failing = (app: App, tag: string, on: boolean) =>
  app.read(`nawahFake.trouble.fail.${on ? "add" : "delete"}("${tag}"); return true`)
const server = <A>(app: App, js: string) => app.read<A>(`return ${js}`)

const RULE = (id: string, text: string, dnd = false) =>
  `{ id: "${id}", name: "${text}", emoji: "⭐", enabled: true, when: { _tag: "schedule", days: [1], start: "09:00", end: "10:00" }, only: null, set: { emoji: "⭐", text: "${text}", dnd: ${dnd}, away: false }, maxMinutes: null }`
/** A set with two rules, on its page. */
const inSet = async (path = "") => {
  const app = await open("/settings/status-rules", 390, 844)
  await until("the app", () => app.read<boolean>("return globalThis.nawahFake !== undefined"))
  await app.read(
    `nawahFake.statusRules.saveGroup(null, { name: "Work", emoji: "💼", presetId: null, enabled: true, rules: [${RULE("sr_a", "Lunch")}, ${RULE("sr_b", "Focus")}] }); return true`,
  )
  await app.tap("💼Work")
  await until("its page", () => says(app, "In this set"))
  if (path) await app.tap(path)
  return app
}
const G = "nawahFake.statusRules.groups[0]"

test(
  "two choices that both fail: what the server has is on again",
  async () => {
    const app = await open("/settings/privacy-photo", 390, 844)
    await until("the choices", () => says(app, "No one"))
    await slow(app, "privacy.set", 400)
    await failing(app, "privacy.set", true)
    await quickly(app, "My contacts", "No one")
    await sleep(1500)
    expect(await isOn(app, "Everyone")).toBe("true")
  },
  LONG,
)

test(
  "a failed switch leaves the other one, saved meanwhile, alone",
  async () => {
    const app = await open("/settings/notifications", 390, 844)
    await until("the switches", () => says(app, "Hide names"))
    await slow(app, "push.setSettings", 700)
    await failing(app, "push.setSettings", true)
    await quickly(app, "Hide names")
    await failing(app, "push.setSettings", false)
    await slow(app, "push.setSettings", 0)
    await quickly(app, "NotificationsOn")
    await sleep(1300)
    expect(await server<boolean>(app, "nawahFake.push.settings.enabled")).toBe(false)
    expect(await isOn(app, "Notifications")).toBe("false")
  },
  LONG,
)

test(
  "an old failure offers nothing once something newer was chosen",
  async () => {
    const app = await open("/settings/privacy-photo", 390, 844)
    await until("the choices", () => says(app, "No one"))
    await slow(app, "privacy.set", 500)
    await failing(app, "privacy.set", true)
    await quickly(app, "No one")
    await failing(app, "privacy.set", false)
    await quickly(app, "My contacts")
    await sleep(1500)
    expect(await says(app, "Try again")).toBe(false)
    expect(await isOn(app, "My contacts")).toBe("true")
    expect(await server<string>(app, "nawahFake.myPrivacy.photo.base")).toBe("contacts")
  },
  LONG,
)

test(
  "two quick changes in a rule set are both kept",
  async () => {
    const app = await inSet()
    await slow(app, "statusRules.saveGroup", 400)
    await app.read(
      'for (const s of document.querySelectorAll("[data-pane=main] [role=switch]")) s.click(); return true',
    )
    await sleep(1500)
    expect(await server<string>(app, `${G}.rules.map((r) => r.enabled).join()`)).toBe("false,false")
  },
  LONG,
)

test(
  "a name changed back while the first save runs is the old one again",
  async () => {
    const app = await open("/settings/profile", 390, 844)
    await until("the name", () => says(app, "Handle"))
    const name = await server<string>(app, "nawahFake.people.get(nawahFake.meId).displayName")
    await slow(app, "me.update", 1500)
    await type(app, "Name", "Somebody")
    await sleep(1100)
    await type(app, "Name", name)
    await sleep(3800)
    expect(await server<string>(app, "nawahFake.people.get(nawahFake.meId).displayName")).toBe(name)
  },
  LONG,
)

test(
  "a rule set's name changed back while the first save runs is the old one again",
  async () => {
    const app = await inSet()
    await slow(app, "statusRules.saveGroup", 1500)
    await type(app, "Name", "Other")
    await sleep(1100)
    await type(app, "Name", "Work")
    await sleep(3800)
    expect(await server<string>(app, `${G}.name`)).toBe("Work")
  },
  LONG,
)

test(
  "a rule that didn't save says so, and goes back",
  async () => {
    const app = await inSet("⭐Lunch")
    await until("the rule", () => says(app, "Show me as Away"))
    await failing(app, "statusRules.saveGroup", true)
    await app.tap("Do not disturb")
    await until("Try again", () => says(app, "Try again"))
    expect(await isOn(app, "Do not disturb")).toBe("false")
    await failing(app, "statusRules.saveGroup", false)
    await app.tap("Try again")
    await comes(() => server<boolean>(app, `${G}.rules[0].set.dnd`), true)
    await comes(() => isOn(app, "Do not disturb"), "true")
  },
  LONG,
)

test(
  "what another device changed in the rule stays, and a rule it deleted doesn't come back",
  async () => {
    const app = await inSet("⭐Lunch")
    await until("the rule", () => says(app, "Show me as Away"))
    await app.read(
      `const g = ${G}; nawahFake.statusRules.saveGroup(g.id, { ...g, rules: g.rules.map((r) => r.id === "sr_a" ? { ...r, set: { ...r.set, away: true } } : r) }); return true`,
    )
    await comes(() => isOn(app, "Show me as Away"), "true")
    await app.tap("Do not disturb")
    await comes(() => server<boolean>(app, `${G}.rules[0].set.dnd`), true)
    expect(await server<boolean>(app, `${G}.rules[0].set.away`)).toBe(true)
    await app.read(
      `const g = ${G}; nawahFake.statusRules.saveGroup(g.id, { ...g, rules: g.rules.filter((r) => r.id !== "sr_a") }); return true`,
    )
    await until("that it is gone", () => says(app, "This rule was deleted"))
    expect(await server<string>(app, `${G}.rules.map((r) => r.id).join()`)).toBe("sr_b")
  },
  LONG,
)

test(
  "a status set again keeps the end it has",
  async () => {
    const app = await open("/settings", 390, 844)
    await until("the app", () => app.read<boolean>("return globalThis.nawahFake !== undefined"))
    const end = await app.read<number>(
      'const at = Date.now() + 3 * 3600000; nawahFake.setStatus({ emoji: "🗓️", text: "Meeting", until: at }, false); return at',
    )
    await app.tap("🗓️Meeting")
    await until("the sheet", () => says(app, "Clear it after"))
    await app.tap("Set status")
    await comes(() => app.read<number>('return document.querySelectorAll("[data-surface]").length'), 0)
    expect(await server<number>(app, "nawahFake.status.get(nawahFake.meId).custom.until")).toBe(end)
  },
  LONG,
)

test(
  "Do not disturb pressed while a status is being saved keeps both",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("My account")
    await until("my account", () => says(app, "Write your own"))
    await slow(app, "me.setStatus", 400)
    await quickly(app, "🍽️", "Do not disturb")
    await sleep(1500)
    expect(await server<string>(app, "nawahFake.status.get(nawahFake.meId).custom?.text ?? 'none'")).toBe("Lunch")
    expect(await isOn(app, "Do not disturb")).toBe("true")
  },
  LONG,
)

test(
  "who can write to me: the words fit the answer",
  async () => {
    const app = await open("/settings/privacy-messages", 390, 844)
    await until("the note", () => says(app, "waits as a Chat request"))
    for (const answer of ["My contacts", "No one"]) {
      await app.tap(answer)
      await until("the invite link", () => says(app, "invite link"))
      expect(await says(app, "Chat request")).toBe(false)
    }
  },
  LONG,
)

test(
  "last seen: with somebody in Always I still see when others were here",
  async () => {
    const app = await open("/settings/privacy-lastSeen", 390, 844)
    await until("the choices", () => says(app, "No one"))
    await app.tap("No one")
    await until("what it costs", () => says(app, "only see about when"))
    await app.tap("Add people")
    await app.tap("HKHassan")
    await app.tap("Add 1")
    await comes(() => says(app, "only see about when"), false)
  },
  LONG,
)

test(
  "the photo's page says who sees it anyway",
  async () => {
    const app = await open("/settings/privacy-photo", 390, 844)
    await until("the note", () => says(app, "can use your Bots"))
  },
  LONG,
)

test(
  "a company's server can be changed where the app lets me choose one",
  async () => {
    const app = await open("/settings/server?workspace&pick", 390, 844)
    await until("the way out", () => says(app, "Use another server"))
  },
  LONG,
)

test(
  "a ready theme in place of my own can be taken back",
  async () => {
    const app = await open("/settings/theme", 390, 844)
    const name = () => app.read<string>('return JSON.parse(localStorage.getItem("nawah.chatTheme") ?? "{}").name ?? ""')
    await until("the page", () => says(app, "Make it yours"))
    await app.read(
      '[...document.querySelectorAll("[data-pane=main] [role=radiogroup]")].find((g) => g.getAttribute("aria-label") === "Buttons and links").children[4].click(); return true',
    )
    await comes(name, "Custom")
    await app.tap("Violet")
    await comes(name, "Violet")
    await app.tap("Undo")
    await comes(name, "Custom")
  },
  LONG,
)

test(
  "an invite link replaced on another device is never shown or copied",
  async () => {
    const app = await open("/", 390, 844)
    const link = () =>
      app.read<string>(
        'return [...document.querySelectorAll("[data-invite]")].map((e) => e.textContent).find((x) => x.includes("/u/")) ?? ""',
      )
    await app.read(
      'navigator.clipboard.write = async ([x]) => void (globalThis.copied = await (await x.getType("text/plain")).text()); return true',
    )
    await app.tap("My account")
    await app.tap("Invite someone")
    const old = await until("the link", link)
    await app.read("nawahFake.chats.resetInvite(); return true")
    await app.tap("Copy")
    await until("a copy", () => app.read<string>("return globalThis.copied ?? ''"))
    expect(await app.read<string>("return copied")).not.toBe(old)
    const now = await until("the new link", link)
    await app.tap("Close")
    await comes(() => app.read<number>('return document.querySelectorAll("[data-surface]").length'), 0)
    await app.read("nawahFake.chats.resetInvite(); return true")
    await slow(app, "people.inviteCode", 900)
    await app.tap("My account")
    await app.tap("Invite someone")
    await sleep(500)
    expect(await link()).not.toBe(now)
  },
  LONG,
)

test(
  "a choice that fails after I left its page says so",
  async () => {
    const app = await open("/settings/privacy-photo", 390, 844)
    await until("the choices", () => says(app, "No one"))
    await slow(app, "privacy.set", 1200)
    await failing(app, "privacy.set", true)
    await quickly(app, "No one", "Back")
    await until("that it didn't save", () => says(app, "A change in Settings didn't save"))
    expect(await server<string>(app, "nawahFake.myPrivacy.photo.base")).toBe("everybody")
  },
  LONG,
)
