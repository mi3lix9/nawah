import { readFileSync } from "node:fs"
import { assert, describe, it } from "@effect/vitest"
import { PEER_COLORS } from "./names.ts"
import {
  contrastRatio as contrast,
  DEFAULT_THEME,
  nameInk,
  type NawahTheme,
  PRESETS,
  type Scheme,
  themeColors,
  themeSurfaces,
  themeTokens,
} from "./theme.ts"
import {
  bounce,
  capped,
  darkVars,
  fadeMs,
  type LayoutSize,
  layoutTokens,
  palette,
  type Panes,
  round,
  size,
  smooth,
  snappy,
  space,
  type Spring,
  type,
} from "./tokens.ts"

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
/** The custom properties of the rule whose selector list has `selector`. */
const rule = (selector: string) => {
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) =>
    m[1]!
      .trim()
      .split(/,\s*(?![^()]*\))/)
      .includes(selector),
  )
  assert.isDefined(found, selector)
  return Object.fromEntries(
    [...found![2]!.matchAll(/--([a-z0-9_-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.replace(/\s+/g, " ").trim()]),
  )
}
const root = rule(":root")
const SCHEMES: ReadonlyArray<Scheme> = ["light", "dark"]
const px = (v: string) => (v.endsWith("rem") ? parseFloat(v) * 16 : parseFloat(v))

describe("tokens.ts and tokens.css say the same", () => {
  it("space, size, radius and type", () => {
    for (const [group, prefix] of [
      [space, "space-"],
      [size, ""],
      [round, "round-"],
      [type, "type-"],
    ] as const)
      for (const [name, value] of Object.entries(group))
        assert.strictEqual(px(root[`${prefix}${name.replace(".", "_")}`]!), value, `--${prefix}${name}`)
  })

  it("a capped text is its type until the reader's size passes its cap", () => {
    for (const [name, c] of Object.entries(capped)) {
      assert.strictEqual(root[`type-${name}`], `var(--type-${c.of})`)
      assert.isAtLeast(c.most, type[c.of])
    }
  })

  it("native's copy of the dark block", () => {
    // --glass-bg is its own: :root computes it from the light --bg.
    const { "--glass-bg": glass, ...copy } = darkVars
    assert.strictEqual(`--glass-bg: ${glass}`, `--glass-bg: ${root["glass-bg"]}`)
    for (const selector of [':root[data-theme="dark"]', ':root[data-theme="system"]'])
      assert.deepStrictEqual(
        copy,
        Object.fromEntries(Object.entries(rule(selector)).map(([k, v]) => [`--${k}`, v])),
        selector,
      )
  })

  it("the palette, light, dark and system dark", () => {
    for (const [name, value] of Object.entries(palette.light)) assert.strictEqual(root[name], value, `light --${name}`)
    for (const block of [rule(':root[data-theme="dark"]'), rule(':root[data-theme="system"]')])
      for (const [name, value] of Object.entries(palette.dark))
        assert.strictEqual({ ...root, ...block }[name], value, `dark --${name}`)
  })

  it("the sizes of every layout, on <html> and on native's root <div>", () => {
    const sizes: LayoutSize[] = ["short", "compact", "medium", "expanded", "large", "xlarge"]
    for (const at of sizes)
      for (const panes of [1, 2, 3] as Panes[])
        for (const el of [":root", "[data-wallpaper]"]) {
          const wide = panes > 1 ? rule(`${el}:is([data-panes="2"], [data-panes="3"])`) : {}
          const short = at === "short" ? rule(`${el}[data-size="short"]`) : {}
          const v = { ...root, ...wide, ...short }
          assert.deepStrictEqual(
            { row: px(v["row"]!), photo: px(v["photo"]!), bar: px(v["bar"]!), body: px(v["type-body"]!) },
            layoutTokens(at, panes),
            `${el} ${at} ${panes}`,
          )
        }
  })

  it("the first paint is the default theme", () => {
    const dark = { ...root, ...rule(':root[data-theme="dark"]') }
    for (const [s, first] of [
      ["light", root],
      ["dark", dark],
    ] as const) {
      const k = themeTokens(DEFAULT_THEME, s)
      for (const name of ["accent", "accent-ink", "accent-soft", "accent-text", "mention", "muted", "warn"] as const)
        assert.strictEqual(first[name], k[name], `${s} --${name}`)
      for (const name of ["danger", "control", "bubble", "bubble-ink", "field", "bubble-me", "bubble-me-ink"] as const)
        assert.strictEqual(first[name], k[name], `${s} --${name}`)
      assert.strictEqual(first["pane"], k.pane)
    }
  })
})

describe("springs", () => {
  /** Where a spring from 0 to 1 is after `ms`. */
  const at = ({ stiffness, damping }: Spring, ms: number) => {
    const [t, w] = [ms / 1000, Math.sqrt(stiffness)]
    const z = damping / (2 * w)
    if (z >= 0.9999) return 1 - Math.exp(-w * t) * (1 + w * t)
    const d = w * Math.sqrt(1 - z * z)
    return 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t))
  }
  const top = (s: Spring) => Math.max(...Array.from({ length: 1000 }, (_, ms) => at(s, ms)))

  it("the CSS curves follow them to within 0.3%", () => {
    for (const [name, s] of [
      ["snappy", snappy],
      ["smooth", smooth],
    ] as const) {
      const time = parseFloat(root[`spring-${name}-time`]!)
      const points = root[`spring-${name}`]!.replace(/^linear\(\s*|\s*\)$/g, "")
        .split(/,\s*/)
        .map((p, i, all) => {
          const [v, x] = p.split(" ").map(parseFloat)
          return [x === undefined ? (i === all.length - 1 ? 100 : 0) : x, v!] as const
        })
      for (let x = 0; x <= 100; x += 0.5) {
        const i = Math.max(
          1,
          points.findIndex((p) => p[0] >= x),
        )
        const [[x0, v0], [x1, v1]] = [points[i - 1]!, points[i]!]
        const drawn = v0 + ((v1 - v0) * (x - x0)) / (x1 - x0)
        assert.isAtMost(Math.abs(drawn - at(s, (x / 100) * time)), 0.003, `${name} at ${x}%`)
      }
    }
  })

  it("smooth never passes its end, snappy by under 1%, bounce clearly", () => {
    assert.isAtMost(top(smooth), 1.0001)
    assert.isBelow(top(snappy), 1.01)
    assert.isAbove(top(bounce), 1.05)
    assert.isBelow(top(bounce), 1.15)
  })

  it("--fade-time", () => assert.strictEqual(parseFloat(root["fade-time"]!), fadeMs))
})

