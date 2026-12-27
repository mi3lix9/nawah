// The Folder form, connecting a computer, a Group's Bots, sharing a Bot, and deleting photos sent together.
import { afterAll, expect } from "bun:test"
import { comes, open, sleep, stop, test, until } from "./app.ts"

const LONG = 90_000
afterAll(stop)
type App = Awaited<ReturnType<typeof open>>
const text = (app: App) => app.read<string>("return document.body.innerText")
const shows = (app: App, words: string) => until(words, async () => (await text(app)).includes(words))

test(
  "a new Folder takes every chat of a kind and a Channel, and leaves out what I have read",
  async () => {
    const app = await open("/settings/folders", 390, 844)
    await app.tap("New Folder")
    await sleep(500)
    await app.type("Calm")
    await app.tap("People")
    await app.tap("Nawah Dev")
    await app.tap("Leave out chats I have read")
    await app.tap("Add Folder")
    const made = () =>
      app.read<string>(
        'const f = nawahFake.folders.folders.at(-1); return f ? JSON.stringify([f.name, f.types.contacts, f.types.nonContacts, f.types.groups, f.excludeRead, f.channels.length]) : ""',
      )
    await comes(made, JSON.stringify(["Calm", true, true, false, true, 1]))
  },
  LONG,
)

test(
  "what few people need is behind More choices: chats never in the Folder, and some Topics of a Channel",
  async () => {
    const app = await open("/settings/folders", 390, 844)
    await app.tap("New Folder")
    await sleep(500)
    await app.tap("Nawah Dev")
    await app.tap("More choices")
    await shows(app, "Topics of")
    await app.tap("Leave out chats")
    await app.tap("Mama")
    await app.tap("Back")
    await shows(app, "Never in this Folder")
    await until("Mama in the list", () => app.has("Remove"))
    await app.tap("Back")
    await shows(app, "Chats in this Folder")
    // It says that something is set there.
    expect(await app.read<string>('return named("More choices").textContent')).toContain("1")
  },
  LONG,
)

test(
  "connecting a computer is four steps, with the server's own command",
  async () => {
    const app = await open("/settings/bots", 390, 844)
    await app.tap("Connect a computer")
    await shows(app, "Go to the computer your Bot will work on")
    await until("the command", () =>
      app.read<boolean>(
        'return /connect \\S+ \\S+/.test(document.querySelector("[data-surface] code, [role=dialog] code")?.textContent ?? "")',
      ),
    )
    await app.tap("Linux")
    await shows(app, "Press Ctrl, Alt and T together.")
    await app.tap("Do this later")
    await comes(async () => (await text(app)).includes("Open the Terminal"), false)
  },
  LONG,
)

test(
  "an admin sets the most a Bot may do, and whether it may summarize, on the Group's Bots page",
  async () => {
    const app = await open("/g/g_team/settings/bots", 1440, 900)
    await app.tap("Limit for \u2068Atlas")
    await app.pick("Asks before")
    await comes(
      () => app.read<boolean>('return named("Limit for \u2068Atlas").textContent.includes("No limit")'),
      false,
    )
    const reads = () => app.read<string>('return named("May summarize this Group").getAttribute("aria-checked")')
    const before = await reads()
    await app.tap("May summarize this Group")
    await comes(reads, before === "true" ? "false" : "true")
    await shows(app, "Automatic tasks here")
    await shows(app, "Ready-made sets")
    await app.tap("All templates")
    await until("the page", async () => (await app.path()).includes("/settings/templates"))
  },
  LONG,
)

const album = `const pic = (name) => nawahFake.addMedia({ name, kind: "image", width: 12, height: 9 }, "image/svg+xml", 0, "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 9"><rect width="12" height="9" fill="#38b"/></svg>'));
  const chat = [...nawahFake.conversations.values()].find((x) => x.kind === "chat" && nawahFake.participants.get(x.id).has("p_mama"));
  const m = nawahFake.insertMessage({ conversationId: chat.id, authorId: nawahFake.meId, body: "The trip", content: { _tag: "media", items: [pic("a"), pic("b"), pic("c")] } });
  nawahFake.emit({ _tag: "MessageUpserted", message: m }); return m.id`

test(
  "deleting from an album asks about all of its photos, and one can still go alone",
  async () => {
    const app = await open("/", 390, 844)
    await app.tap("Mama,")
    await sleep(900)
    const id = await app.read<string>(album)
    const photo = `[...document.querySelectorAll('[data-message-id="${id}"] button')].filter((b) => b.querySelector("img"))`
    const openPhoto = async () => {
      await until("the photos", () => app.read<boolean>(`const b = ${photo}; b.at(-1)?.click(); return b.length > 1`))
      await app.tap("Delete")
    }
    await openPhoto()
    await shows(app, "Delete all 3 photos?")
    await app.tap("Only this photo")
    await comes(
      () =>
        app.read<number>(
          `return [...nawahFake.messages.values()].flat().find((m) => m.id === "${id}")?.content?.items.length ?? -1`,
        ),
      2,
    )
    await app.tap("Delete")
    await shows(app, "Delete all 2 photos?")
    await app.tap("Delete 2 photos")
    await comes(() => app.read<boolean>(`return document.querySelector('[data-message-id="${id}"]') === null`), true)
    await until("Undo", () => app.has("Undo"))
  },
  LONG,
)
