// Bar colors drawn from the theme: a glass tint of the wallpaper over the page, and whether a color is dark.
import type { Colors, Gradient } from "../palette.ts"

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0")

/** `a` moved toward `b` by `t` (0–1), as #rrggbb. */
export const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)]
  return `#${x.map((v, i) => hex2(v + (y[i]! - v) * t)).join("")}`
}

/** Dark enough for light text (WCAG relative luminance under 0.4). */
export const isDark = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.4
}

/** The bars' color: the page, tinted a little by the wallpaper's first color so the bar reads as glass over it. */
export const barColor = (colors: Colors, wallpaper: Gradient | null) =>
  wallpaper ? mix(colors.bg, wallpaper.colors[0], 0.18) : colors.surface
