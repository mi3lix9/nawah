// One theme format for web (CSS variables) and mobile (RN). Pure TS + Schema: no DOM, no Effect UI.
// Modeled on Telegram's themeSettings: accent, message colors (1–4), fill wallpaper (1–4 + rotation) with a doodle
// pattern over it. v2 added the pattern; v1 JSON still parses (see `migrate`).
import { Option, Schema, SchemaTransformation } from "effect"
import { palette, type PaletteColor } from "./tokens.ts"
import { DEFAULT_PATTERN, isPatternId, PATTERN_IDS, PATTERN_TILE, type PatternId, patternUrl } from "./wallpaper.ts"

export { PATTERN_IDS, PATTERN_TILE, type PatternId, patternSvg } from "./wallpaper.ts"

const Hex = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/)).pipe(
  Schema.decodeTo(Schema.String, SchemaTransformation.toLowerCase()),
)
const Colors = Schema.Array(Hex).check(Schema.isMinLength(1), Schema.isMaxLength(4))

const Rotation = Schema.Literals([0, 45, 90, 135, 180, 225, 270, 315])
const Intensity = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))
const fields = {
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  accent: Hex,
  /** Colors of my bubbles: 1 solid, 2 vertical gradient, 3–4 freeform. Absent: the accent. */
  bubble: Schema.optionalKey(Colors),
}

/** One scheme's own colors, all optional: they win over `accent`/`bubble` in that scheme, and `bg` + `ink` (with
 *  `surface`, default `bg`) retint the app's chrome too. Optional keys of v2, so older apps simply ignore them. */
export const SchemeLook = Schema.Struct({
  accent: Schema.optionalKey(Hex),
  bubble: Schema.optionalKey(Colors),
  bg: Schema.optionalKey(Hex),
  surface: Schema.optionalKey(Hex),
  ink: Schema.optionalKey(Hex),
  /** The wallpaper's fill in this scheme, instead of the derived one (dark: the light fill's hues, deepened). */
  fill: Schema.optionalKey(Colors),
})
export type SchemeLook = typeof SchemeLook.Type
const looks = { light: Schema.optionalKey(SchemeLook), dark: Schema.optionalKey(SchemeLook) }

export const Wallpaper = Schema.Struct({
  colors: Colors,
  rotation: Rotation,
  pattern: Schema.optionalKey(Schema.Literals(PATTERN_IDS)),
  intensity: Schema.optionalKey(Intensity),
})
export type Wallpaper = typeof Wallpaper.Type

export const NawahTheme = Schema.Struct({
  v: Schema.Literal(2),
  ...fields,
  ...looks,
  /** Absent: the plain page color. Fill: 1 solid, 2 linear at `rotation` (CSS angle: 0 = up, clockwise), 3–4
   *  freeform. `pattern`: built-in doodles drawn over the fill (absent: none), at `intensity` 0–100 (default 50).
   *  A photo is per device and never in the JSON. */
  wallpaper: Schema.optionalKey(Wallpaper),
})
export type NawahTheme = typeof NawahTheme.Type
export const DEFAULT_INTENSITY = 50

/** Per-device setting, not part of a theme. */
export const ThemeMode = Schema.Literals(["light", "dark", "system"])
export type ThemeMode = typeof ThemeMode.Type

export type Scheme = "light" | "dark"
export type TokenName =
  | "accent"
  | "accent-ink"
  | "accent-soft"
  | "accent-text"
  | "selected"
  | "muted"
  | "warn"
  | "danger"
  | "control"
  | "field"
  | "bubble"
  | "bubble-ink"
  | "pane"
  | "mention"
  | "bubble-me"
  | "bubble-me-ink"
  | "bubble-me-bg"
  | "bubble-me-read"
  | "bubble-me-fill"
  | "bubble-me-fill-ink"
  | "wallpaper"
  | "wallpaper-pattern"
  | "wallpaper-dim"
/** The app's chrome: set only by a theme whose scheme has `bg` and `ink`; otherwise tokens.css draws it (`muted` is
 *  always set: it also has to read over the wallpaper). */
