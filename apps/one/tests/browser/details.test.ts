// The details of a chat, its menus, and the search inside it.
import { afterAll, expect } from "bun:test"
import { comes, open, SLIDE, sleep, stop, test, until } from "./app.ts"

const LONG = 90_000
afterAll(stop)

type App = Awaited<ReturnType<typeof open>>
/** What the open menu has, a line for each of its cards. Mark as read is there until the chat, just opened, is read. */
const cards = (app: App) =>
  until("a menu", () =>
    app.read<ReadonlyArray<string>>(
      'const m = [...document.querySelectorAll("[role=menu]")].find(seen); return m && [...m.querySelectorAll("[role=group]")].map((g) => [...g.querySelectorAll("[role^=menuitem] > .flex-1 > span:first-child")].map((x) => x.textContent).filter((x) => x !== "Mark as read").join(" | "))',
    ),
  )
/** A name inside a sentence keeps its own direction. */
const IN_GENERAL = "In \u2068general"
const SIZES = [
  [390, 844],
  [1440, 900],
] as const

test(
  "a Room's name opens its details: a page on a phone, beside the chat in a wide window",
  async () => {
    for (const [w, h] of SIZES) {
      const app = await open("/g/g_team", w, h)
      await app.tap("general")
      await sleep(SLIDE)
      await app.read('document.querySelector("[data-pane=main] [data-chat-title]").click(); return 1')
      await until("the details", () => app.read<boolean>('return document.querySelector("[data-details]") !== null'))
      await sleep(SLIDE)
      for (const x of ["Add people", "Mute", "Photos, files and links", "Pinned messages", "Threads", "Group settings"])
        expect(
          await app.read<boolean>(
            `return [...document.querySelectorAll("[data-details] button")].some((e) => seen(e) && e.textContent.startsWith("${x}"))`,
          ),
        ).toBe(true)
      expect((await app.box("side")).w).toBe(w === 390 ? 390 : 360)
      await app.tap(w === 390 ? "Back" : "Close details")
      await sleep(SLIDE)
      await comes(
        () => app.read<boolean>('const e = document.querySelector("[data-details]"); return e !== null && seen(e)'),
        false,
      )
    }
  },
  LONG,
)

test(
  "a person's name opens their profile beside the chat, and Search there looks in this chat",
  async () => {
    const app = await open("/", 1440, 900)
    await app.tap("Hussein Al-Hakim,")
    await sleep(SLIDE)
    await app.read('document.querySelector("[data-pane=main] [data-chat-title]").click(); return 1')
    await until("the profile", async () => (await app.path()).includes("side=members"))
    await sleep(SLIDE)
    await app.read(
      '[...document.querySelectorAll("[data-details] button")].find((e) => e.textContent === "Search").click(); return 1',
    )
    await until("the chip", () => app.has("In \u2068Hussein Al-Hakim"))
  },
  LONG,
)

test(
  "the menus of a chat, a Room and a Thread have their cards in order, and end with My account",
  async () => {
    for (const [w, h] of SIZES) {
      const app = await open("/", w, h)
      await app.tap("Hussein Al-Hakim,")
      await sleep(SLIDE)
      await app.tap("More about this chat")
      expect(await cards(app)).toEqual([
        "Threads | Pinned messages | Select messages | Search in this chat | Photos, files and links",
        "Pin chat | Mute | Tell me about | Add to a Folder | Copy link",
        "Profile",
        "Block",
        "My account",
      ])
    }
    const app = await open("/g/g_team", 1440, 900)
    await until("the Room", () => app.has("More about this chat"))
    await app.tap("More about this chat")
    expect(await cards(app)).toEqual([
      "Copy link | Mute",
      "Threads | Pinned messages | Select messages | Photos, files and links | Who is in this Room",
      "Room settings | What people can do here | Change the order of Rooms",
      "Delete Room",
      "My account",
    ])
    await app.tap("My account")
    await until("My account", () => app.has("All settings"))
  },
  LONG,
)

test(
  "someone who changes nothing in the Group sees no settings in a Room's menu",
  async () => {
    const app = await open("/g/g_team?as=member", 1440, 900)
    await until("the Room", () => app.has("More about this chat"))
    await app.tap("More about this chat")
    const all = (await cards(app)).join(" | ")
    expect(all).toContain("Who is in this Room")
    expect(all).not.toContain("Room settings")
    expect(all).not.toContain("Delete Room")
  },
  LONG,
)

