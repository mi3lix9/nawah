import { assert, describe, it } from "@effect/vitest"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import { Effect } from "effect"
import { pluralRule } from "../plural-rules.ts"
import { mobileAr, mobileEn, startupLocale, t } from "./index.ts"

describe("mobile words", () => {
  it.effect("every English key has an Arabic one with the same placeholders and all plural forms", () =>
    Effect.sync(() => assert.deepStrictEqual(parityIssues(mobileEn, mobileAr), [])),
  )

  it.effect("Arabic plurals pick the form by count", () =>
    Effect.sync(() => {
      setLocale("ar")
      try {
        assert.strictEqual(t("replies.count", { count: 2 }), "ردّان")
        assert.strictEqual(t("replies.count", { count: 5 }), "5 ردود")
        assert.strictEqual(t("replies.count", { count: 11 }), "11 ردًّا")
      } finally {
        setLocale("en")
      }
      assert.strictEqual(t("replies.count", { count: 1 }), "1 reply")
    }),
  )
})

describe("startupLocale", () => {
  const base = { pref: null, systemTags: [], isRTL: false, triedRtl: null }

  it.effect("the saved choice wins over the system language", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(startupLocale({ ...base, pref: "ar", systemTags: ["en-US"] }), {
        locale: "ar",
        rtl: true,
        needsReload: true,
      })
      assert.strictEqual(startupLocale({ ...base, pref: "en", systemTags: ["ar-SA"] }).locale, "en")
    }),
  )

  it.effect("system follows the first supported system language, else English", () =>
    Effect.sync(() => {
      assert.strictEqual(startupLocale({ ...base, pref: "system", systemTags: ["fr-FR", "ar-EG"] }).locale, "ar")
      assert.strictEqual(startupLocale({ ...base, systemTags: ["fr-FR"] }).locale, "en")
    }),
  )

  it.effect("no reload when the direction already matches", () =>
    Effect.sync(() => {
      assert.isFalse(startupLocale({ ...base, pref: "ar", isRTL: true }).needsReload)
      assert.isFalse(startupLocale({ ...base, pref: "en", isRTL: false }).needsReload)
    }),
  )

  it.effect("reloads once when the system language changed direction, never twice", () =>
    Effect.sync(() => {
      // First run after the phone switched to Arabic: the layout is still left-to-right.
      assert.isTrue(startupLocale({ ...base, systemTags: ["ar"], isRTL: false }).needsReload)
      // The reload did not take (still left-to-right): no second reload.
      assert.isFalse(startupLocale({ ...base, systemTags: ["ar"], isRTL: false, triedRtl: true }).needsReload)
      // Back to English later: a reload to left-to-right is a different attempt.
      assert.isTrue(startupLocale({ ...base, systemTags: ["en"], isRTL: true, triedRtl: true }).needsReload)
      assert.isFalse(startupLocale({ ...base, systemTags: ["en"], isRTL: true, triedRtl: false }).needsReload)
    }),
  )
})

describe("plural rules for Hermes", () => {
  it.effect("match Intl.PluralRules for English and Arabic", () =>
    Effect.sync(() => {
      for (const tag of ["en-US", "ar-u-nu-latn"]) {
        const real = new Intl.PluralRules(tag)
        for (let n = 0; n <= 1200; n++) assert.strictEqual(pluralRule(tag, n), real.select(n), `${tag} ${n}`)
      }
    }),
  )
})
