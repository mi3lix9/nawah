import { expect, test } from "one/test"
import { type Layout, layoutOf } from "../src/app/layoutRule.ts"
import { MIN_MAIN, type PaneId, type Placed, PANES, placePanes, startOf, STRIP, wantOf } from "../src/app/panes.ts"
import { conversationHref, parseRoute, roomHref, type Side } from "../src/app/route.ts"

const at = (width: number, height: number, list?: number) =>
  layoutOf({ width, height }, list === undefined ? {} : { list })
const closed = { rooms: false, main: true, side: false }
const thread: Side = { _tag: "thread", rootId: "m_1", pins: false }
const nothing = { rooms: false, home: false, missing: false, botThreads: false }
const quiet = { dock: false, hidden: false }

const widthOf = (placed: Placed, layout: Layout, id: PaneId) => {
  const box = placed.boxes[id]
  return box.width ?? layout.width - startOf(box, layout.width) - (box.end ?? 0)
}

test("the window's height decides first, then its width", () => {
  expect(
    [
      [1440, 390],
      [844, 390],
      [640, 360],
      [390, 844],
      [599, 900],
      [600, 900],
      [640, 900],
      [840, 900],
      [1200, 900],
      [1600, 900],
    ].map(([w, h]) => `${at(w!, h!).size} ${at(w!, h!).panes}`),
  ).toEqual([
    "short 2",
    "short 2",
    "short 1",
    "compact 1",
    "compact 1",
    "medium 1",
    "medium 2",
    "expanded 2",
    "large 3",
    "xlarge 3",
  ])
})

test("the list has the contract's widths, and only a large window lets me set it", () => {
  expect([at(700, 840), at(844, 390), at(1024, 768), at(1440, 900), at(1920, 1080)].map((l) => l.listWidth)).toEqual([
    304, 360, 330, 350, 340,
  ])
  expect(at(1440, 900, 1000).listWidth).toBe(420)
  expect(at(1440, 900, 10).listWidth).toBe(280)
  expect(at(1024, 768, 400).listWidth).toBe(330)
})

test("a Thread never crushes the conversation: it covers it, or takes the list's place", () => {
  for (const [w, h] of [
    [844, 390],
    [800, 840],
    [1024, 768],
    [1200, 800],
    [1440, 900],
    [1920, 1080],
  ]) {
    const layout = at(w!, h!)
    for (const rooms of [false, true])
      for (const hidden of [false, true]) {
        const placed = placePanes(layout, { rooms, main: true, side: true }, { dock: false, hidden })
        expect(placed.boxes.side.shown).toBe(true)
        if (placed.boxes.main.shown) expect(widthOf(placed, layout, "main") >= MIN_MAIN).toBe(true)
        expect(widthOf(placed, layout, "side") >= 320).toBe(true)
      }
  }
  expect(placePanes(at(800, 840), { ...closed, side: true }, quiet).boxes.main.shown).toBe(false)
  expect(placePanes(at(844, 390), { ...closed, side: true }, quiet).displaced).toBe(true)
  expect(placePanes(at(1024, 768), { ...closed, side: true }, quiet).displaced).toBe(true)
  expect(placePanes(at(1440, 900), { ...closed, side: true }, quiet).displaced).toBe(false)
  // Pushed away is not closed: the list comes back whole.
  expect(placePanes(at(1024, 768), { rooms: true, main: true, side: true }, quiet).closed).toBe(false)
})

test("panes beside each other don't overlap, and a closed list leaves its strip of photos", () => {
  for (const [w, h] of [
    [700, 840],
    [844, 390],
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ])
    for (const rooms of [false, true]) {
      const layout = at(w!, h!)
      const open = placePanes(layout, { ...closed, rooms }, quiet)
      const last = open.strip || !rooms ? "list" : "rooms"
      expect(startOf(open.boxes.main, w!)).toBe(startOf(open.boxes[last], w!) + widthOf(open, layout, last))
      const hidden = placePanes(layout, { ...closed, rooms }, { dock: false, hidden: true })
      expect([hidden.boxes.list.shown, hidden.boxes.list.width, hidden.strip, hidden.closed]).toEqual([
        true,
        STRIP,
        true,
        true,
      ])
      expect(hidden.boxes.rooms.shown).toBe(false)
      expect(startOf(hidden.boxes.main, w!)).toBe(startOf(hidden.boxes.list, w!) + STRIP)
    }
})

