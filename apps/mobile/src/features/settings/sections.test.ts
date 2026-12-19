import { describe, expect, it } from "@effect/vitest"
import { setLocale } from "@nawah/ui/i18n"
import { t } from "../../i18n/index.ts"
import { pageHref, SECTIONS, sessionWords } from "./sections.ts"

describe("the Settings list", () => {
  it("has You, App, Bots and Account, with their pages in order", () => {
    expect(SECTIONS.map((s) => [t(s.title), s.rows.map((r) => t(r.label))])).toEqual([
      ["You", ["Status"]],
      ["App", ["Chat", "Language"]],
      ["Bots", ["My computers", "My Bots"]],
      ["Account", ["Contacts", "Privacy and Security"]],
    ])
  })

  it("every row opens its own page", () => {
    const hrefs = SECTIONS.flatMap((s) => s.rows.map((r) => pageHref(r.page)))
    expect(new Set(hrefs).size).toBe(hrefs.length)
    expect(hrefs[0]).toBe("/settings/status")
  })

  it("a session row names the device, or says it's unknown, and marks this device", () => {
    expect(sessionWords({ device: "Chrome on macOS", createdAt: 0, current: false }, "1 Dec")).toEqual({
      title: "Chrome on macOS",
      sub: "Signed in 1 Dec",
    })
    expect(sessionWords({ device: null, createdAt: 0, current: true }, "1 Dec")).toEqual({
      title: "Unknown device",
      sub: "This device · Signed in 1 Dec",
    })
  })

  it("reads in Arabic when the app runs in Arabic", () => {
    setLocale("ar")
    try {
      expect(SECTIONS.map((s) => t(s.title))).toEqual(["أنت", "التطبيق", "البوتات", "الحساب"])
      expect(sessionWords({ device: null, createdAt: 0, current: true }, "1 Dec")).toEqual({
        title: "جهاز غير معروف",
        sub: "هذا الجهاز · سجّل الدخول 1 Dec",
      })
    } finally {
      setLocale("en")
    }
  })
})