describe("contrast on every surface (WCAG AA), every preset, both schemes", () => {
  const each = (f: (t: NawahTheme, s: Scheme, at: string) => void) => {
    for (const p of PRESETS) for (const s of SCHEMES) f(p, s, `${p.name} ${s}`)
  }
  const reads = (c: string, on: ReadonlyArray<string>, min: number, at: string) => {
    for (const bg of on) assert.isAtLeast(contrast(c, bg), min, `${at}: ${c} on ${bg}`)
  }

  it("the default theme draws the colors contrast.md measured", () => {
    const l = themeTokens(DEFAULT_THEME, "light")
    const d = themeTokens(DEFAULT_THEME, "dark")
    assert.deepStrictEqual(
      [l["accent-text"], l.mention, l.muted, l.warn, l.danger, l.control],
      ["#2364a5", "#2364a5", "#62626a", "#a64c08", "#b72020", "#8a8a8c"],
    )
    assert.deepStrictEqual(
      [d["accent-text"], d.mention, d.muted, d.warn, d.danger, d.control],
      [d.accent, d.accent, "#a1a1aa", "#f59e0b", "#f98080", "#6f6f75"],
    )
    // Glass over the darkest and lightest parts of the wallpaper: the colors axe was run on.
    assert.deepStrictEqual(themeSurfaces(DEFAULT_THEME, "light").glass[0], "#deefe6")
    assert.strictEqual(themeSurfaces(DEFAULT_THEME, "light").pane[0], "#e6f3ec")
  })

  it("--accent-text and --mention: 4.5:1", () =>
    each((t, s, at) => {
      const k = themeTokens(t, s)
      const on = themeSurfaces(t, s)
      const under = [...on.page, ...on.glass, ...on.pane, ...on.field, ...on.group, k["accent-soft"], k.selected]
      reads(k["accent-text"], under, 4.5, at)
      assert.strictEqual(k.mention, k["accent-text"])
    }))

  it("--muted, --warn, --danger: 4.5:1; --ink and --ink-2 too", () =>
    each((t, s, at) => {
      const k = themeColors(t, s)
      const on = themeSurfaces(t, s)
      reads(k.muted, [...on.page, ...on.glass, ...on.pane, ...on.field, k.selected], 4.5, `${at} muted`)
      reads(k.warn, [...on.page, ...on.pane, k["warn-soft"]], 4.5, `${at} warn`)
      reads(k.danger, [...on.page, ...on.glass, ...on.pane, ...on.button, k["danger-soft"]], 4.5, `${at} danger`)
      reads(k.ink, Object.values(on).flat(), 7, `${at} ink`)
      reads(k["ink-2"], Object.values(on).flat(), 4.5, `${at} ink-2`)
    }))

  it("--control: 3:1; --danger-fill-ink, --stage-ink on --stage: 4.5:1", () =>
    each((t, s, at) => {
      const k = themeColors(t, s)
      const on = themeSurfaces(t, s)
      reads(k.control, [k.bg, k.bubble, ...on.pane, on.group[0]!], 3, `${at} control`)
      reads(k["danger-fill-ink"], [k["danger-fill"]], 4.5, at)
      reads(k["stage-ink"], [k.stage], 4.5, at)
    }))

  it("--bubble: ink and senders' names", () =>
    each((t, s, at) => {
      const k = themeColors(t, s)
      reads(k["bubble-ink"], [k.bubble], 7, at)
      for (const c of PEER_COLORS) reads(nameInk(c, s)!, [k.bubble], 4.5, `${at} name`)
    }))

  it("any accent over any wallpaper", () => {
    let x = 7
    const rnd = () => (x = (x * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32
    const color = () =>
      `#${Math.floor(rnd() * 2 ** 24)
        .toString(16)
        .padStart(6, "0")}`
    for (let i = 0; i < 200; i++) {
      const t: NawahTheme = {
        v: 2,
        name: "x",
        accent: color(),
        wallpaper: { colors: [color(), color(), color()], rotation: 0 },
      }
      for (const s of SCHEMES) {
        const on = themeSurfaces(t, s)
        reads(themeTokens(t, s)["accent-text"], [...on.page, ...on.glass, ...on.pane, ...on.field], 4.5, s)
      }
    }
  })
})

describe("themeColors", () => {
  it("is hex only: native options can't read a CSS variable", () => {
    for (const p of PRESETS)
      for (const s of SCHEMES)
        for (const [name, v] of Object.entries(themeColors(p, s)))
          assert.match(v, /^#[0-9a-f]{6}$/, `${p.name} ${name}`)
  })
})
