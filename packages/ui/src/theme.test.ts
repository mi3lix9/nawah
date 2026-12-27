import { assert, describe, it } from "@effect/vitest"
import { Option } from "effect"
import {
  contrastRatio as contrast,
  customTheme,
  DEFAULT_THEME,
  SERVER_THEME,
  startTheme,
  encodeTheme,
  gradientStops,
  nameColor,
  NawahTheme,
  parseTheme,
  PATTERN_IDS,
  patternInk,
  patternSvg,
  PRESETS,
  strokeOver,
  themeSurfaces,
  themeTokens,
  type Scheme,
  WALLPAPERS,
} from "./theme.ts"
import { palette } from "./tokens.ts"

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
  for (const c of hexes(k["bubble-me-bg"])) {
    assert.isAtLeast(contrast(k["bubble-me-read"], c), 3, `${at}: read checks on ${c}`)
    assert.isAtLeast(contrast(k["bubble-me-fill"], c), 3, `${at}: a solid control on ${c}`)
  }
  if (t.wallpaper && s === "dark")
    for (const c of hexes(k.wallpaper)) assert.isAtLeast(contrast("#eef2f2", c), 7, `${at}: text on wallpaper ${c}`)
}

/** Presets: under a doodle stroke at full intensity, the page ink still reads. (A custom light fill can be any
 *  color, so this holds for presets only; text on the wallpaper sits on opaque chips anyway.) */
