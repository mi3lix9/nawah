// What stands between messages, and which way a bubble's words run.
import type { Message } from "@nawah/contracts"
import { expect, test } from "one/test"
import { type Places, placeRows } from "../src/features/conversation/placeRows.ts"
import { bubbleClass, runsRtl } from "../src/features/conversation/message/bubble.ts"

const DAY = 86_400_000
const noon = new Date(2026, 0, 5, 12).getTime()
const say = (seq: number, at: number, authorId = "p_hussein") =>
  ({ id: `m${seq}`, seq, createdAt: at, authorId, kind: "text", ref: null }) as unknown as Message
const rows = (list: ReadonlyArray<Message>, more: Partial<Places<never>> = {}) =>
  placeRows<never>(list, { me: "p_ali", ...more })
const keys = (list: ReturnType<typeof rows>) =>
  list.map((r) => (r.kind === "message" ? r.message.id : r.kind === "above" ? "above" : r.key)) as Array<string>

test("each day has its line, named after its first message", () => {
  const list = [say(1, noon - DAY), say(2, noon), say(3, noon + 60_000)]
  expect(keys(rows(list))).toEqual(["day-m1", "m1", "day-m2", "m2", "m3"])
  // An older page with the same day: that line goes and another comes, so no row seems to move to the top.
  expect(keys(rows([say(0, noon - DAY - 60_000), ...list]))).toEqual([
    "day-m0",
    "m0",
    "m1",
    "day-m2",
    "m2",
    "m3",
  ])
})

test("the unread line comes after the day's, and only others' newer messages are fresh", () => {
  const list = [say(1, noon - DAY), say(2, noon), say(3, noon + 1, "p_ali")]
  const got = rows(list, { unread: { messageId: "m2", count: 1 }, readSeq: 1 })
  expect(keys(got)).toEqual(["day-m1", "m1", "day-m2", "unread", "m2", "m3"])
  expect(keys(got.filter((r) => r.kind === "message" && r.fresh))).toEqual(["m2"])
})

test("under a Thread's first message there is no second day line for the same day", () => {
  expect(keys(rows([say(2, noon)], { after: say(1, noon - 60_000) }))).toEqual(["m2"])
})

test("the first letter with a direction decides", () => {
  expect(runsRtl("هل وصلت؟")).toBe(true)
  expect(runsRtl("👍 12: ok")).toBe(false)
  expect(runsRtl("«2026» كانت سنة")).toBe(true)
  expect(runsRtl("12 👍")).toBe(false)
})

test("a bubble's small corners are on its own side, where it meets its neighbours", () => {
  expect(bubbleClass(false, false, true).includes("rounded-ss-tight")).toBe(true)
  expect(bubbleClass(false, true, true).includes("tight")).toBe(false)
  expect(bubbleClass(true, true, false).includes("rounded-ee-tight")).toBe(true)
})
