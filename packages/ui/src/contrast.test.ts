import { readFileSync } from "node:fs"
import { assert, describe, it } from "@effect/vitest"
import { colorFor } from "./names.ts"
import { buttonClass } from "./primitives.ts"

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

  it("white avatar initials on every palette color (E11)", () => {
    const palette = new Set(Array.from({ length: 400 }, (_, i) => colorFor(`seed ${i}`)))
    assert.strictEqual(palette.size, 8)
    for (const c of palette)
      assert.isAtLeast(contrast("#ffffff", c), 4.5, `white on ${c} is ${contrast("#ffffff", c).toFixed(2)}`)
  })
})
