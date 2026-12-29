// The rules behind the kit: menu keys, where a popover goes, when a sheet closes, and what waits behind an Undo.
import { expect, open, test } from "one/test"
import { closes } from "../src/ui/closes.ts"
import { cn } from "../src/ui/cn.ts"
import { firstField } from "../src/ui/firstField.ts"
import { menuKey } from "../src/ui/menuKeys.ts"
import { liftTo, place } from "../src/ui/place.ts"
import { chosenRow, pressRow } from "../src/ui/press.ts"
import { makeToasts, TOAST_MS } from "../src/ui/toasts.ts"

const items = [
  { label: "Reply", shortcut: "R" },
  { label: "Copy", shortcut: "C" },
  { label: "Mute", children: [] },
  { label: "Move" },
  { label: "Delete", shortcut: "⌫" },
]
const key = (k: string, at: number, rtl = false, inside = false) => menuKey(k, items, at, rtl, inside)

test("menu: arrows go round, Home and End jump", () => {
  expect(key("ArrowDown", -1)).toEqual({ _tag: "Focus", index: 0 })
  expect(key("ArrowUp", -1)).toEqual({ _tag: "Focus", index: 4 })
  expect(key("ArrowDown", 4)).toEqual({ _tag: "Focus", index: 0 })
  expect(key("ArrowUp", 0)).toEqual({ _tag: "Focus", index: 4 })
  expect(key("End", 1)).toEqual({ _tag: "Focus", index: 4 })
  expect(menuKey("ArrowDown", [], -1, false, false)).toBe(null)
})

test("menu: a submenu opens toward the reading direction and closes the other way", () => {
  expect(key("ArrowRight", 2)).toEqual({ _tag: "Into", index: 2 })
  expect(key("ArrowRight", 0)).toBe(null)
  expect(key("ArrowLeft", 2, true)).toEqual({ _tag: "Into", index: 2 })
  expect(key("ArrowLeft", 0, false, true)).toEqual({ _tag: "Out" })
  expect(key("ArrowRight", 0, true, true)).toEqual({ _tag: "Out" })
  expect(key("ArrowLeft", 0)).toBe(null)
})

test("menu: a shown key runs its item; another letter moves to the next name that starts with it", () => {
  expect(key("c", 0)).toEqual({ _tag: "Pick", index: 1 })
  expect(key("Backspace", 0)).toEqual({ _tag: "Pick", index: 4 })
  expect(key("m", -1)).toEqual({ _tag: "Focus", index: 2 })
  expect(key("m", 2)).toEqual({ _tag: "Focus", index: 3 })
  expect(key("m", 3)).toEqual({ _tag: "Focus", index: 2 })
  expect(key("z", 0)).toBe(null)
  expect(key(" ", 0)).toBe(null)
  expect(key("Tab", 0)).toBe(null)
})

const win = { w: 1000, h: 800 }
const size = { w: 300, h: 200 }

test("popover: under its opener from its start edge, over it when there is no room", () => {
  const p = place({ x: 100, y: 100, w: 80, h: 40 }, size, win, { rtl: false })
  expect([p.left, p.top, p.bottom]).toEqual([100, 146, undefined])
  const up = place({ x: 100, y: 700, w: 80, h: 40 }, size, win, { rtl: false })
  expect([up.top, up.bottom]).toEqual([undefined, 106])
})

test("popover: Arabic starts from the right edge, and it never leaves the window", () => {
  expect(place({ x: 600, y: 100, w: 80, h: 40 }, size, win, { rtl: true }).left).toBe(380)
  expect(place({ x: 600, y: 100, w: 80, h: 40 }, size, win, { rtl: true, align: "end" }).left).toBe(600)
  expect(place({ x: 950, y: 100, w: 40, h: 40 }, size, win, { rtl: false }).left).toBe(688)
  expect(place({ x: 0, y: 100, w: 40, h: 40 }, size, win, { rtl: true }).left).toBe(12)
})

