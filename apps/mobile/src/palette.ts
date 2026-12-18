// The app's colors for a theme and scheme, and the theme settings kept on this phone. No React Native here.
import {
  DEFAULT_THEME,
  encodeTheme,
  gradientStops,
  type NawahTheme,
  parseTheme,
  type Scheme,
  type ThemeMode,
  themeTokens,
} from "@nawah/ui/theme"
import { Option } from "effect"

/** `packages/ui/src/tokens.css`, same names (camelCase), light and dark. The theme overrides the accent ones. */
const light = {
  bg: "#ffffff",
  surface: "#f6f7f7",
  surface2: "#eef1f1",
  hover: "#f0f3f3",
  selected: "#d9e7f5",
  ink: "#111414",
  ink2: "#3c4444",
  muted: "#636c6c",
  rule: "#e4e8e8",
  ruleStrong: "#cfd6d6",
  accent: "#2a77c5",
  accentInk: "#ffffff",
  accentSoft: "#eaf1f9",
  mention: "#2a77c5",
  warn: "#b45309",
  warnInk: "#ffffff",
  warnSoft: "#fdf3e2",
  danger: "#dc2626",
  dangerSoft: "#fdecec",
  ok: "#16a34a",
  away: "#d4a017",
  dnd: "#dc2626",
  offline: "#9aa3a3",
  bot: "#4f46e5",
  botSoft: "#ecebfd",
  bubbleMe: "#effdde",
  bubbleMeInk: "#0f1212",
  /** Read checks on my bubble: the theme's `bubble-me-read`. */
  read: "#0b3b8c",
}
export type Colors = typeof light

const dark: Colors = {
  ...light,
  bg: "#0f1212",
  surface: "#161a1a",
  surface2: "#1d2222",
  hover: "#1f2525",
  selected: "#223643",
  ink: "#eef2f2",
  ink2: "#c7cfcf",
  muted: "#8f9a9a",
  rule: "#262d2d",
  ruleStrong: "#343d3d",
  accent: "#64b5ef",
  accentInk: "#0c161d",
  accentSoft: "#1b2931",
  mention: "#64b5ef",
  warn: "#f59e0b",
  warnInk: "#1a1206",
  warnSoft: "#2d2412",
  danger: "#f87171",
  dangerSoft: "#331b1b",
  bot: "#a5b4fc",
  botSoft: "#232448",
  bubbleMe: "#2b5278",
  bubbleMeInk: "#ffffff",
  read: "#6ee7b7",
}

export const base = { light, dark }

/** expo-linear-gradient props: `gradientStops` always gives 2+ colors. */
export type Gradient = ReturnType<typeof gradientStops> & { readonly colors: readonly [string, string, ...string[]] }
const gradient = (colors: ReadonlyArray<string>, rotation: number) => gradientStops(colors, rotation) as Gradient
/** Colors, plus my bubble's gradient (2+ colors) and the conversation wallpaper, for expo-linear-gradient. */
export interface Look {
  readonly colors: Colors
  readonly bubble: Gradient | null
  readonly wallpaper: Gradient | null
  /** The doodle tile (`PATTERN_TILE` square) as SVG markup, in the theme's ink for this scheme; null without doodles. */
  readonly pattern: string | null
  readonly scheme: Scheme
}

/** The hex colors of a token's CSS value, in order: the contrast-fitted ones `themeTokens` drew with. */
const hexes = (css: string) => css.match(/#[0-9a-f]{6}/g) ?? []

/** The SVG inside the token's `url("data:image/svg+xml,…")` (only `%#<>` are escaped there). */
const patternOf = (css: string) => {
  const m = /^url\("data:image\/svg\+xml,(.*)"\)$/.exec(css)
  return m ? decodeURIComponent(m[1]!) : null
}

export const lookFor = (theme: NawahTheme, scheme: Scheme): Look => {
  const t = themeTokens(theme, scheme)
  const bubble = hexes(t["bubble-me-bg"])
  const wall = hexes(t.wallpaper)
  return {
    colors: {
      ...base[scheme],
      // A theme with its own paper and ink (Mono, Clay) retints the chrome too.
      ...(t.bg && {
        bg: t.bg,
        surface: t.surface!,
        surface2: t["surface-2"]!,
        hover: t.hover!,
        ink: t.ink!,
        ink2: t["ink-2"]!,
        muted: t.muted!,
        rule: t.rule!,
        ruleStrong: t["rule-strong"]!,
      }),
      accent: t.accent,
      accentInk: t["accent-ink"],
      accentSoft: t["accent-soft"],
      selected: t.selected,
      mention: t.mention,
      bubbleMe: t["bubble-me"],
      bubbleMeInk: t["bubble-me-ink"],
      read: t["bubble-me-read"],
    },
    // Vertical, as the web draws it.
    bubble: bubble.length > 1 ? gradient(bubble, 180) : null,
    wallpaper: theme.wallpaper && wall.length > 0 ? gradient(wall, theme.wallpaper.rotation) : null,
    pattern: patternOf(t["wallpaper-pattern"]),
    scheme,
  }
}

// ── settings on this phone (not per account) ────────────────────────────────
export const MODE_KEY = "nawah.theme"
export const THEME_KEY = "nawah.theme.json"

export interface KV {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}
export interface ThemeSettings {
  readonly mode: ThemeMode
  readonly theme: NawahTheme
}

export const readMode = (v: string | null): ThemeMode => (v === "light" || v === "dark" ? v : "system")
/** A missing or broken stored theme is the default one. */
export const readTheme = (v: string | null): NawahTheme =>
  v === null ? DEFAULT_THEME : Option.getOrElse(parseTheme(v), () => DEFAULT_THEME)

export const loadSettings = async (kv: KV): Promise<ThemeSettings> => {
  const [mode, theme] = await Promise.all([MODE_KEY, THEME_KEY].map((k) => kv.getItem(k).catch(() => null)))
  return { mode: readMode(mode ?? null), theme: readTheme(theme ?? null) }
}

export const saveTheme = (kv: KV, theme: NawahTheme) => kv.setItem(THEME_KEY, encodeTheme(theme)).catch(() => {})
export const saveMode = (kv: KV, mode: ThemeMode) => kv.setItem(MODE_KEY, mode).catch(() => {})
