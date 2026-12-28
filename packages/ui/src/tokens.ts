// The design tokens as numbers and hex, for the places CSS can't reach: native options, canvas, springs. tokens.css is
// the same list for everything else, and tokens.test.ts keeps the two in step. Contract: specs/ui/SPEC.md §3 and §4.

/** Pixels, by Tailwind's step: `space[3]` is `--space-3` and `p-3`, `space["1.5"]` is `--space-1_5` and `p-1.5`. */
export const space = {
  "0.5": 2,
  1: 4,
  "1.5": 6,
  2: 8,
  "2.5": 10,
  3: 12,
  "3.5": 14,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
} as const

export const size = { hit: 44, column: 760 } as const

export const round = { pill: 999, card: 22, sheet: 28, bubble: 20, control: 14, tight: 7 } as const

/** Pixels at the default text size (tokens.css has them in rem). `body` changes with the layout: `layoutTokens`. */
export const type = { page: 26, title: 20, name: 16, sub: 15, meta: 13, tiny: 12 } as const

/**
 * Text in a place that can't hold 200% (WCAG 1.4.4): which type it is, and the most it grows to, in px.
 * `label`: the names under the tabs and the stories, and the tab badge, a fifth of a phone wide each.
 * `head`, `headsub`: a chat header's two lines and the tiles of Group settings, between buttons that keep their size.
 * `aside`: a time or a count beside a name: grown along, it leaves the name no room.
 * `heading`: the name of a page or a window, between Back and its buttons: a long word would break.
 * `choice`: two to four words side by side in one pill, and what a row is set to, beside its name.
 * `emoji`: one to press, in a round button of 44.
 */
export const capped = {
  label: { of: "tiny", most: 16 },
  head: { of: "name", most: 21 },
  headsub: { of: "meta", most: 17 },
  aside: { of: "meta", most: 17 },
  heading: { of: "title", most: 22 },
  choice: { of: "sub", most: 18 },
  emoji: { of: "page", most: 30 },
} as const

/** The window's size, as the root's `data-size` says it (SPEC §2). */
export type LayoutSize = "short" | "compact" | "medium" | "expanded" | "large" | "xlarge"
export type Panes = 1 | 2 | 3

/** `--row`, `--photo`, `--bar` and `--type-body` for a layout: what tokens.css sets from `data-size` and `data-panes`. */
export const layoutTokens = (at: LayoutSize, panes: Panes) => ({
  row: at === "short" ? 52 : panes > 1 ? 66 : 72,
  photo: at === "short" ? 40 : panes > 1 ? 46 : 52,
  bar: at === "short" ? 48 : 56,
  body: panes > 1 ? 15.5 : 16.5,
})

export interface Spring {
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
}
/** Press, menu, toggle, reaction, reply swipe, anything flicked. Apple's 0.20 s, bounce 0.15. */
export const snappy: Spring = { stiffness: 987, damping: 53.4, mass: 1 }
/** Panes, sheets, media, folding. Apple's 0.40 s, no bounce. */
export const smooth: Spring = { stiffness: 247, damping: 31.4, mass: 1 }
/** `snappy` with bounce 0.4: 4π(1 − 0.4) / 0.2. Reactions only. */
export const bounce: Spring = { stiffness: 987, damping: 37.7, mass: 1 }
/** `--fade-time`: what moves fades for this long instead under reduced motion. */
export const fadeMs = 120

/** The chrome of tokens.css as hex. A theme with its own paper and ink replaces some of it: `themeColors` in theme.ts. */
export const palette = {
  light: {
    bg: "#ffffff",
    surface: "#fafafa",
    "surface-2": "#f4f4f5",
    hover: "#f4f4f5",
    ink: "#09090b",
    "ink-2": "#3f3f46",
    muted: "#62626a",
    rule: "#e4e4e7",
    "rule-strong": "#d4d4d8",
    control: "#8a8a8c",
    warn: "#a64c08",
    "warn-ink": "#ffffff",
    "warn-soft": "#fdf3e2",
    danger: "#b72020",
    "danger-soft": "#fdecec",
    "danger-fill": "#dc2626",
    "danger-fill-ink": "#ffffff",
    ok: "#16a34a",
    away: "#d4a017",
    dnd: "#dc2626",
    offline: "#9aa3a3",
    bot: "#4f46e5",
    "bot-soft": "#ecebfd",
    stage: "#000000",
    "stage-ink": "#ffffff",
    "on-color": "#ffffff",
  },
  dark: {
    bg: "#0a0a0a",
    surface: "#171717",
    "surface-2": "#262626",
    hover: "#262626",
    ink: "#fafafa",
    "ink-2": "#d4d4d8",
    muted: "#a1a1aa",
    rule: "#27272a",
    "rule-strong": "#3f3f46",
    control: "#6f6f75",
    warn: "#f59e0b",
    "warn-ink": "#1a1206",
    "warn-soft": "#2d2412",
    danger: "#f98080",
    "danger-soft": "#331b1b",
    "danger-fill": "#dc2626",
    "danger-fill-ink": "#ffffff",
    ok: "#16a34a",
    away: "#d4a017",
    dnd: "#dc2626",
    offline: "#9aa3a3",
    bot: "#a5b4fc",
    "bot-soft": "#232448",
    stage: "#000000",
    "stage-ink": "#ffffff",
    "on-color": "#ffffff",
  },
} as const
export type PaletteColor = keyof (typeof palette)["light"]

/** The dark block of tokens.css, for native, which sets it inline on the root <div>: pushed stack screens don't see a
 *  `[data-theme="dark"]` stylesheet rule, but they inherit inline custom properties. tokens.test.ts keeps them equal. */
export const darkVars: Readonly<Record<`--${string}`, string>> = {
  "--bg": "#0a0a0a",
  "--surface": "#171717",
  "--surface-2": "#262626",
  "--hover": "#262626",
  "--selected": "#2e2e30",
  "--ink": "#fafafa",
  "--ink-2": "#d4d4d8",
  "--muted": "#a1a1aa",
  "--rule": "#27272a",
  "--rule-strong": "#3f3f46",
  "--accent": "#64b5ef",
  "--accent-ink": "#0c161d",
  "--accent-soft": "#1b2931",
  "--accent-text": "#64b5ef",
  "--mention": "#64b5ef",
  "--warn": "#f59e0b",
  "--warn-ink": "#1a1206",
  "--warn-soft": "#2d2412",
  "--danger": "#f98080",
  "--danger-soft": "#331b1b",
  "--control": "#6f6f75",
  "--bubble": "#1c2733",
  "--pane": "color-mix(in srgb, #0e1621 var(--pane-mix, 80%), transparent)",
  "--bot": "#a5b4fc",
  "--bot-soft": "#232448",
  "--bubble-me": "#2b5278",
  "--bubble-me-ink": "#ffffff",
  "--shadow": "0 0 0 1px rgb(255 255 255 / 0.1), 0 10px 15px -3px rgb(0 0 0 / 0.5), 0 4px 6px -4px rgb(0 0 0 / 0.5)",
  "--glass-mix": "66%",
  // :root computes --glass-bg from the light --bg; this computes it again from the dark one.
  "--glass-bg": "color-mix(in srgb, var(--bg) var(--glass-mix), transparent)",
  "--glass-border": "color-mix(in srgb, var(--ink) 10%, transparent)",
  "--glass-shadow": "0 1px 2px rgb(0 0 0 / 0.3), 0 8px 24px -10px rgb(0 0 0 / 0.5)",
}