export const CHROME_TOKENS = [
  "bg",
  "surface",
  "surface-2",
  "hover",
  "rule",
  "rule-strong",
  "ink",
  "ink-2",
  "muted",
] as const
export type ChromeToken = (typeof CHROME_TOKENS)[number]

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

/** The first shade of `c` toward `to`, in steps of 4% of the whole way, that has `min`:1 on every one of `on`. */
const readable = (c: string, to: string, on: ReadonlyArray<string>, min: number) => {
  for (let i = 0; i < 25; i++) {
    const shade = mix(c, to, i * 0.04)
    if (on.every((bg) => contrastRatio(shade, bg) >= min)) return shade
  }
  return to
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

/** The accent as used: pushed (darker in light, lighter in dark) until it shows on `bg` and its ink reads on it. */
const accentTokens = (accent: string, s: Scheme, bg: string) => {
  const ok = (c: string) => contrastRatio(c, bg) >= 3 && contrastRatio(inkOn(c), c) >= 4.5
  const b = push(accent, s === "light" ? BLACK : WHITE, ok)
  const [soft, sel] = s === "light" ? [0.1, 0.18] : [0.14, 0.22]
  return {
    accent: b,
    "accent-ink": inkOn(b),
    "accent-soft": mix(bg, b, soft),
    selected: mix(bg, b, sel),
  }
}

/** Chrome from a scheme's paper and ink, spaced like shadcn's zinc scale (bg → ink): surface-2 ≈ 4.5%, rule 11%,
 *  rule-strong 17%, ink-2 78%; muted starts at 62% and darkens until it reads 4.5:1 on surface-2. */
const chromeTokens = (l: SchemeLook): Partial<Record<ChromeToken, string>> => {
  if (!l.bg || !l.ink) return {}
  const [bg, ink] = [l.bg, l.ink]
  const surface2 = mix(bg, ink, 0.045)
  return {
    bg,
    surface: l.surface ?? bg,
    "surface-2": surface2,
    hover: surface2,
    rule: mix(bg, ink, 0.11),
    "rule-strong": mix(bg, ink, 0.17),
    ink,
    "ink-2": mix(bg, ink, 0.78),
    muted: push(mix(bg, ink, 0.62), ink, (x) => contrastRatio(x, surface2) >= 4.5),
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

/** A solid control in my bubble (play, a poll's bar): the accent where it shows on every bubble color (3:1), else the
 *  bubble's own ink, with the bubble's color on it. */
const fillOn = (accent: string, accentInk: string, b: { ink: string; colors: ReadonlyArray<string> }) =>
  b.colors.every((c) => contrastRatio(accent, c) >= 3)
    ? { "bubble-me-fill": accent, "bubble-me-fill-ink": accentInk }
    : { "bubble-me-fill": b.ink, "bubble-me-fill-ink": b.colors[0]! }

/**
 * A sender's name color on others' bubbles (--surface-2), as CSS: their own color, pushed toward black
 * (light) or white (dark) until it passes 4.5:1 there. `light-dark()` follows the root color-scheme.
 * Checked against the darkest light and lightest dark surface-2 any preset draws (Clay's, with a little room).
 */
export const nameColor = (c: string) =>
  /^#[0-9a-f]{6}$/i.test(c) ? `light-dark(${nameInk(c, "light")}, ${nameInk(c, "dark")})` : "inherit"

/** `nameColor` for one scheme, as a hex (the phone app has no `light-dark()`); null for a color that isn't hex. */
export const nameInk = (c: string, s: Scheme) =>
  !/^#[0-9a-f]{6}$/i.test(c)
    ? null
    : s === "light"
      ? push(c, BLACK, (x) => contrastRatio(x, "#ececec") >= 4.5)
      : push(c, WHITE, (x) => contrastRatio(x, "#333333") >= 4.5)

// ── surfaces ────────────────────────────────────────────────────────────────
/** How opaque tokens.css draws `--glass-bg` (`--glass-mix`) and `--pane` (`--pane-mix`). */
const GLASS = { light: 0.76, dark: 0.66 }
const PANE = { light: 0.82, dark: 0.8 }
/** The glass's own `saturate(1.6)`, on the color behind it (the CSS filter's matrix). */
const saturated = (c: string) => {
  const p = rgb(c)
  const grey = 0.213 * p[0]! + 0.715 * p[1]! + 0.072 * p[2]!
  return hex(p.map((n) => Math.min(255, Math.max(0, grey + 1.6 * (n - grey)))))
}

/** What text, icons and control lines sit on in a scheme, as solid colors: what a person sees through the glass over the
 *  darkest and the lightest part of the wallpaper is one color each. Doodles are left out: the blur evens them out. */
export interface Surfaces {
  /** Paper, cards, rows and others' bubbles. */
  readonly page: ReadonlyArray<string>
  /** A floating capsule over the wallpaper. */
  readonly glass: ReadonlyArray<string>
  /** The list or the side pane over the wallpaper. */
  readonly pane: ReadonlyArray<string>
  /** `--field`, 6% ink, or the search pill, 7%, on a pane: the darker of the two. */
  readonly field: ReadonlyArray<string>
  /** A group of rows, 4.5% ink, on paper and on a pane. */
  readonly group: ReadonlyArray<string>
  /** A plain button, 8% ink, on paper, a bubble and glass. */
  readonly button: ReadonlyArray<string>
}
const surfacesOf = (
  s: Scheme,
  paper: { readonly bg: string; readonly surface: string; readonly surface2: string; readonly ink: string },
  bubble: string,
  paneTint: string,
  wall: ReadonlyArray<string>,
): Surfaces => {
  const { bg, ink } = paper
  const seen = wall.map(saturated).sort((a, b) => lum(a) - lum(b))
  const ends = seen.length > 0 ? [seen[0]!, seen.at(-1)!] : [bg]
  const glass = ends.map((c) => mix(c, bg, GLASS[s]))
  const pane = ends.map((c) => mix(c, paneTint, PANE[s]))
  return {
    page: [bg, paper.surface, paper.surface2, bubble],
    glass,
    pane,
    field: pane.map((c) => mix(c, ink, 0.07)),
    group: [bg, ...pane].map((c) => mix(c, ink, 0.045)),
    button: [bg, bubble, ...glass].map((c) => mix(c, ink, 0.08)),
  }
}

/** Others' bubbles. By day the theme's paper; by night its wallpaper's first color a fifth lighter (Classic: Telegram
 *  Night's #1c2733), and never lighter than sender names and gray text can take. No wallpaper to stand out from: grey. */
const bubbleOf = (s: Scheme, bg: string, surface2: string, wall: ReadonlyArray<string>) => {
  if (wall.length === 0) return surface2
  if (s === "light") return bg
  const lifted = hex(rgb(wall[0]!).map((n) => Math.min(255, n * 1.196)))
  return push(lifted, BLACK, (c) => lum(c) <= lum("#333333"))
}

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
/** Which scheme's text a paper takes: a pasted theme can have light paper at night. */
const toneOf = (bg: string): Scheme => (contrastRatio(BLACK, bg) >= contrastRatio(WHITE, bg) ? "light" : "dark")

/** The scheme whose colors a theme's own paper asks for in `s`: `s` itself unless the paper is the other kind. What
 *  follows `color-scheme` (names' `light-dark()`, scrollbars) should follow this. */
export const paperScheme = (t: NawahTheme, s: Scheme): Scheme => {
  const { bg, ink } = t[s] ?? {}
  return bg && ink ? toneOf(bg) : s
}

/** A theme's papers and what lies on them, in one scheme. */
const papers = (t: NawahTheme, s: Scheme, look: SchemeLook, wall: ReadonlyArray<string>) => {
  const tone = paperScheme(t, s)
  const chrome = chromeTokens(look)
  const base = palette[tone]
  const a = accentTokens(look.accent ?? t.accent, tone, chrome.bg ?? BG[tone])
  const bg = chrome.bg ?? base.bg
  const surface2 = chrome["surface-2"] ?? base["surface-2"]
  const bubble = bubbleOf(tone, bg, surface2, wall)
  // By night a pane takes the wallpaper's last color, which is dark there; light paper keeps its own.
  const paneTint = s === "dark" && tone === "dark" && wall.length > 0 ? wall.at(-1)! : bg
  const surface = chrome.surface ?? base.surface
  const on = surfacesOf(s, { bg, surface, surface2, ink: chrome.ink ?? base.ink }, bubble, paneTint, wall)
  return { tone, chrome, base, a, bg, bubble, paneTint, on }
}

/** Everything a theme decides in one scheme, before it is written as CSS. */
const resolve = (t: NawahTheme, s: Scheme) => {
  const wall = t.wallpaper ? wallColors(t.wallpaper.colors, s, t[s]?.fill) : []
  let look = t[s] ?? {}
  let p = papers(t, s, look, wall)
  const [to, away] = p.tone === "light" ? [BLACK, WHITE] : [WHITE, BLACK]
  // A middling paper, or a card of the other kind, has no text color that reads everywhere: it moves out of the middle.
  const reads = () =>
    [...Object.values(p.on).flat(), p.a["accent-soft"], p.a.selected].every((c) => contrastRatio(to, c) >= 4.5)
  for (let i = 0; i < 25 && look.bg && look.ink && !reads(); i++) {
    const surface = look.surface && contrastRatio(to, look.surface) < 7 ? mix(look.surface, away, 0.2) : look.surface
    look = {
      ...look,
      bg: mix(look.bg, away, 0.08),
      ink: readable(look.ink, to, [look.bg], 4.5),
      ...(surface && { surface }),
    }
    p = papers(t, s, look, wall)
  }
  const { tone, chrome, base, a, bg, bubble, paneTint, on } = p
  const ink = chrome.ink ?? base.ink
  const text = (c: string, under: ReadonlyArray<string>) => readable(c, to, under, 4.5)
  const paper = [...on.page, ...on.glass, ...on.pane]
  return {
    // The other scheme's whole palette with it: its amber, red and grey are made for this paper.
    chrome: {
      ...(tone !== s && base),
      ...chrome,
      ...(chrome.ink && { ink: text(ink, paper), "ink-2": text(chrome["ink-2"]!, paper) }),
    },
    a,
    wall,
    bubble,
    paneTint,
    on,
    ink: {
      "accent-text": text(a.accent, [...paper, a["accent-soft"], a.selected, ...on.field, ...on.group]),
      muted: text(chrome.muted ?? base.muted, [...paper, a.selected, ...on.field]),
      warn: text(base.warn, [...on.page, base["warn-soft"], ...on.pane]),
      danger: text(base.danger, [...paper, base["danger-soft"], ...on.button]),
      control: readable(base.control, to, [bg, bubble, ...on.pane, mix(bg, ink, 0.045)], 3),
    },
  }
}

/** The surfaces a theme draws text on (for contrast checks). */
export const themeSurfaces = (t: NawahTheme, s: Scheme): Surfaces => resolve(t, s).on

/** CSS variable values (names without `--`) a theme sets: always every `TokenName`, and the chrome only when the
 *  theme's scheme carries it. Set inline on the root, so native's pushed screens inherit them too: `field`,
 *  `bubble-ink` and `pane` are here for that, since a `var()` inside `:root` is resolved there, before the theme. */
export const themeTokens = (
  t: NawahTheme,
  s: Scheme,
): Record<TokenName, string> & Partial<Record<PaletteColor, string>> => {
  const { chrome, a, wall, bubble: others, paneTint, ink } = resolve(t, s)
  const bubble = t[s]?.bubble ?? t.bubble
  const b = bubble ? fitBubble(bubble) : { ink: a["accent-ink"], colors: [a.accent] }
  return {
    ...chrome,
    ...a,
    ...ink,
    mention: ink["accent-text"],
    field: "color-mix(in srgb, var(--ink) 6%, transparent)",
    bubble: others,
    "bubble-ink": "var(--ink)",
    pane: `color-mix(in srgb, ${paneTint} var(--pane-mix, ${PANE[s] * 100}%), transparent)`,
    "bubble-me": b.colors[0]!,
    "bubble-me-ink": b.ink,
    // 2 colors: vertical (top to bottom)
    "bubble-me-bg": fill(b.colors, 180),
    "bubble-me-read": readOn(b.ink, b.colors),
    ...fillOn(a.accent, a["accent-ink"], b),
    wallpaper: t.wallpaper ? fill(wall, t.wallpaper.rotation) : "none",
    "wallpaper-pattern": t.wallpaper?.pattern
      ? patternUrl(t.wallpaper.pattern, ...patternInk(wall, s, t.wallpaper.intensity ?? DEFAULT_INTENSITY))
      : "none",
    // Over a photo only: dark mode dims it so the chat stays calm (WhatsApp's dimming, fixed).
    "wallpaper-dim": s === "dark" ? "rgb(0 0 0 / 0.4)" : "rgb(0 0 0 / 0)",
  }
}

type ThemeColor =
  | PaletteColor
  | "accent"
  | "accent-ink"
  | "accent-soft"
  | "accent-text"
  | "selected"
  | "mention"
  | "bubble"
  | "bubble-ink"
  | "bubble-me"
  | "bubble-me-ink"
  | "bubble-me-read"
/** The colors as hex, for native options and canvas, which can't read a CSS variable. */
export const themeColors = (t: NawahTheme, s: Scheme): Record<ThemeColor, string> => {
  const {
    field: _field,
    pane: _pane,
    wallpaper: _wallpaper,
    "wallpaper-pattern": _pattern,
    "wallpaper-dim": _dim,
    "bubble-me-bg": _bg,
    ...solid
  } = themeTokens(t, s)
  const all = { ...palette[s], ...solid }
  return { ...all, "bubble-ink": all.ink }
}

/** The CSS `background` of a chat: photo (dimmed in dark) over doodles over the fill, else the page color.
 *  `tile` scales the doodles (smaller in thumbnails). The web's `.chat-wallpaper` class draws the same layers. */
export const wallpaperBackground = (
  tk: Record<TokenName, string>,
  image: string | null = null,
  tile: number = PATTERN_TILE,
) =>
  [
    image &&
      `linear-gradient(${tk["wallpaper-dim"]}, ${tk["wallpaper-dim"]}), url("${image}") center / cover no-repeat`,
    tk["wallpaper-pattern"] !== "none" && `${tk["wallpaper-pattern"]} 0 0 / ${tile}px ${tile}px repeat`,
    tk.wallpaper === "none" ? "var(--bg)" : tk.wallpaper,
  ]
    .filter(Boolean)
    .join(", ")

/** The fill as drawn: light as given; dark the same hues, deep and calm (or the scheme's own fill), darkened until
 *  light ink reads 7:1 on them. */
const wallColors = (colors: ReadonlyArray<string>, s: Scheme, own?: ReadonlyArray<string>) => {
  if (s === "light") return own ?? colors
  const calm = (c: string) => push(c, BLACK, (x) => contrastRatio("#eef2f2", x) >= 7)
  return own ? own.map(calm) : colors.map((c) => calm(deepTint(c)))
}

/** Doodle stroke color and opacity. Light: a dark shade of the fill's first color; dark: a pale tint of it, fainter
 *  (dark mode dims the doodles, as WhatsApp does). Intensity 0 still leaves a trace; 100 stays a backdrop. */
export const patternInk = (colors: ReadonlyArray<string>, s: Scheme, intensity: number): [string, number] => {
  const k = Math.max(0, Math.min(100, intensity)) / 100
  return s === "light"
    ? [mix(colors[0]!, "#0f1212", 0.7), Math.round((0.04 + 0.22 * k) * 1000) / 1000]
    : [mix(colors[0]!, WHITE, 0.75), Math.round((0.03 + 0.15 * k) * 1000) / 1000]
}
/** What a doodle stroke at full strength does to the fill color under it (for contrast checks). */
export const strokeOver = (under: string, ink: [string, number]) => mix(under, ink[0], ink[1])

// ── presets ─────────────────────────────────────────────────────────────────
type Rot = typeof Rotation.Type
/** Every preset but Mono has a soft fill and doodles, so a fresh install is never a flat, empty chat. */
const preset = (
  name: string,
  accent: string,
  wall: [colors: string[], rotation: Rot, pattern: PatternId, intensity?: number] | null,
  more: { bubble?: string[]; light?: SchemeLook; dark?: SchemeLook } = {},
): NawahTheme => ({
  v: 2,
  name,
  accent,
  ...(more.bubble && { bubble: more.bubble }),
  ...(more.light && { light: more.light }),
  ...(more.dark && { dark: more.dark }),
  ...(wall && {
    wallpaper: { colors: wall[0], rotation: wall[1], pattern: wall[2], intensity: wall[3] ?? DEFAULT_INTENSITY },
  }),
})

// Colors after Telegram's (Web A / Desktop): its accent swatches, darkened just enough for white text (AA 4.5:1),
// and its chat background gradients. Mono is after ChatGPT's monochrome, Clay after Claude's warm paper.
export const PRESETS: ReadonlyArray<NawahTheme> = [
  // Telegram's default: blue #3390ec (→ #2a77c5 for white text); its green-gold gradient (#dbddbb #6ba587 #d5d88d
  // #88b884) lifted 20% toward white so glass text keeps 4.5:1 over the doodles; the light green "own message" bubble
  // by day, and by night Telegram Night's #2b5278 bubble and #17212b/#0e1621 background with a bright link blue.
  preset("Classic", "#2a77c5", [["#e2e4c9", "#89b79f", "#dde0a4", "#a0c69d"], 0, "chat"], {
    light: { bubble: ["#effdde"] },
    dark: { accent: "#64b5ef", bubble: ["#2b5278"], fill: ["#17212b", "#0e1621"] },
  }),
  preset("Blue", "#2a77c5", [["#b0cdeb", "#9fb0ea", "#bbead5", "#b2e3dd"], 0, "tech"]),
  preset("Violet", "#7768c9", [["#d9d4f7", "#ecdcf7", "#cfe0f7", "#e6e1fb"], 0, "space"]),
  preset("Green", "#3f843e", [["#d8edc4", "#b9dcb0", "#e8f0c8"], 0, "nature"]),
  preset("Cyan", "#00819a", [["#c6ecef", "#b4e0e8", "#dff5f2"], 0, "nature"]),
  preset("Orange", "#b15f26", [["#fde2c3", "#f9cfa9", "#fff0d1"], 0, "shapes"]),
  preset("Rose", "#c44c75", [["#fbd3e0", "#f6c2d4", "#fde6ec"], 0, "chat"]),
  preset("Slate", "#707579", [["#dfe3e8", "#e9ecef"], 135, "tech"]),
  // ChatGPT-like: white and near-black, a grey bubble for mine, no wallpaper.
  preset("Mono", "#0d0d0d", null, {
    light: { bg: "#ffffff", surface: "#f9f9f9", ink: "#0d0d0d", accent: "#0d0d0d", bubble: ["#ececec"] },
    dark: { bg: "#212121", surface: "#171717", ink: "#ececec", accent: "#ececec", bubble: ["#303030"] },
  }),
  // Claude-like: cream paper, warm ink, terracotta (#c96442 → #b5593b for white text; #d97757 by night).
  preset("Clay", "#b5593b", [["#f4efe4", "#efe8d9"], 135, "shapes", 35], {
    light: { bg: "#faf9f5", surface: "#f5f4ed", ink: "#141413", bubble: ["#f0eee6"] },
    dark: {
      bg: "#262624",
      surface: "#1f1e1d",
      ink: "#f5f4ef",
      accent: "#d97757",
      bubble: ["#30302e"],
      fill: ["#2c2a26", "#24231f"],
    },
  }),
  preset("Sunset", "#c2410c", [["#fff1e6", "#ffe4ef"], 180, "chat"], { bubble: ["#c2410c", "#be185d"] }),
  preset("Ocean", "#0369a1", [["#e0f2fe", "#e0e7ff"], 135, "nature"], { bubble: ["#0369a1", "#4f46e5"] }),
  preset("Aurora", "#0f766e", [["#d1fae5", "#dbeafe", "#ede9fe"], 0, "space"], {
    bubble: ["#0f766e", "#0369a1", "#6d28d9"],
  }),
  preset("Peach", "#c2410c", [["#fff7ed", "#fff1f2", "#fdf4ff", "#fefce8"], 0, "shapes"], {
    bubble: ["#fdba74", "#fda4af", "#f0abfc", "#fde68a"],
  }),
  // The old default, so a saved "Teal" still shows as chosen.
  preset("Teal", "#0f766e", [["#d5efe9", "#e9f4dc"], 135, "chat"]),
]
export const DEFAULT_THEME: NawahTheme = PRESETS[0]!

/** A user's edit of `before` into `after`: it becomes "Custom", and a scheme's own accent, bubble or fill gives way
 *  to the edited one (else the edit would show nowhere). The schemes' paper and ink stay. */
export const customTheme = (before: NawahTheme, after: NawahTheme): NawahTheme => {
  const keep = (l: SchemeLook | undefined) => {
    if (!l) return undefined
    const { accent, bubble, fill, ...rest } = l
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
    return {
      ...rest,
      ...(accent && before.accent === after.accent && { accent }),
      ...(bubble && same(before.bubble, after.bubble) && { bubble }),
      ...(fill && same(before.wallpaper?.colors, after.wallpaper?.colors) && { fill }),
    }
  }
  const { light: _l, dark: _d, ...rest } = after
  const [light, dark] = [keep(before.light), keep(before.dark)]
  return {
    ...rest,
    name: "Custom",
    ...(light && Object.keys(light).length > 0 && { light }),
    ...(dark && Object.keys(dark).length > 0 && { dark }),
  }
}

/** The name of a theme in the server owner's accent (`startTheme`), which nobody picked; an edited one is "Custom". */
export const SERVER_THEME = "Server"

/** The theme of someone who picked none: Classic, or Classic in the server owner's accent when they set one. */
export const startTheme = (accent: string | null): NawahTheme =>
  Option.match(Schema.decodeUnknownOption(Hex)(accent), {
    onNone: () => DEFAULT_THEME,
    onSome: (own) => ({ ...customTheme(DEFAULT_THEME, { ...DEFAULT_THEME, accent: own }), name: SERVER_THEME }),
  })

/** Ready wallpapers for the Wallpaper card: the presets' ones, with the preset's name. Picking one keeps accent
 *  and bubbles. */
export const WALLPAPERS: ReadonlyArray<{ name: string; wallpaper: Wallpaper }> = PRESETS.flatMap((p) =>
  p.wallpaper ? [{ name: p.name, wallpaper: p.wallpaper }] : [],
)

// ── JSON in/out ─────────────────────────────────────────────────────────────
/** What JSON may hold: v1 (no pattern), or v2 with any pattern name (a newer app may know more patterns). */
const ThemeIn = Schema.Struct({
  v: Schema.Literals([1, 2]),
  ...fields,
  ...looks,
  wallpaper: Schema.optionalKey(
    Schema.Struct({
      colors: Colors,
      rotation: Rotation,
      pattern: Schema.optionalKey(Schema.String),
      intensity: Schema.optionalKey(Intensity),
    }),
  ),
})
const ThemeJson = Schema.fromJsonString(ThemeIn)

/** v1 → v2: a v1 preset (only Custom themes were edited) becomes today's preset of that name, with its wallpaper;
 *  a v1 Custom theme keeps its colors, without doodles. v2: an unknown pattern falls back to the default one. */
export const migrate = (t: typeof ThemeIn.Type): NawahTheme => {
  if (t.v === 1) {
    const p = PRESETS.find((x) => x.name === t.name)
    if (p) return p
  }
  // Spread then override: keys keep their order, so the JSON of a preset stays byte for byte the same.
  const { wallpaper, ...rest } = t
  if (!wallpaper) return { ...rest, v: 2 }
  const known = wallpaper.pattern === undefined || isPatternId(wallpaper.pattern)
  return {
    ...rest,
    v: 2,
    wallpaper: known ? wallpaper : { ...wallpaper, pattern: DEFAULT_PATTERN },
  } as NawahTheme
}

/** Never throws: bad JSON or a bad shape is `None`. Old versions migrate. */
export const parseTheme = (json: string): Option.Option<NawahTheme> =>
  Option.map(Schema.decodeUnknownOption(ThemeJson)(json), migrate)
export const encodeTheme = (t: NawahTheme): string => JSON.stringify(t, null, 2)
