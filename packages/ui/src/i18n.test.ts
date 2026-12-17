import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { dirOf, intlTag, makeT, parityIssues, pluralOf, resolveLocale, setLocale } from "./i18n.ts"
import { dotLabel } from "./names.ts"
import { uiAr, uiEn } from "./messages.ts"

const en = {
  hello: "Hello, {name}",
  members: { one: "{count} member", other: "{count} members" },
} as const
const ar = {
  hello: "مرحبًا، {name}",
  members: {
    zero: "لا أعضاء",
    one: "عضو واحد",
    two: "عضوان",
    few: "{count} أعضاء",
    many: "{count} عضوًا",
    other: "{count} عضو",
  },
}
const t = makeT(en, ar)

describe("i18n", () => {
  it.effect("a saved choice wins, then the first system language we have, then English", () =>
    Effect.sync(() => {
      assert.strictEqual(resolveLocale("ar", ["en-US"]), "ar")
      assert.strictEqual(resolveLocale("en", ["ar-SA"]), "en")
      assert.strictEqual(resolveLocale("system", ["fr-FR", "ar-SA", "en"]), "ar")
      assert.strictEqual(resolveLocale(null, ["AR_eg"]), "ar")
      assert.strictEqual(resolveLocale(undefined, ["de", "fr"]), "en")
      assert.strictEqual(resolveLocale("klingon", []), "en")
    }),
  )

  it.effect("Arabic reads right to left", () =>
    Effect.sync(() => {
      assert.strictEqual(dirOf("ar"), "rtl")
      assert.strictEqual(dirOf("en"), "ltr")
      assert.strictEqual(intlTag("ar"), "ar-u-nu-latn")
      assert.strictEqual(intlTag("en"), undefined)
    }),
  )

  it.effect("fills {placeholders} and picks the plural form", () =>
    Effect.sync(() => {
      setLocale("en")
      assert.strictEqual(t("hello", { name: "Ali" }), "Hello, Ali")
      assert.strictEqual(t("members", { count: 1 }), "1 member")
      assert.strictEqual(t("members", { count: 1200 }), "1,200 members")
      setLocale("ar")
      assert.strictEqual(t("hello", { name: "علي" }), "مرحبًا، علي")
      assert.deepStrictEqual(
        [0, 1, 2, 3, 11, 100].map((count) => t("members", { count })),
        ["لا أعضاء", "عضو واحد", "عضوان", "3 أعضاء", "11 عضوًا", "100 عضو"],
      )
      setLocale("en")
    }),
  )

  it.effect("plural forms match Intl.PluralRules for 0 to 1200 (Hermes has none, so they are written out)", () =>
    Effect.sync(() => {
      for (const l of ["en", "ar"] as const) {
        const real = new Intl.PluralRules(l)
        for (let n = 0; n <= 1200; n++) assert.strictEqual(pluralOf(l, n), real.select(n), `${l} ${n}`)
      }
    }),
  )

  it.effect("parityIssues names keys whose placeholders differ", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(parityIssues(en, ar), [])
      assert.deepStrictEqual(parityIssues({ a: "{x} and {y}" }, { a: "{x}" }), ["a: {x},{y} ≠ {x}"])
    }),
  )

  it.effect("the ui catalog is complete in Arabic and translates dot labels", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(parityIssues(uiEn, uiAr), [])
      setLocale("ar")
      assert.strictEqual(dotLabel("dnd"), "عدم الإزعاج")
      setLocale("en")
      assert.strictEqual(dotLabel("dnd"), "Do not disturb")
    }),
  )
})
