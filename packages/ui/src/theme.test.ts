import { assert, describe, it } from "@effect/vitest"
import { Option } from "effect"
import {
  contrastRatio as contrast,
  DEFAULT_THEME,
  encodeTheme,
  gradientStops,
  NawahTheme,
  parseTheme,
  PRESETS,
  themeTokens,
  type Scheme,
} from "./theme.ts"

const BG = { light: "#ffffff", dark: "#0f1212" }
const SCHEMES: Scheme[] = ["light", "dark"]
const hexes = (css: string) => css.match(/#[0-9a-f]{6}/g) ?? []

const check = (t: NawahTheme, s: Scheme) => {
  const k = themeTokens(t, s)
  const at = `${t.name} ${s} ${t.accent}`
  assert.isAtLeast(contrast(k["accent-ink"], k.accent), 4.5, `${at}: ink on accent`)
  assert.isAtLeast(contrast(k.accent, BG[s]), 3, `${at}: accent on bg`)
  for (const c of hexes(k["bubble-me-bg"]))
    assert.isAtLeast(contrast(k["bubble-me-ink"], c), 4.5, `${at}: bubble ink on ${c}`)
  for (const c of hexes(k["bubble-me-bg"]))
    assert.isAtLeast(contrast(k["bubble-me-read"], c), 3, `${at}: read checks on ${c}`)
  if (t.wallpaper && s === "dark")
    for (const c of hexes(k.wallpaper)) assert.isAtLeast(contrast("#eef2f2", c), 7, `${at}: text on wallpaper ${c}`)
}

const seeded = () => {
  let x = 42
  return () => (x = (x * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32
}
const rhex = (r: () => number) =>
  "#" +
  Math.floor(r() * 2 ** 24)
    .toString(16)
    .padStart(6, "0")

describe("theme", () => {
  it("every preset passes contrast in both schemes", () => {
    assert.isAtLeast(PRESETS.length, 12)
    for (const p of PRESETS) for (const s of SCHEMES) check(p, s)
  })

  it("random custom themes pass contrast", () => {
    const r = seeded()
    for (let i = 0; i < 200; i++) {
      const bubble = r() < 0.6 ? Array.from({ length: 1 + Math.floor(r() * 4) }, () => rhex(r)) : undefined
      const wallpaper = r() < 0.5 ? { colors: [rhex(r), rhex(r)], rotation: 45 as const } : undefined
      const t: NawahTheme = {
        v: 1,
        name: "x",
        accent: rhex(r),
        ...(bubble && { bubble }),
        ...(wallpaper && { wallpaper }),
      }
      for (const s of SCHEMES) check(t, s)
    }
  })

  it("the default theme keeps today's tokens", () => {
    const l = themeTokens(DEFAULT_THEME, "light")
    const d = themeTokens(DEFAULT_THEME, "dark")
    assert.deepStrictEqual(
      [l.accent, l["accent-ink"], l["accent-soft"], l.selected, l.mention],
      ["#0f766e", "#ffffff", "#e3f2f0", "#dcedeb", "#0f766e"],
    )
    assert.deepStrictEqual(
      [d.accent, d["accent-ink"], d["accent-soft"], d.selected, d.mention],
      ["#2dd4bf", "#062723", "#123532", "#173a37", "#2dd4bf"],
    )
    assert.strictEqual(l["bubble-me"], l.accent)
    assert.deepStrictEqual([l["bubble-me-read"], d["bubble-me-read"]], ["#6ee7b7", "#0b3b8c"])
    assert.strictEqual(l.wallpaper, "none")
  })

  it("parseTheme round-trips and rejects bad input without throwing", () => {
    for (const p of PRESETS) assert.deepStrictEqual(Option.getOrNull(parseTheme(encodeTheme(p))), p)
    const lower = parseTheme(JSON.stringify({ v: 1, name: "n", accent: "#0F766E" }))
    assert.strictEqual(Option.getOrNull(lower)?.accent, "#0f766e")
    const bad = (o: object) => JSON.stringify({ v: 1, name: "n", accent: "#0f766e", ...o })
    for (const j of [
      bad({ accent: "#0f766" }),
      bad({ accent: "teal" }),
      bad({ bubble: ["#111111", "#222222", "#333333", "#444444", "#555555"] }),
      bad({ bubble: [] }),
      bad({ wallpaper: { colors: ["#111111"], rotation: 30 } }),
      bad({ v: 2 }),
      bad({ name: "" }),
      "not json",
      "",
    ])
      assert.isTrue(Option.isNone(parseTheme(j)), j)
  })

  it("dark wallpapers keep their hue instead of going grey", () => {
    for (const p of PRESETS.filter((t) => t.wallpaper)) {
      const hexes = themeTokens(p, "dark").wallpaper.match(/#[0-9a-f]{6}/g) ?? []
      assert.isAbove(hexes.length, 0)
      for (const h of hexes) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
        assert.isAtLeast(Math.max(r!, g!, b!) - Math.min(r!, g!, b!), 24, `${p.name} ${h}`)
      }
    }
  })

  it("gradientStops", () => {
    assert.deepStrictEqual(gradientStops(["#111111"], 0).colors, ["#111111", "#111111"])
    assert.deepStrictEqual(gradientStops(["#111111", "#222222"], 90), {
      colors: ["#111111", "#222222"],
      start: { x: 0, y: 0.5 },
      end: { x: 1, y: 0.5 },
    })
    assert.deepStrictEqual(gradientStops(["#111111", "#222222"], 180).end, { x: 0.5, y: 1 })
    const f = gradientStops(["#111111", "#222222", "#333333"], 0)
    assert.strictEqual(f.colors.length, 3)
    assert.deepStrictEqual(
      [f.start, f.end],
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    )
  })
})