test("popover: taller than either side, it slides over its opener", () => {
  const p = place({ x: 100, y: 380, w: 80, h: 40 }, { w: 300, h: 700 }, win, { rtl: false })
  // To the edge and no further: what grows while it is open scrolls.
  expect([p.top, p.maxHeight]).toEqual([88, 700])
})

test("popover: it leaves the foot of the window free where notices stand", () => {
  const keep = { ...win, keep: 56 }
  // It would fit under its opener, but for the notice; and over one that stands beside the notice.
  const h = win.h - 12 - size.h - 46
  expect(place({ x: 100, y: h, w: 80, h: 40 }, size, win, { rtl: false }).top).toBe(h + 46)
  expect(place({ x: 100, y: h, w: 80, h: 40 }, size, keep, { rtl: false }).bottom).toBe(win.h - h + 6)
  expect(place({ x: 100, y: win.h - 40, w: 80, h: 40 }, size, keep, { rtl: false }).bottom).toBe(68)
  const p = place({ x: 100, y: 380, w: 80, h: 40 }, { w: 300, h: 2000 }, keep, { rtl: false })
  expect([p.top, p.maxHeight]).toEqual([12, win.h - 80])
})

test("sheet: past a third or flicked it closes; flicked back up it stays", () => {
  expect(closes(150, 300, 0)).toBe(true)
  expect(closes(50, 300, 0)).toBe(false)
  expect(closes(20, 300, 900)).toBe(true)
  expect(closes(150, 300, -800)).toBe(false)
})

test("cn: a token's size and a color live side by side, and a later size wins", () => {
  expect(cn("text-name text-muted", "text-title")).toBe("text-muted text-title")
})

/** A clock the test moves. */
const fake = () => {
  let now = 0
  let due: Array<{ at: number; f: () => void }> = []
  return {
    clock: {
      now: () => now,
      after: (ms: number, f: () => void) => {
        const t = { at: now + ms, f }
        due.push(t)
        return () => void (due = due.filter((x) => x !== t))
      },
    },
    pass: (ms: number) => {
      now += ms
      const run = due.filter((t) => t.at <= now)
      due = due.filter((t) => t.at > now)
      for (const t of run) t.f()
    },
  }
}

test("the chosen row keeps its color under a mouse that rests on it", () => {
  const hovers = (...classes: ReadonlyArray<string>) =>
    cn(...classes)
      .split(" ")
      .filter((x) => x.startsWith("hover:bg-"))
  expect(hovers(pressRow, chosenRow)).toEqual(["hover:bg-selected"])
  expect(hovers("hover:bg-field", chosenRow)).toEqual(["hover:bg-selected"])
})

test("Undo: the real call waits for the toast, and Undo drops it", () => {
  const { clock, pass } = fake()
  const toasts = makeToasts(clock)
  const log: Array<string> = []
  const held = (n: string) => ({ commit: () => log.push(`${n} done`), undo: () => log.push(`${n} undone`) })
  toasts.hold("Deleted", "Undo", held("a"))
  pass(TOAST_MS - 1)
  expect(log).toEqual([])
  pass(1)
  expect(log).toEqual(["a done"])
  toasts.hold("Deleted", "Undo", held("b"))
  toasts.shown()[0]!.action!.onClick()
  pass(TOAST_MS * 2)
  expect(log).toEqual(["a done", "b undone"])
  expect(toasts.shown().length).toBe(0)
})

test("Undo: closing it, leaving the app and a second one each run the call once", () => {
  const { clock, pass } = fake()
  const toasts = makeToasts(clock)
  const log: Array<string> = []
  const id = toasts.hold("A", "Undo", { commit: () => log.push("a") })
  toasts.hold("B", "Undo", { commit: () => log.push("b") })
  expect(toasts.shown().length).toBe(2)
  toasts.close(id)
  expect(log).toEqual(["a"])
  toasts.flush()
  pass(TOAST_MS * 2)
  expect(log).toEqual(["a", "b"])
})

