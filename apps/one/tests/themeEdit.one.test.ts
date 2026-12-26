import { PRESETS, themeTokens } from "@nawah/ui/theme"
import { expect, test } from "one/test"
import { withLook } from "../src/features/settings/theme/look.ts"

test("a ready theme's bubbles and buttons are its own by day and by night; the wallpaper stays mine", () => {
  for (const mine of PRESETS)
    for (const ready of PRESETS) {
      const both = withLook(withLook(mine, ready, "bubble"), ready, "accent")
      expect(both.name).toBe("Custom")
      for (const s of ["light", "dark"] as const) {
        const [got, want] = [themeTokens(both, s), themeTokens(ready, s)]
        expect(got["bubble-me-bg"]).toBe(want["bubble-me-bg"])
        // The same color on another paper may be stepped until it shows there, so it is the theme's own that is compared.
        expect(both[s]?.accent ?? both.accent).toBe(ready[s]?.accent ?? ready.accent)
        expect(got.wallpaper).toBe(themeTokens(mine, s).wallpaper)
      }
    }
})
