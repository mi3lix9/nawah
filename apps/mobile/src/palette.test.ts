import { describe, expect, it } from "@effect/vitest"
import { DEFAULT_THEME, encodeTheme, PRESETS, themeTokens } from "@nawah/ui/theme"
import { base, type KV, loadSettings, lookFor, MODE_KEY, readTheme, saveTheme, THEME_KEY } from "./palette.ts"

const memory = (init: Record<string, string> = {}): KV & { data: Record<string, string> } => {
  const data = { ...init }
  return {
    data,
    getItem: async (k) => data[k] ?? null,
    setItem: async (k, v) => void (data[k] = v),
  }
}
const ocean = PRESETS.find((p) => p.name === "Ocean")!
const aurora = PRESETS.find((p) => p.name === "Aurora")!

describe("theme settings", () => {
  it("nothing stored is System and the default theme", async () => {
    expect(await loadSettings(memory())).toEqual({ mode: "system", theme: DEFAULT_THEME })
  })

  it("a saved theme and mode load back", async () => {
    const kv = memory({ [MODE_KEY]: "dark" })
    await saveTheme(kv, ocean)
    expect(await loadSettings(kv)).toEqual({ mode: "dark", theme: ocean })
  })

  it("bad stored JSON, a bad shape or a bad mode falls back, never throws", async () => {
    expect(readTheme("{not json")).toEqual(DEFAULT_THEME)
    expect(readTheme(JSON.stringify({ v: 3, name: "x", accent: "#000000" }))).toEqual(DEFAULT_THEME)
    expect(await loadSettings(memory({ [MODE_KEY]: "purple", [THEME_KEY]: "[]" }))).toEqual({
      mode: "system",
      theme: DEFAULT_THEME,
    })
    const broken: KV = { getItem: () => Promise.reject(new Error("disk")), setItem: async () => {} }
    expect(await loadSettings(broken)).toEqual({ mode: "system", theme: DEFAULT_THEME })
  })

  it("a theme copied on the web pastes here; an old v1 one migrates", () => {
    expect(readTheme(encodeTheme(ocean))).toEqual(ocean)
    expect(readTheme(JSON.stringify({ v: 1, name: "Ocean", accent: "#0369a1" }))).toEqual(ocean)
  })
})

describe("lookFor", () => {
  it("the default theme (Classic) is the base palette; my bubble is solid", () => {
    const l = lookFor(DEFAULT_THEME, "light")
    expect(l.colors).toEqual(base.light)
    expect(l.bubble).toBeNull()
    // A fresh install is never flat: the default theme has a soft fill (the phone draws the fill; doodles are web-only).
    expect(l.wallpaper?.colors).toEqual(DEFAULT_THEME.wallpaper?.colors)
    expect(lookFor(DEFAULT_THEME, "dark").colors).toEqual(base.dark)
  })

  it("a gradient preset sets the accent tokens, a vertical bubble gradient and the wallpaper, light and dark", () => {
    for (const scheme of ["light", "dark"] as const) {
      const t = themeTokens(ocean, scheme)
      const l = lookFor(ocean, scheme)
      expect(l.colors).toEqual({
        ...base[scheme],
        accent: t.accent,
        accentInk: t["accent-ink"],
        accentSoft: t["accent-soft"],
        selected: t.selected,
        mention: t.mention,
        bubbleMe: t["bubble-me"],
        bubbleMeInk: t["bubble-me-ink"],
        read: t["bubble-me-read"],
      })
      expect(l.bubble).toEqual({ colors: ["#0369a1", "#4f46e5"], start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 } })
      // 135°: top left to bottom right.
      expect(l.wallpaper?.start).toEqual({ x: 0, y: 0 })
      expect(l.wallpaper?.end).toEqual({ x: 1, y: 1 })
    }
    expect(lookFor(ocean, "light").wallpaper?.colors).toEqual(["#e0f2fe", "#e0e7ff"])
    // Dark darkens the wallpaper so light ink still reads on it.
    expect(lookFor(ocean, "dark").wallpaper?.colors).not.toEqual(["#e0f2fe", "#e0e7ff"])
  })

  it("a theme with its own paper (Clay) retints the chrome; others keep the base", () => {
    const clay = PRESETS.find((p) => p.name === "Clay")!
    const d = lookFor(clay, "dark").colors
    expect([d.bg, d.surface, d.ink, d.accent]).toEqual(["#262624", "#1f1e1d", "#f5f4ef", "#d97757"])
    expect(lookFor(ocean, "dark").colors.bg).toBe(base.dark.bg)
  })

  it("3-color bubbles keep all three colors, in order", () => {
    expect(lookFor(aurora, "light").bubble?.colors).toHaveLength(3)
    expect(lookFor(aurora, "light").bubble?.colors[0]).toBe(themeTokens(aurora, "light")["bubble-me"])
  })
})