test("Undo: signing out sends what waits and waits for it; a session that is gone drops it", async () => {
  const { clock, pass } = fake()
  const toasts = makeToasts(clock)
  const log: Array<string> = []
  let sent = () => {}
  toasts.hold("A", "Undo", {
    commit: () => {
      log.push("a sent")
      return new Promise<void>((done) => (sent = done)).then(() => log.push("a done"))
    },
  })
  toasts.hold("B", "Undo", { commit: () => Promise.reject(new Error("offline")) })
  const settled = toasts.flush().then(() => log.push("signed out"))
  expect(log).toEqual(["a sent"])
  expect(toasts.shown().length).toBe(0)
  sent()
  await settled
  expect(log).toEqual(["a sent", "a done", "signed out"])

  toasts.hold("C", "Undo", { commit: () => log.push("c"), undo: () => log.push("c undone") })
  toasts.show("Copied")
  toasts.forget()
  pass(TOAST_MS * 2)
  expect(log.length).toBe(3)
})

test("lift: the pressed message stays, moves up clear of the sheet, and is cut when it is longer than the room", () => {
  expect(liftTo({ y: 100, h: 80 }, 500)).toEqual({ top: 100, maxHeight: 464 })
  expect(liftTo({ y: 600, h: 80 }, 500).top).toBe(408)
  expect(liftTo({ y: 300, h: 900 }, 500)).toEqual({ top: 24, maxHeight: 464 })
  expect(liftTo({ y: -40, h: 80 }, 500).top).toBe(24)
})

test("toasts: reaching for one stops its clock; a plain one replaces the last plain one", () => {
  const { clock, pass } = fake()
  const toasts = makeToasts(clock)
  toasts.show("Copied")
  toasts.show("Link copied")
  expect(toasts.shown().map((t) => t.text)).toEqual(["Link copied"])
  pass(4000)
  toasts.pause(true)
  pass(60_000)
  expect(toasts.shown().length).toBe(1)
  toasts.pause(false)
  pass(2000)
  expect(toasts.shown().length).toBe(0)
  toasts.show("New version", { label: "Reload", onClick: () => {} })
  pass(60_000)
  expect(toasts.shown().length).toBe(1)
})

// Overlays need a document: `one test --target web`.
test(
  "the kit page: a menu opens, runs an item and goes; Undo brings the button back",
  async () => {
    const app = await open({ path: "/kit", width: 390, height: 844 })
    // The page comes drawn: until its script runs a press is lost, or late. This one may come twice.
    for (let i = 0; i < 20 && (await app.getByText("4 Rooms").count()) === 0; i++) {
      await app.getByRole("tab", { name: "Rooms" }).tap()
      await app.clock.advance(250)
    }
    await app.getByRole("button", { name: "Menu" }).tap()
    await app.clock.advance(800)
    await expect(app.getByRole("menuitem", { name: "Copy" })).toExist()
    await app.getByRole("menuitem", { name: "Copy" }).tap()
    await app.clock.advance(1500)
    await expect(app.getByRole("menuitem", { name: "Copy" })).toHaveCount(0)
    await app.getByRole("button", { name: "Delete with Undo" }).tap()
    await app.clock.advance(100)
    await expect(app.getByRole("button", { name: "Delete with Undo" })).toHaveCount(0)
    await app.getByRole("button", { name: "Undo" }).tap()
    await app.clock.advance(100)
    await expect(app.getByRole("button", { name: "Delete with Undo" })).toExist()
  },
  { targets: ["web"] },
)

test("toasts: a question takes the plain notes away and leaves what can be undone", () => {
  const list = makeToasts({ now: () => 0, after: () => () => {} })
  list.hold("Removed", "Undo", { commit: () => {} })
  list.show("Copied")
  list.clear()
  expect(list.shown().map((t) => t.text)).toEqual(["Removed"])
})

test("a field marked as the first one of its sheet asks for the focus itself where there is no document", () => {
  expect(firstField({ "data-autofocus": "" }, true)).toEqual({ autoFocus: true })
  expect(firstField({ "data-autofocus": "" }, false)).toEqual({})
  expect(firstField({}, true)).toEqual({})
})
