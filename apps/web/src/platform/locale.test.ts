import { assert, describe, it } from "@effect/vitest"
import { locale, setLocale } from "@nawah/ui"
import { Effect } from "effect"
import { applyLocale } from "./locale.ts"

describe("applyLocale", () => {
  it.effect("Arabic sets lang=ar and dir=rtl on the page; English sets ltr", () =>
    Effect.sync(() => {
      const root = { lang: "en", dir: "" }
      try {
        applyLocale(root, "ar")
        assert.deepStrictEqual(root, { lang: "ar", dir: "rtl" })
        assert.strictEqual(locale(), "ar")
        applyLocale(root, "en")
        assert.deepStrictEqual(root, { lang: "en", dir: "ltr" })
      } finally {
        setLocale("en")
      }
    }),
  )
})