const checkDoodles = (t: NawahTheme, s: Scheme) => {
  const k = themeTokens(t, s)
  const at = `${t.name} ${s}`
  if (t.wallpaper?.pattern) {
    const fill = hexes(k.wallpaper)
    const ink = patternInk(fill, s, 100)
    for (const c of fill) {
      const ratio = contrast(s === "light" ? "#111414" : "#eef2f2", strokeOver(c, ink))
      assert.isAtLeast(ratio, 4.5, `${at}: ink over doodles on ${c}`)
    }
  }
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
    for (const p of PRESETS)
      for (const s of SCHEMES) {
        check(p, s)
        checkDoodles(p, s)
      }
  })

  it("random custom themes pass contrast", () => {
    const r = seeded()
    for (let i = 0; i < 200; i++) {
      const bubble = r() < 0.6 ? Array.from({ length: 1 + Math.floor(r() * 4) }, () => rhex(r)) : undefined
      const wallpaper =
        r() < 0.5
          ? {
              colors: [rhex(r), rhex(r)],
              rotation: 45 as const,
              pattern: PATTERN_IDS[Math.floor(r() * PATTERN_IDS.length)]!,
              intensity: 100,
            }
          : undefined
      const t: NawahTheme = {
        v: 2,
        name: "x",
        accent: rhex(r),
        ...(bubble && { bubble }),
        ...(wallpaper && { wallpaper }),
      }
      for (const s of SCHEMES) check(t, s)
    }
  })

  it("my own colors on any ready theme: every word on them reads", () => {
    const r = seeded()
    for (const p of PRESETS)
      for (let i = 0; i < 8; i++) {
        const bubble = Array.from({ length: 1 + (i % 4) }, () => rhex(r))
        const wallpaper = { colors: [rhex(r), rhex(r)], rotation: 0 as const }
        const mine = customTheme(p, { ...p, accent: rhex(r), bubble, wallpaper })
        for (const s of SCHEMES) {
          const k = { ...palette[s], ...themeTokens(mine, s) }
          const on = themeSurfaces(mine, s)
          const reads = (ink: string, under: ReadonlyArray<string>) => {
            for (const c of under) assert.isAtLeast(contrast(ink, c), 4.5, `${p.name} ${s}: ${ink} on ${c}`)
          }
          reads(k.ink, [...on.page, ...on.pane, ...on.glass])
          reads(k["accent-text"], [...on.page, ...on.pane, k["accent-soft"]])
          reads(k["accent-ink"], [k.accent])
          reads(k["bubble-me-ink"], hexes(k["bubble-me-bg"]))
        }
      }
  })

  it("random pasted papers, light ones at night and dark ones by day: every text reads", () => {
    const r = seeded()
    const missing: Array<string> = []
    for (let i = 0; i < 400; i++) {
      const look = { bg: rhex(r), ink: rhex(r), ...(r() < 0.5 && { surface: rhex(r) }) }
      const t: NawahTheme = {
        v: 2,
        name: `paper ${i}`,
        accent: rhex(r),
        light: look,
        dark: look,
        ...(r() < 0.7 && { wallpaper: { colors: [rhex(r), rhex(r)], rotation: 45 as const } }),
      }
      for (const s of SCHEMES) {
        const k = { ...palette[s], ...themeTokens(t, s) }
        const on = themeSurfaces(t, s)
        const at = (name: string, ink: string, under: ReadonlyArray<string>) => {
          const worst = Math.min(...under.map((c) => contrast(ink, c)))
          if (worst < 4.5) missing.push(`${t.name} ${s}: ${name} ${ink} is ${worst.toFixed(2)}`)
        }
        const paper = [...on.page, ...on.pane, ...on.glass]
        at("ink", k.ink, paper)
        at("ink-2", k["ink-2"], paper)
        at("muted", k.muted, [...paper, ...on.field])
        at("accent-text", k["accent-text"], [...paper, k["accent-soft"], ...on.group])
        at("mention", k.mention, on.page)
        at("warn", k.warn, [...on.page, k["warn-soft"], ...on.pane])
        at("danger", k.danger, [...paper, k["danger-soft"], ...on.button])
        at("bot", k.bot, [k["bot-soft"]])
        at("accent-ink", k["accent-ink"], [k.accent])
        at("bubble-me-ink", k["bubble-me-ink"], hexes(k["bubble-me-bg"]))
      }
    }
    assert.deepStrictEqual(missing.slice(0, 8), [], `${missing.length} pairs under 4.5`)
  }, 30_000) // 800 themes: a second alone, over the default five on a busy machine

  it("the default is Classic, after Telegram: AA blue with white text, green bubble by day, Night's by night", () => {
    assert.strictEqual(DEFAULT_THEME.name, "Classic")
    const l = themeTokens(DEFAULT_THEME, "light")
    const d = themeTokens(DEFAULT_THEME, "dark")
    assert.deepStrictEqual(
      [l.accent, l["accent-ink"], l["accent-soft"], l.selected, l.mention],
      ["#2a77c5", "#ffffff", "#eaf1f9", "#d9e7f5", "#2364a5"],
    )
    assert.deepStrictEqual(
      [d.accent, d["accent-ink"], d["accent-soft"], d.selected, d.mention],
      ["#64b5ef", "#0c161d", "#1b2931", "#223643", "#64b5ef"],
    )
    assert.deepStrictEqual([l["bubble-me"], l["bubble-me-ink"]], ["#effdde", "#0f1212"])
    assert.deepStrictEqual([d["bubble-me"], d["bubble-me-ink"]], ["#2b5278", "#ffffff"])
    assert.deepStrictEqual([l["bubble-me-read"], d["bubble-me-read"]], ["#0b3b8c", "#6ee7b7"])
    // The app's chrome stays tokens.css (shadcn zinc).
    assert.isUndefined(l.bg)
    // Not flat any more: a soft fill and chat doodles.
    assert.include(l.wallpaper, "gradient")
    assert.include(l["wallpaper-pattern"], "data:image/svg+xml")
  })

  it("every preset but Mono has a fill and a pattern; no wallpaper means no pattern", () => {
    for (const p of PRESETS.filter((x) => x.name !== "Mono")) {
      assert.isDefined(p.wallpaper?.pattern, p.name)
      for (const s of SCHEMES) assert.match(themeTokens(p, s)["wallpaper-pattern"], /^url\("data:image\/svg\+xml,/)
    }
    assert.strictEqual(WALLPAPERS.length, PRESETS.length - 1)
    assert.deepStrictEqual(
      themeTokens(
        PRESETS.find((p) => p.name === "Mono")!,
        "light",
      ).wallpaper,
      "none",
    )
    const plain = themeTokens({ v: 2, name: "n", accent: "#0f766e" }, "light")
    assert.deepStrictEqual([plain.wallpaper, plain["wallpaper-pattern"]], ["none", "none"])
    const fillOnly = themeTokens(
      { v: 2, name: "n", accent: "#0f766e", wallpaper: { colors: ["#eeeeee"], rotation: 0 as const } },
      "light",
    )
    assert.strictEqual(fillOnly["wallpaper-pattern"], "none")
  })

  it("patterns: small, seamless-safe SVG; intensity raises opacity; dark is fainter", () => {
    for (const id of PATTERN_IDS) {
      const svg = patternSvg(id, "#123456", 0.2)
      assert.isBelow(svg.length, 8 * 1024, `${id} is ${svg.length} bytes`)
      assert.match(svg, /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg'/)
      assert.notInclude(svg, '"', "double quotes would break the CSS url()")
    }
    const [, lo] = patternInk(["#e0f2fe"], "light", 0)
    const [, hi] = patternInk(["#e0f2fe"], "light", 100)
    const [, dark] = patternInk(["#e0f2fe"], "dark", 100)
    assert.isBelow(lo, hi)
    assert.isBelow(dark, hi)
    const t = (intensity: number) => ({ ...DEFAULT_THEME, wallpaper: { ...DEFAULT_THEME.wallpaper!, intensity } })
    assert.notStrictEqual(
      themeTokens(t(10), "light")["wallpaper-pattern"],
      themeTokens(t(90), "light")["wallpaper-pattern"],
    )
  })

  it("v1 JSON migrates: a preset becomes today's preset, a Custom theme keeps its colors without doodles", () => {
    const sunset = PRESETS.find((p) => p.name === "Sunset")!
    const oldSunset = {
      v: 1,
      name: "Sunset",
      accent: "#c2410c",
      bubble: ["#c2410c", "#be185d"],
      wallpaper: { colors: ["#fff1e6", "#ffe4ef"], rotation: 180 },
    }
    assert.deepStrictEqual(Option.getOrNull(parseTheme(JSON.stringify(oldSunset))), sunset)
    // The old default still loads as Teal, kept as the last preset.
    assert.deepStrictEqual(
      Option.getOrNull(parseTheme(JSON.stringify({ v: 1, name: "Teal", accent: "#0f766e" }))),
      PRESETS.at(-1),
    )
    const custom = {
      v: 1,
      name: "Custom",
      accent: "#ff0000",
      wallpaper: { colors: ["#111111", "#222222"], rotation: 90 as const },
    }
    assert.deepStrictEqual(Option.getOrNull(parseTheme(JSON.stringify(custom))), { ...custom, v: 2 })
  })

  it("a scheme's own colors: parse, round-trip, win in their scheme; a bad one refuses the theme", () => {
    const mono = PRESETS.find((p) => p.name === "Mono")!
    assert.deepStrictEqual(Option.getOrNull(parseTheme(encodeTheme(mono))), mono)
    assert.strictEqual(themeTokens(mono, "dark").accent, "#ececec")
    assert.strictEqual(themeTokens(mono, "dark").bg, "#212121")
    // Only bg without ink: no chrome (half a palette would mix with tokens.css).
    assert.isUndefined(themeTokens({ v: 2, name: "n", accent: "#2a77c5", light: { bg: "#ffffff" } }, "light").bg)
    for (const light of [{ bg: "white", ink: "#000000" }, { accent: "#12345" }, { bubble: [] }])
      assert.isTrue(Option.isNone(parseTheme(JSON.stringify({ v: 2, name: "n", accent: "#2a77c5", light }))))
  })

  it("a saved theme from before this change (the old default Teal, v2) loads exactly as saved", () => {
    const old = {
      v: 2,
      name: "Teal",
      accent: "#0f766e",
      wallpaper: { colors: ["#d5efe9", "#e9f4dc"], rotation: 135, pattern: "chat", intensity: 50 },
    }
    assert.deepStrictEqual(Option.getOrNull(parseTheme(JSON.stringify(old))), old as NawahTheme)
  })

  it("customTheme: an edit becomes Custom, keeps the chrome, and drops only the scheme colors it overrides", () => {
    const clay = PRESETS.find((p) => p.name === "Clay")!
    const accent = customTheme(clay, { ...clay, accent: "#123456" })
    assert.strictEqual(accent.name, "Custom")
    // The edited accent shows in both schemes; Clay's night accent no longer hides it.
    assert.isUndefined(accent.dark?.accent)
    assert.strictEqual(themeTokens(accent, "dark").bg, "#262624")
    assert.deepStrictEqual(accent.dark?.bubble, ["#30302e"])
    const bubble = customTheme(clay, { ...clay, bubble: ["#ff0000"] })
    assert.isUndefined(bubble.light?.bubble)
    assert.strictEqual(bubble.dark?.accent, "#d97757")
    // Once its overrides are gone, an empty scheme is dropped.
    const classic = customTheme(DEFAULT_THEME, { ...DEFAULT_THEME, accent: "#123456", bubble: ["#ff0000"] })
    assert.isUndefined(classic.light)
    assert.deepStrictEqual(classic.dark, { fill: ["#17212b", "#0e1621"] })
    // Another wallpaper: Classic's own night fill would hide it, so it goes; a pattern change keeps it.
    const wall = customTheme(DEFAULT_THEME, { ...DEFAULT_THEME, wallpaper: { colors: ["#eeeeee"], rotation: 0 } })
    assert.deepStrictEqual(wall.dark, { accent: "#64b5ef", bubble: ["#2b5278"] })
    assert.notInclude(themeTokens(wall, "dark").wallpaper, "#17212b")
    const space = { ...DEFAULT_THEME.wallpaper!, pattern: "space" as const }
    assert.deepStrictEqual(customTheme(DEFAULT_THEME, { ...DEFAULT_THEME, wallpaper: space }).dark, DEFAULT_THEME.dark)
  })

  it("an unknown pattern falls back to the default pattern; a bad intensity is refused", () => {
    const withPattern = (pattern: unknown, intensity: unknown = 40) =>
      JSON.stringify({
        v: 2,
        name: "n",
        accent: "#0f766e",
        wallpaper: { colors: ["#eeeeee"], rotation: 0, pattern, intensity },
      })
    assert.strictEqual(Option.getOrNull(parseTheme(withPattern("space")))?.wallpaper?.pattern, "space")
    assert.strictEqual(Option.getOrNull(parseTheme(withPattern("disco-2099")))?.wallpaper?.pattern, "chat")
    for (const j of [withPattern(7), withPattern("chat", 101), withPattern("chat", -1), withPattern("chat", 12.5)])
      assert.isTrue(Option.isNone(parseTheme(j)), j)
  })

  it("parseTheme round-trips and rejects bad input without throwing", () => {
    for (const p of PRESETS) assert.deepStrictEqual(Option.getOrNull(parseTheme(encodeTheme(p))), p)
    const lower = parseTheme(JSON.stringify({ v: 2, name: "n", accent: "#0F766E" }))
    assert.strictEqual(Option.getOrNull(lower)?.accent, "#0f766e")
    const bad = (o: object) => JSON.stringify({ v: 2, name: "n", accent: "#0f766e", ...o })
    for (const j of [
      bad({ accent: "#0f766" }),
      bad({ accent: "teal" }),
      bad({ bubble: ["#111111", "#222222", "#333333", "#444444", "#555555"] }),
      bad({ bubble: [] }),
      bad({ wallpaper: { colors: ["#111111"], rotation: 30 } }),
      bad({ v: 3 }),
      bad({ name: "" }),
      "not json",
      "",
    ])
      assert.isTrue(Option.isNone(parseTheme(j)), j)
  })

  it("derived dark wallpapers keep their hue instead of going grey; a scheme's own fill is used as given", () => {
    const classic = themeTokens(DEFAULT_THEME, "dark").wallpaper
    assert.deepStrictEqual(classic.match(/#[0-9a-f]{6}/g), ["#17212b", "#0e1621"])
    for (const p of PRESETS.filter((t) => t.wallpaper && !t.dark?.fill)) {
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

describe("nameColor", () => {
  it("passes 4.5:1 on others' bubbles in both schemes, even for very light or very dark picks", () => {
    for (const c of ["#4f46e5", "#7c3aed", "#ea580c", "#16a34a", "#fde047", "#ffffff", "#000000", "#0f766e"]) {
      const [light, dark] = nameColor(c).slice("light-dark(".length, -1).split(", ")
      assert.isAtLeast(contrast(light!, "#f4f4f5"), 4.5, `${c} light`)
      assert.isAtLeast(contrast(dark!, "#262626"), 4.5, `${c} dark`)
    }
  })
  it("a readable color is kept as is; a value that isn't #rrggbb falls back to the text color", () => {
    assert.isTrue(nameColor("#0f766e").startsWith("light-dark(#0f766e,"))
    assert.strictEqual(nameColor("teal"), "inherit")
  })
})

describe("the theme someone starts with", () => {
  it("is Classic, in the server owner's accent when they set a valid one", () => {
    assert.strictEqual(startTheme(null), DEFAULT_THEME)
    assert.strictEqual(startTheme("red"), DEFAULT_THEME)
    const own = startTheme("#7c3aed")
    assert.strictEqual(own.name, SERVER_THEME)
    // Classic's own night accent gives way, so both schemes show the owner's.
    assert.strictEqual(themeTokens(own, "light").accent, "#7c3aed")
    assert.isUndefined(own.dark?.accent)
    assert.deepStrictEqual(own.wallpaper, DEFAULT_THEME.wallpaper)
  })
})