test(
  "search in one chat: words, a kind, Enter, and every chat again",
  async () => {
    const app = await open("/g/g_team", 1440, 900)
    await until("the Room", () => app.has("Search #general"))
    await app.tap("Search #general")
    await until("the chip", () => app.has(IN_GENERAL))
    await app.type("standup")
    const hits = () =>
      app.read<number>('return document.querySelectorAll("[data-search-results] [data-result]").length')
    await comes(hits, 2)
    await app.tap("Links")
    await comes(hits, 0)
    await app.tap("Links")
    await comes(hits, 2)
    await app.read('document.querySelector("[data-search-field]").focus(); return 1')
    await app.key("Enter")
    await until("the search to close", async () => !(await app.has(IN_GENERAL)))
    // The chip takes the chat away and keeps the words.
    await app.tap("Search #general")
    await until("the chip", () => app.has(IN_GENERAL))
    await app.type("standup")
    await comes(hits, 2)
    await app.tap(IN_GENERAL)
    await until("every chat", () => app.has("People"))
    expect(await app.read<string>('return document.querySelector("[data-search-field]").value')).toBe("standup")
  },
  LONG,
)

test(
  "Back from Photos, Pinned and Threads opened in the details leads to the details, then to the chat",
  async () => {
    const side = (app: App) => async () => new URLSearchParams((await app.path()).split("?")[1]).get("side") ?? ""
    for (const [w, h] of SIZES)
      for (const start of ["/g/g_family", "/ > person"]) {
        const app = await open(start === "/g/g_family" ? start : "/", w, h)
        if (start !== "/g/g_family") await app.tap("Hussein Al-Hakim,")
        await sleep(SLIDE)
        // Beside a wide chat a Room's details aren't in the address, and stay open under the page.
        const docked = w === 1440 && start === "/g/g_family"
        await app.read('document.querySelector("[data-pane=main] [data-chat-title]").click(); return 1')
        await sleep(SLIDE)
        for (const [row, at] of [
          ["Photos, files and links", "media"],
          ["Pinned messages", "pins"],
          ...(start === "/g/g_family" ? [["Threads", "threads"]] : []),
        ] as const) {
          const press = () =>
            until(row!, () =>
              app.read<boolean>(
                `const b = [...document.querySelectorAll("[data-details] button")].find((e) => seen(e) && e.textContent.startsWith("${row}")); b?.click(); return b !== undefined`,
              ),
            )
          await press()
          await comes(side(app), at!)
          await sleep(SLIDE)
          await app.read(
            `[...pane("side").querySelectorAll("header button")].find((e) => /^(Back|Close)$/.test(e.getAttribute("aria-label"))).click(); return 1`,
          )
          await comes(side(app), docked ? "" : "members")
          await sleep(SLIDE)
          await press()
          await comes(side(app), at!)
          await sleep(SLIDE)
          await app.read("history.back(); return 1")
          await comes(side(app), docked ? "" : "members")
          await sleep(SLIDE)
          expect(
            await app.read<boolean>('const e = document.querySelector("[data-details]"); return e !== null && seen(e)'),
          ).toBe(true)
        }
        if (docked) continue
        await app.tap(w === 390 ? "Back" : "Close")
        await comes(side(app), "")
      }
  },
  LONG,
)

test(
  "on a phone a member's card opened low on the page comes into view whole",
  async () => {
    const app = await open("/g/g_team", 390, 844)
    await app.tap("general")
    await sleep(SLIDE)
    await app.read('document.querySelector("[data-pane=main] [data-chat-title]").click(); return 1')
    await until("the Members", () =>
      app.read<boolean>('return document.querySelector("[data-member=p_hussein]") !== null'),
    )
    await sleep(SLIDE)
    await app.read('document.querySelector("[data-member=p_hussein]").click(); return 1')
    await comes(
      () =>
        app.read<boolean>(
          'const c = [...document.querySelectorAll("[role=dialog]")].find((e) => e.textContent.includes("@hussein")); return !!c && c.getBoundingClientRect().bottom <= innerHeight',
        ),
      true,
    )
  },
  LONG,
)

