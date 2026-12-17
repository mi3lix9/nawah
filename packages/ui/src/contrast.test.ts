import { readFileSync } from "node:fs"
import { assert, describe, it } from "@effect/vitest"
import { colorFor, PEER_COLORS } from "./names.ts"
import { buttonClass } from "./primitives.ts"
import { nameColor, patternInk, PRESETS, strokeOver, themeTokens } from "./theme.ts"

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
/** WCAG 2 contrast ratio. */
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x! + 0.05) / (y! + 0.05)
}

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8")
const block = (selector: string) => {
  const body = css.slice(css.indexOf(selector)).split("}")[0]!
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]))
}
const light = block(":root {")
const dark = block(':root[data-theme="dark"] {')
const system = block(':root[data-theme="system"] {')

describe("contrast (WCAG AA 4.5:1 for text)", () => {
  it("warn button text: --warn-ink on --warn in both themes (E10)", () => {
    assert.include(buttonClass("warn"), "text-[var(--warn-ink)]")
    for (const [name, t] of [
      ["light", light],
      ["dark", dark],
      ["system dark", system],
    ] as const) {
      const r = contrast(t["warn-ink"]!, t["warn"]!)
      assert.isAtLeast(r, 4.5, `${name}: ${t["warn-ink"]} on ${t["warn"]} is ${r.toFixed(2)}`)
    }
  })

  it("--muted on --surface-2 in light (E11)", () => {
    const r = contrast(light["muted"]!, light["surface-2"]!)
    assert.isAtLeast(r, 4.5, `${light["muted"]} on ${light["surface-2"]} is ${r.toFixed(2)}`)
  })

  it("white avatar initials on every palette color (E11): Telegram's 7 peer colors, all used", () => {
    const palette = new Set(Array.from({ length: 400 }, (_, i) => colorFor(`seed ${i}`)))
    assert.deepStrictEqual([...palette].sort(), [...PEER_COLORS].sort())
    for (const c of palette)
      assert.isAtLeast(contrast("#ffffff", c), 4.5, `white on ${c} is ${contrast("#ffffff", c).toFixed(2)}`)
  })

  it("sender names in the peer colors read on others' bubbles in every preset's chrome", () => {
    for (const p of PRESETS)
      for (const s of ["light", "dark"] as const) {
        const under = themeTokens(p, s)["surface-2"] ?? (s === "light" ? light : dark)["surface-2"]!
        for (const c of PEER_COLORS) {
          const [l, d] = nameColor(c).slice("light-dark(".length, -1).split(", ")
          const ink = s === "light" ? l! : d!
          assert.isAtLeast(contrast(ink, under), 4.5, `${p.name} ${s}: ${c} → ${ink} on ${under}`)
        }
      }
  })

  it("themes with their own chrome: ink, muted and accent text read on their paper", () => {
    for (const p of PRESETS.filter((x) => x.light?.bg || x.dark?.bg))
      for (const s of ["light", "dark"] as const) {
        const k = themeTokens(p, s)
        const at = `${p.name} ${s}`
        for (const bg of [k.bg!, k.surface!, k["surface-2"]!]) {
          assert.isAtLeast(contrast(k.ink!, bg), 7, `${at}: ink on ${bg}`)
          assert.isAtLeast(contrast(k.muted!, bg), 4.5, `${at}: muted on ${bg}`)
        }
        assert.isAtLeast(contrast(k["accent-ink"], k.accent), 4.5, `${at}: accent ink`)
        assert.isAtLeast(contrast(k["bubble-me-ink"], k["bubble-me"]), 4.5, `${at}: my bubble`)
        assert.isAtLeast(contrast(k.ink!, k["surface-2"]!), 7, `${at}: others' bubble`)
      }
  })
})

describe("glass over the wallpaper (WCAG AA)", () => {
  const mixPct = (selector: string, fallback?: number) => {
    const body = css.slice(css.indexOf(selector)).split("}")[0]!
    const m = body.match(/--glass-mix:\s*(\d+)%/)
    return m ? Number(m[1]) / 100 : fallback!
  }
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  /** `top` at `alpha` over `under`, as a hex color. */
  const over = (top: string, alpha: number, under: string) =>
    "#" +
    rgb(top)
      .map((c, i) => Math.round(c * alpha + rgb(under)[i]! * (1 - alpha)))
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")
  const glass = { light: mixPct(":root {"), dark: mixPct(':root[data-theme="dark"] {') }
  const photo = mixPct(":root[data-wallpaper-photo] {")
  const page = { light, dark }

  it("text on glass reads over every preset's busiest pixel: a full-strength doodle on its fill", () => {
    for (const p of PRESETS.filter((x) => x.wallpaper))
      for (const s of ["light", "dark"] as const) {
        const k = themeTokens(p, s)
        // A theme's own paper and ink, else tokens.css.
        const [bg, ink, muted] = [k.bg ?? page[s]["bg"]!, k.ink ?? page[s]["ink"]!, k.muted ?? page[s]["muted"]!]
        const fill = k.wallpaper.match(/#[0-9a-f]{6}/g)!
        const doodle = patternInk(fill, s, 100)
        for (const c of fill) {
          const g = over(bg, glass[s], strokeOver(c, doodle))
          const at = `${p.name} ${s} on ${c}: glass ${g}`
          assert.isAtLeast(contrast(ink, g), 7, `${at} ink`)
          assert.isAtLeast(contrast(muted, g), 4.5, `${at} muted`)
        }
      }
  })

  it("over a photo the glass is more opaque, so even black or white under it reads", () => {
    assert.isAbove(photo, glass.light)
    for (const s of ["light", "dark"] as const)
      for (const under of ["#000000", "#ffffff"]) {
        const g = over(page[s]["bg"]!, photo, under)
        assert.isAtLeast(contrast(page[s]["muted"]!, g), 4.5, `${s} muted on glass over ${under}: ${g}`)
      }
  })
})
