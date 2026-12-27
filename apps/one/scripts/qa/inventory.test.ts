import { expect, test } from "bun:test"
import { check } from "./inventory.ts"
import { inArabic } from "./words.ts"

test("every route, pane, sheet, dialog and menu in the code has a line in the inventory", async () => {
  expect(await check()).toEqual([])
})

test("a step's label is found in Arabic: whole, filled in, or by its start", () => {
  expect(inArabic("Filter chats")[0]).toBe("تصفية المحادثات")
  expect(inArabic("Options for design")[0]).toContain("design")
  expect(inArabic("Mama")).toContain("Mama")
})
