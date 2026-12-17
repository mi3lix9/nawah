// One theme format for web (CSS variables) and mobile (RN). Pure TS + Schema: no DOM, no Effect UI.
// Modeled on Telegram's themeSettings: accent, message colors (1–4), fill wallpaper (1–4 + rotation).
import { Option, Schema, SchemaTransformation } from "effect"

const Hex = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/)).pipe(
  Schema.decodeTo(Schema.String, SchemaTransformation.toLowerCase()),
)
const Colors = Schema.Array(Hex).check(Schema.isMinLength(1), Schema.isMaxLength(4))

export const NawahTheme = Schema.Struct({
  v: Schema.Literal(1),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  accent: Hex,
  /** Colors of my bubbles: 1 solid, 2 vertical gradient, 3–4 freeform. Absent: the accent. */
  bubble: Schema.optionalKey(Colors),
  /** 1 solid, 2 linear at `rotation` (CSS angle: 0 = up, clockwise), 3–4 freeform. */
  wallpaper: Schema.optionalKey(
    Schema.Struct({ colors: Colors, rotation: Schema.Literals([0, 45, 90, 135, 180, 225, 270, 315]) }),
  ),
})
export type NawahTheme = typeof NawahTheme.Type

/** Per-device setting, not part of a theme. */
export const ThemeMode = Schema.Literals(["light", "dark", "system"])
export type ThemeMode = typeof ThemeMode.Type

export type Scheme = "light" | "dark"
export type TokenName =
  | "accent"
  | "accent-ink"
  | "accent-soft"
  | "selected"
  | "mention"
  | "bubble-me"
  | "bubble-me-ink"
  | "bubble-me-bg"
  | "bubble-me-read"
  | "wallpaper"

// ── color math ──────────────────────────────────────────────────────────────
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const hex = (c: number[]) => "#" + c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")
/** `t` of the way from a to b. */
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)]
  return hex(x.map((n, i) => n + (y[i]! - n) * t))
}
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map((n) => {
    const c = n / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
/** WCAG 2 contrast ratio. */
export const contrastRatio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x! + 0.05) / (y! + 0.05)
}

const WHITE = "#ffffff"
const BLACK = "#000000"
const BG = { light: "#ffffff", dark: "#0f1212" }
const DARK_INK = "#0f1212"

/** White or a dark tint of the accent, whichever reads better on it. */
const inkOn = (c: string) => {
  const dark = mix(c, BLACK, 0.88)
  return contrastRatio(WHITE, c) >= contrastRatio(dark, c) ? WHITE : dark
}

/** Step `c` toward `to` (4% at a time) until `ok` holds; `to` itself at worst. */
const push = (c: string, to: string, ok: (c: string) => boolean) => {
  for (let i = 0; i < 40 && !ok(c); i++) c = mix(c, to, 0.04)
  return c
}

/** The same hue, deep and calm: a pastel wallpaper color for dark mode (mixing toward black would go grey). */
const deepTint = (c: string) => {
  const [r, g, b] = rgb(c).map((n) => n / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d === 0) return BG.dark
  const h = (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  const [l, sat] = [0.14, 0.45]
  const k = (n: number) => (n + h / 30) % 12
  const f = (n: number) => l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return hex([f(0), f(8), f(4)].map((v) => v * 255))
}

// Teal is today's palette: kept exactly, derivation would drift by a few levels.
const TEAL = {
  light: { accent: "#0f766e", "accent-ink": WHITE, "accent-soft": "#e3f2f0", selected: "#dcedeb" },
  dark: { accent: "#2dd4bf", "accent-ink": "#062723", "accent-soft": "#123532", selected: "#173a37" },
}

const accentTokens = (accent: string, s: Scheme) => {
  if (accent === TEAL.light.accent) return TEAL[s]
  const ok = (c: string) => contrastRatio(c, BG[s]) >= 3 && contrastRatio(inkOn(c), c) >= 4.5
  const a = s === "light" ? push(accent, BLACK, ok) : push(accent, WHITE, ok)
  const [soft, sel] = s === "light" ? [0.1, 0.18] : [0.14, 0.22]
  return {
    accent: a,
    "accent-ink": inkOn(a),
    "accent-soft": mix(BG[s], a, soft),
    selected: mix(BG[s], a, sel),
  }
}

/** One ink that passes 4.5:1 on every bubble color; colors that can't are nudged away from it. */
const fitBubble = (colors: ReadonlyArray<string>) => {
  const worst = (ink: string) => Math.min(...colors.map((c) => contrastRatio(ink, c)))
  const ink = worst(WHITE) >= worst(DARK_INK) ? WHITE : DARK_INK
  const to = ink === WHITE ? BLACK : WHITE
  return { ink, colors: colors.map((c) => push(c, to, (x) => contrastRatio(ink, x) >= 4.5)) }
}

/** Read checks on my bubble: mint on a white-ink bubble, deep blue on a dark-ink one, pushed toward the ink
 *  until they pass 3:1 (icons, WCAG 1.4.11) on every bubble color. */
const readOn = (ink: string, colors: ReadonlyArray<string>) =>
  push(ink === WHITE ? "#6ee7b7" : "#0b3b8c", ink, (x) => colors.every((c) => contrastRatio(x, c) >= 3))

// ── gradients ───────────────────────────────────────────────────────────────
const FREEFORM_ROTATION = 135
const POINTS = [
  ["0% 0%", "100% 0%", "0% 100%"],
  ["0% 0%", "100% 0%", "50% 100%"],
] as const

/** CSS background for 1–4 colors. */
const fill = (colors: ReadonlyArray<string>, rotation: number) => {
  const [first] = colors
  if (colors.length === 1) return first!
  if (colors.length === 2) return `linear-gradient(${rotation}deg, ${colors[0]}, ${colors[1]})`
  // shortcut: freeform is a few blended radial layers over the last color, not a true mesh gradient.
  const at = colors.length === 3 ? POINTS[1] : POINTS[0]
  const layers = colors.slice(0, -1).map((c, i) => `radial-gradient(circle at ${at[i]}, ${c}, transparent 70%)`)
  return [...layers, colors[colors.length - 1]].join(", ")
}

const unit = (n: number) => Math.round(n * 1e4) / 1e4 + 0
/** Same gradient for expo-linear-gradient: unit-box start/end points. Freeform: a diagonal. */
export const gradientStops = (colors: ReadonlyArray<string>, rotation: number) => {
  const deg = colors.length > 2 ? FREEFORM_ROTATION : rotation
  const [dx, dy] = [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)]
  const k = 0.5 / Math.max(Math.abs(dx), Math.abs(dy))
  return {
    colors: colors.length === 1 ? [colors[0]!, colors[0]!] : [...colors],
    start: { x: unit(0.5 - dx * k), y: unit(0.5 - dy * k) },
    end: { x: unit(0.5 + dx * k), y: unit(0.5 + dy * k) },
  }
}