test("an open Group turns the list into its strip; the largest window shows both lists", () => {
  expect(placePanes(at(1440, 900), { ...closed, rooms: true }, quiet).strip).toBe(true)
  const both = placePanes(at(1920, 1080), { ...closed, rooms: true }, quiet)
  expect([both.strip, both.boxes.list.width, both.boxes.rooms.width]).toEqual([false, 340, 270])
})

test("Members stay open only where they fit beside the list", () => {
  const docks = (w: number, h: number) => placePanes(at(w, h), closed, { dock: true, hidden: false }).boxes.side.shown
  expect([docks(390, 844), docks(844, 390), docks(1024, 768), docks(1440, 900)]).toEqual([false, false, false, true])
})

test("half open like a book, each half is a pane and nothing to press is near the hinge", () => {
  const layout = layoutOf({ width: 620, height: 800 }, undefined, { posture: "book", at: 310 })
  expect([layout.panes, layout.fold, layout.foldAt]).toEqual([2, "book", 310])
  for (const side of [false, true]) {
    const { boxes } = placePanes(layout, { rooms: true, main: true, side }, { dock: false, hidden: true })
    // A pane keeps 12 inside its own edge.
    expect(boxes.list.start! + boxes.list.width! + 24 <= 310 + 12).toBe(true)
    expect(boxes[side ? "side" : "main"].start! + 12 >= 310 + 24).toBe(true)
    expect(boxes.list.shown).toBe(true)
  }
  expect(layoutOf({ width: 400, height: 860 }, undefined, { posture: "tabletop", at: 430 }).fold).toBe("tabletop")
})

test("with one pane, only what the address opens is over the list", () => {
  const top = (path: string, side: Side | null, is = nothing) =>
    placePanes(at(390, 844), wantOf(parseRoute(path), side, is), quiet).top
  expect(top("/", null)).toBe("list")
  expect(top("/settings", null)).toBe("list")
  expect(top("/settings/chat", null)).toBe("main")
  expect(top("/g/g_1", null, { ...nothing, rooms: true })).toBe("rooms")
  expect(top("/g/g_1", null)).toBe("main")
  expect(top("/g/w_1", null, { ...nothing, rooms: true, home: true })).toBe("list")
  expect(top("/g/gone", null, { ...nothing, rooms: true, missing: true })).toBe("main")
  expect(top(roomHref("g_1", "r_1"), thread, { ...nothing, rooms: true })).toBe("side")
})

test("after Back from a Bot chat the list is there: its open Thread is the page, never a pane left behind", () => {
  const bot = { ...nothing, botThreads: true }
  expect(placePanes(at(390, 844), wantOf(parseRoute(conversationHref("c_bot")), thread, bot), quiet).top).toBe("main")
  // Home knows no Thread, whatever was open before it.
  const home = placePanes(at(390, 844), wantOf(parseRoute("/"), null, nothing), quiet)
  expect(home.top).toBe("list")
  expect(PANES.filter((id) => home.boxes[id].shown)).toEqual(["list"])
})

test("the side pane is as wide as I made it, but the conversation keeps its 400", () => {
  const wide = (w: number, side: number | null) =>
    placePanes(layoutOf({ width: w, height: 900 }, { side }), { ...closed, side: true }, quiet)
  expect(wide(1440, null).side).toEqual({ width: 360, max: 1440 - 358 - 8 - 400 })
  expect(wide(1440, 500).side?.width).toBe(500)
  expect(wide(1440, 5000).mainWidth).toBe(MIN_MAIN)
  expect(wide(1440, 10).side?.width).toBe(320)
  // A wide one never costs me the list where the usual one fits.
  expect(wide(1200, 5000).displaced).toBe(wide(1200, null).displaced)
})
