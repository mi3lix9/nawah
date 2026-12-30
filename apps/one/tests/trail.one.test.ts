import { expect, test } from "one/test"
import { parseRoute, sideOf, withSide } from "../src/app/route.ts"
import { beforeGroupSettings, beforeInDetails, nextTrail, parentOf, stepsBack } from "../src/app/trail.ts"

const parent = (path: string, rooms = false, query = {}) => parentOf(parseRoute(path), sideOf(query), path, rooms)

test("Back leads to the pane under this one", () => {
  expect(parent("/")).toBe(null)
  expect(parent("/c/c_1")).toBe("/")
  expect(parent("/c/c_1", false, { thread: "m_1" })).toBe("/c/c_1")
  expect(parent("/c/c_1", false, { thread: "m_1", side: "pins" })).toBe("/c/c_1?thread=m_1")
  expect(parent("/c/c_1", false, { side: "members" })).toBe("/c/c_1")
  expect(parent("/feed/ch_1", false, { side: "channel-topics" })).toBe("/feed/ch_1?side=channel")
  expect(parent("/feed/ch_1", false, { side: "channel" })).toBe("/feed/ch_1")
  expect(parent("/contacts/p_1")).toBe("/contacts")
  expect(parent("/g/g_1/r/r_1", true)).toBe("/g/g_1")
  // A Group of one Room, or a company server's, has no Rooms screen in between.
  expect(parent("/g/g_1/r/r_1")).toBe("/")
  expect(parent("/feed/ch_1")).toBe("/feed")
  expect(parent("/ch/ch_1")).toBe("/")
  expect(parent("/settings/blocked")).toBe("/settings/privacy")
  expect(parent("/settings/privacy-photo")).toBe("/settings/privacy")
  expect(parent("/settings/chat")).toBe("/settings")
  expect(parent("/settings/status-rules/sg_1/r_1")).toBe("/settings/status-rules/sg_1")
  expect(parent("/settings/status-rules/sg_1")).toBe("/settings/status-rules")
  expect(parent("/settings/places/pl_1")).toBe("/settings/places")
  expect(parent("/settings/places")).toBe("/settings/status-rules")
  expect(parent("/settings/server-settings")).toBe("/settings/server")
  expect(parent("/settings/server-words")).toBe("/settings/server-settings")
  expect(parent("/settings/keys")).toBe("/settings/about")
  expect(parent("/settings")).toBe("/")
})

test("Back in Group settings goes up its pages, then to where it was opened", () => {
  expect(parent("/g/g_1/settings/rooms/r_1/can", true)).toBe("/g/g_1/settings/rooms/r_1")
  expect(parent("/g/g_1/settings/rooms/r_1", true)).toBe("/g/g_1/settings/rooms")
  expect(parent("/g/g_1/settings/sections/s_1", true)).toBe("/g/g_1/settings/rooms")
  expect(parent("/g/g_1/settings/rooms", true)).toBe("/g/g_1/settings")
  expect(parent("/g/g_1/settings", true)).toBe("/g/g_1")
  const room = "/g/g_1/r/r_1"
  expect(beforeGroupSettings(["/", room, "/g/g_1/settings", "/g/g_1/settings/roles"], "g_1")).toBe(room)
  expect(beforeGroupSettings(["/", "/g/g_1/settings"], "g_1")).toBe("/g/g_1")
  expect(beforeGroupSettings(["/g/g_12", "/g/g_1/settings"], "g_1")).toBe("/g/g_1")
})

test("the side pane is part of the address", () => {
  for (const side of [
    null,
    { _tag: "thread", rootId: "m 1", pins: false },
    { _tag: "thread", rootId: "m_1", pins: true },
    { _tag: "members" },
    { _tag: "pins" },
    { _tag: "threads" },
  ] as const) {
    const url = new URL(withSide("/c/c_1", side), "http://x")
    expect(sideOf(Object.fromEntries(url.searchParams))).toEqual(side)
  }
  expect(sideOf({ side: "nope" })).toBe(null)
})

test("the trail follows opens, replacements and the browser's own Back", () => {
  let trail = nextTrail([], "/", "push")
  trail = nextTrail(trail, "/c/a", "push")
  trail = nextTrail(trail, "/c/b", "push")
  expect(stepsBack(trail, "/")).toBe(2)
  expect(stepsBack(trail, "/c/b")).toBe(null)
  expect(nextTrail(trail, "/c/a", "pop")).toEqual(["/", "/c/a"])
  expect(nextTrail(trail, "/c/c", "replace")).toEqual(["/", "/c/a", "/c/c"])
  // Back into something I haven't seen (a reload, Forward).
  expect(nextTrail(trail, "/feed", "pop")).toEqual(["/feed"])
  expect(stepsBack(["/feed"], "/")).toBe(null)
  // The same address again is no step.
  expect(nextTrail(trail, "/c/b", "push")).toEqual(trail)
})

test("what a chat's details opened leads back to them, wherever the trail is; the same page opened alone doesn't", () => {
  const chat = "/c/1"
  const details = `${chat}?side=members`
  const media = { _tag: "media" } as const
  expect(beforeInDetails([chat, details, `${chat}?side=media`], media, chat)).toBe(details)
  expect(beforeInDetails([chat, details], media, chat)).toBe(details)
  expect(beforeInDetails([chat, `${chat}?side=media`], media, chat)).toBe(null)
  expect(beforeInDetails(["/c/2?side=members", `${chat}?side=media`], media, chat)).toBe(null)
  expect(beforeInDetails([chat, details], { _tag: "members" }, chat)).toBe(null)
})

test("in a workspace Back leads to the tab a thing belongs to", () => {
  const to = (path: string, mine: boolean, rooms = false) => parentOf(parseRoute(path), null, path, rooms, { mine })
  // The company tab is the first; both lists are where the app starts.
  expect(to("/company", true)).toBe(null)
  expect(to("/", false)).toBe(null)
  expect(to("/g/g_team/r/r_1", true)).toBe("/company")
  expect(to("/c/c_room", true)).toBe("/company")
  expect(to("/g/g_team/settings", true)).toBe("/company")
  expect(to("/c/c_1", false)).toBe("/")
  expect(to("/inbox", false)).toBe("/")
  expect(to("/g/g_2/r/r_1", false, true)).toBe("/g/g_2")
  expect(to("/g/g_2", false)).toBe("/")
  for (const tab of ["/contacts", "/feed", "/settings"]) expect(to(tab, false)).toBe("/company")
  expect(beforeGroupSettings(["/company", "/g/g_team/settings"], "g_team", true)).toBe("/company")
  expect(beforeGroupSettings(["/c/1", "/g/g_team/settings"], "g_team", true)).toBe("/company")
  const room = "/g/g_team/r/r_1"
  expect(beforeGroupSettings(["/company", room, "/g/g_team/settings"], "g_team", true)).toBe(room)
})