// ── tokens ──────────────────────────────────────────────────────────────────
/** CSS variable values (names without `--`) a theme sets. Always all of them. */
export const themeTokens = (t: NawahTheme, s: Scheme): Record<TokenName, string> => {
  const a = accentTokens(t.accent, s)
  const b = t.bubble ? fitBubble(t.bubble) : { ink: a["accent-ink"], colors: [a.accent] }
  const wall = t.wallpaper
    ? fill(
        s === "light"
          ? t.wallpaper.colors
          : t.wallpaper.colors.map((c) => push(deepTint(c), BLACK, (x) => contrastRatio("#eef2f2", x) >= 7)),
        t.wallpaper.rotation,
      )
    : "none"
  return {
    ...a,
    mention: a.accent,
    "bubble-me": b.colors[0]!,
    "bubble-me-ink": b.ink,
    // 2 colors: vertical (top to bottom)
    "bubble-me-bg": fill(b.colors, 180),
    "bubble-me-read": readOn(b.ink, b.colors),
    wallpaper: wall,
  }
}

// ── presets ─────────────────────────────────────────────────────────────────
const solid = (name: string, accent: string): NawahTheme => ({ v: 1, name, accent })
const wp = (colors: string[], rotation: 0 | 45 | 90 | 135 | 180 | 225 | 270 | 315) => ({ colors, rotation })

export const PRESETS: ReadonlyArray<NawahTheme> = [
  solid("Teal", "#0f766e"),
  solid("Blue", "#2563eb"),
  solid("Indigo", "#4f46e5"),
  solid("Violet", "#7c3aed"),
  solid("Rose", "#e11d48"),
  solid("Orange", "#c2410c"),
  solid("Green", "#15803d"),
  solid("Slate", "#475569"),
  {
    v: 1,
    name: "Sunset",
    accent: "#c2410c",
    bubble: ["#c2410c", "#be185d"],
    wallpaper: wp(["#fff1e6", "#ffe4ef"], 180),
  },
  {
    v: 1,
    name: "Ocean",
    accent: "#0369a1",
    bubble: ["#0369a1", "#4f46e5"],
    wallpaper: wp(["#e0f2fe", "#e0e7ff"], 135),
  },
  {
    v: 1,
    name: "Aurora",
    accent: "#0f766e",
    bubble: ["#0f766e", "#0369a1", "#6d28d9"],
    wallpaper: wp(["#d1fae5", "#dbeafe", "#ede9fe"], 0),
  },
  {
    v: 1,
    name: "Peach",
    accent: "#c2410c",
    bubble: ["#fdba74", "#fda4af", "#f0abfc", "#fde68a"],
    wallpaper: wp(["#fff7ed", "#fff1f2", "#fdf4ff", "#fefce8"], 0),
  },
]
export const DEFAULT_THEME: NawahTheme = PRESETS[0]!

// ── JSON in/out ─────────────────────────────────────────────────────────────
const ThemeJson = Schema.fromJsonString(NawahTheme)
/** Never throws: bad JSON or a bad shape is `None`. */
export const parseTheme = (json: string): Option.Option<NawahTheme> => Schema.decodeUnknownOption(ThemeJson)(json)
export const encodeTheme = (t: NawahTheme): string => JSON.stringify(t, null, 2)