test(
  "in Arabic a name in English keeps its own direction: its picture before it, its full stop after",
  async () => {
    const app = await open("/", 390, 844, undefined, { "nawah.locale": "ar" })
    // In a tab, a page's title, a row's value.
    const turned = (css: string, words: string) =>
      until(words, () =>
        app.read<string | null>(
          `const e = [...document.querySelectorAll(${JSON.stringify(css)})].filter(seen).find((e) => e.textContent.includes(${JSON.stringify(words)})); if (!e) return null; const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode()); ) if (n.data.includes(${JSON.stringify(words)})) return getComputedStyle(n.parentElement).direction; return null`,
        ),
      )
    expect(await turned("[data-pane=list] button", "💼 Work")).toBe("ltr")
    await app.view.navigate(`${await app.read<string>("return location.origin")}/contacts/p_hussein?fake=1`)
    expect(await turned("[data-pane=main] section span", "Shipping v0.9")).toBe("ltr")
  },
  LONG,
)

test(
  "the colors of a new Story are 44 wide on the narrowest phone too",
  async () => {
    for (const [w, h] of [
      [320, 640],
      [390, 844],
    ] as const) {
      const app = await open("/", w, h)
      await app.tap("My account")
      await app.tap("My story")
      await app.tap("Text")
      await sleep(SLIDE)
      const at = await until("the colors", () =>
        app.read<ReadonlyArray<{ x: number; y: number; w: number; h: number }> | null>(
          'const all = [...document.querySelectorAll("[role=radiogroup] [role=radio]")].filter(seen).map(box); return all.length === 8 ? all : null',
        ),
      )
      for (const r of at) {
        expect(Math.min(r.w, r.h)).toBeGreaterThanOrEqual(44)
        expect(r.x).toBeGreaterThanOrEqual(0)
        expect(r.x + r.w).toBeLessThanOrEqual(w)
      }
      // One row, or two of four.
      expect(new Set(at.map((r) => r.y)).size).toBe(w === 320 ? 2 : 1)
    }
  },
  LONG,
)

test(
  "in Arabic an English instruction in a task's sentence stays in one piece",
  async () => {
    const app = await open("/", 390, 844, undefined, { "nawah.locale": "ar" })
    await app.tap("Atlas")
    await sleep(SLIDE)
    await app.read('pane("main").querySelector("[data-topbar] h1 button").click()')
    await until("the settings", () => app.read<boolean>('return document.querySelector("[role=dialog]") !== null'))
    const press = (words: string) =>
      until(words, () =>
        app.read<boolean>(
          `const e = [...document.querySelectorAll("[role=dialog] button, [role=dialog] a")].filter(seen).find((e) => e.textContent.includes(${JSON.stringify(words)})); e?.click(); return e !== undefined`,
        ),
      )
    await press("المهام التلقائية")
    await press("Morning briefing")
    const lines = await until("the sentence", () =>
      app.read<{ pieces: number; dir: string; whole: boolean } | null>(
        'const e = [...document.querySelectorAll("[role=dialog] p [role=button]")].find((e) => e.textContent.includes("Brief me")); if (!e) return null; const r = box(e), lines = [...(e.firstElementChild ?? e).getClientRects()]; return { pieces: e.getClientRects().length, dir: getComputedStyle(e).direction, whole: lines.length > 1 && lines.every((l) => l.left >= r.x - 1) }',
      ),
    )
    expect(lines).toEqual({ pieces: 1, dir: "ltr", whole: true })
  },
  LONG,
)

test(
  "while a chat or a Group's Members load, what is known is there: the photo and the name, rows of people",
  async () => {
    const chat = await open("/?wait=messages.list,conversations.get", 390, 844)
    await chat.tap("Mama")
    await sleep(SLIDE)
    expect(await chat.read<string>('return pane("main").querySelector("[data-topbar]").textContent')).toContain("MMama")
    const members = await open("/g/g_team/settings/members?wait=groups.get", 390, 844)
    await until("rows of people", () =>
      members.read<boolean>('return pane("main").querySelectorAll("[role=status] .h-photo").length === 8'),
    )
  },
  LONG,
)
