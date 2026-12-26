import { expect, test } from "one/test"
import { SETTINGS_PAGES, settingsAbove, settingsHref } from "../src/app/route.ts"
import { findSettings, plain, type Setting, SETTINGS } from "../src/features/settings/search.ts"
import { settingsAr, settingsEn } from "../src/features/settings/words.ts"
import { allAr, allEn, type AllKey } from "../src/i18n.ts"
import { getUi } from "../src/app/ui.ts"
import { canUndo, pickTheme, takeFrom, undoEdits } from "../src/features/settings/theme/edit.ts"
import { parityIssues } from "@nawah/ui/i18n"
import { PRESETS, themeTokens } from "@nawah/ui/theme"

const en = (key: AllKey) => String(allEn[key])
const ar = (key: AllKey) => String(allAr[key])
const all = () => true
const names = (found: ReadonlyArray<Setting>) => found.map((s) => s.label)

test("search finds a setting by its name, its page, or another word for it", () => {
  expect(names(findSettings("wallpaper", all, en)).includes("wallpaper")).toBe(true)
  expect(names(findSettings("night", all, en))).toEqual(["lightOrDark"])
  expect(names(findSettings("username", all, en))).toEqual(["find.handle"])
  expect(names(findSettings("  Lock  SCREEN ", all, en))).toEqual(["set.hideText"])
  expect(findSettings("zebra", all, en)).toEqual([])
  expect(findSettings("   ", all, en)).toEqual([])
})

test("Arabic is found without its marks and letter forms", () => {
  expect(plain("الإشعارات")).toBe(plain("الاشعارات"))
  expect(names(findSettings("الاشعارات", all, ar)).includes("find.push")).toBe(true)
  expect(names(findSettings("كلمه المرور", all, ar)).includes("password")).toBe(true)
})

test("what a server doesn't have isn't found", () => {
  expect(names(findSettings("stories", (s) => s.opens !== "stories", en)).includes("story.settingsTitle")).toBe(false)
})

test("every page in the search exists, and Back from every page ends at the list", () => {
  for (const s of SETTINGS)
    if (!["Status", "Account", "ChangePassword", "SignOut"].includes(s.opens))
      expect(SETTINGS_PAGES.includes(s.opens as never)).toBe(true)
  for (const page of SETTINGS_PAGES) {
    let href = settingsHref(page)
    for (let i = 0; i < 4 && href !== "/settings"; i++) href = settingsAbove({ page: href.split("/")[2] as never })
    expect(href).toBe("/settings")
  }
})

test("Settings' words exist in both languages", () => {
  expect(parityIssues(settingsEn, settingsAr)).toEqual([])
})

test("a ready theme's bubbles or buttons are its own by day and by night, and Undo brings mine back", () => {
  const classic = PRESETS.find((p) => p.name === "Classic")!
  const violet = PRESETS.find((p) => p.name === "Violet")!
  pickTheme(violet)
  takeFrom(classic, "bubble")
  takeFrom(classic, "accent")
  const mine = getUi().chatTheme
  expect(mine.name).toBe("Custom")
  for (const s of ["light", "dark"] as const) {
    expect(themeTokens(mine, s)["bubble-me-bg"]).toBe(themeTokens(classic, s)["bubble-me-bg"])
    expect(themeTokens(mine, s).accent).toBe(themeTokens(classic, s).accent)
    expect(themeTokens(mine, s).wallpaper).toBe(themeTokens(violet, s).wallpaper)
  }
  expect(canUndo(mine, null)).toBe(true)
  undoEdits()
  expect(getUi().chatTheme).toEqual(violet)
})
