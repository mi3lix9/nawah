import { expect, test } from "one/test"
import { SETTINGS_PAGES, settingsAbove, settingsHref } from "../src/app/route.ts"
import { findSettings, isSheet, type Setting, SETTINGS } from "../src/features/settings/search.ts"
import { plain } from "../src/features/shell/find.ts"
import { settingsAr, settingsEn } from "../src/features/settings/words.ts"
import { allAr, allEn, type AllKey } from "../src/i18n.ts"
import { parityIssues } from "@nawah/ui/i18n"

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

test("what the stores ask for is found by its everyday words, in both languages, under its own heading", () => {
  for (const [query, words, label, under] of [
    ["openai", en, "consent.settings", "set.privacy"],
    ["ذكاء", ar, "consent.settings", "set.privacy"],
    ["banned", en, "words.title", "set.ownerTitle"],
    ["كلمات ممنوعة", ar, "words.title", "set.ownerTitle"],
    ["terms", en, "pol.privacy", "set.about"],
    ["الشروط", ar, "pol.privacy", "set.about"],
  ] as const)
    expect(findSettings(query, all, words).filter((s) => s.label === label && s.under === under).length).toBe(1)
})

test("what a server doesn't have isn't found", () => {
  expect(names(findSettings("stories", (s) => s.opens !== "stories", en)).includes("story.settingsTitle")).toBe(false)
})

test("every page in the search exists, and Back from every page ends at the list", () => {
  for (const s of SETTINGS) if (!isSheet(s.opens)) expect(SETTINGS_PAGES.includes(s.opens as never)).toBe(true)
  for (const page of SETTINGS_PAGES) {
    let href = settingsHref(page)
    for (let i = 0; i < 4 && href !== "/settings"; i++) href = settingsAbove({ page: href.split("/")[2] as never })
    expect(href).toBe("/settings")
  }
})

test("Settings' words exist in both languages", () => {
  expect(parityIssues(settingsEn, settingsAr)).toEqual([])
})
