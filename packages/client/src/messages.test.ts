import type { HomeRow } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import { Effect } from "effect"
import { tooLongWords } from "./compose.ts"
import { PRESETS } from "@nawah/ui/theme"
import { clientAr, clientEn, themeName } from "./messages.ts"
import { botStateWords, clearAfterWords, dayLabel, homeRowPreview } from "./select.ts"
import { emptyStore } from "./store.ts"

const inArabic = <A>(f: () => A): A => {
  setLocale("ar")
  try {
    return f()
  } finally {
    setLocale("en")
  }
}

describe("client words", () => {
  it("every theme has a name in both languages, my own too", () => {
    for (const [locale, words] of [
      ["en", clientEn],
      ["ar", clientAr],
    ] as const) {
      setLocale(locale)
      for (const name of ["Custom", ...PRESETS.map((p) => p.name)])
        assert.include(Object.values(words), themeName(name), `${locale} ${name}`)
    }
    setLocale("ar")
    assert.notStrictEqual(themeName("Custom"), "Custom")
    setLocale("en")
  })

  it.effect("every English key has an Arabic one with the same placeholders and all plural forms", () =>
    Effect.sync(() => assert.deepStrictEqual(parityIssues(clientEn, clientAr), [])),
  )

  it.effect("selectors speak Arabic when the locale is Arabic", () =>
    Effect.sync(() =>
      inArabic(() => {
        const now = Date.UTC(2026, 11, 17, 12)
        assert.strictEqual(dayLabel(now, now), "اليوم")
        assert.strictEqual(botStateWords("working", "tests"), "يعمل · tests")
        assert.deepStrictEqual(clearAfterWords()[0], ["never", "أمسحها بنفسي"])
        assert.strictEqual(tooLongWords("x".repeat(8100)), "طويلة جدًا: 8,100 / 8,000 حرف")
        assert.match(dayLabel(now - 3 * 86_400_000, now), /[\u0600-\u06FF]/)
        assert.notMatch(dayLabel(now - 3 * 86_400_000, now), /[\u0660-\u0669]/)
        const group = { type: "group", unreadRooms: 2 } as unknown as HomeRow
        assert.strictEqual(homeRowPreview(emptyStore, group).text, "غرفتان فيهما رسائل جديدة")
      }),
    ),
  )

  it.effect("English stays the default", () =>
    Effect.sync(() => {
      assert.strictEqual(tooLongWords("x".repeat(8100)), "Too long: 8,100 / 8,000 characters")
      assert.strictEqual(
        homeRowPreview(emptyStore, { type: "group", unreadRooms: 1 } as unknown as HomeRow).text,
        "1 room with new messages",
      )
    }),
  )
})
