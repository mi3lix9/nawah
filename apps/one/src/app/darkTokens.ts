// Native: the dark tokens from @nawah/ui tokens.css, set inline on the root <div> (src/app/appearance.ts). Pushed stack
// screens don't see a `div[data-theme="dark"]` stylesheet rule, but they inherit inline custom properties. Keep in step
// with tokens.css.
export const darkTokens: Readonly<Record<`--${string}`, string>> = {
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
  "--mention": "#64b5ef",
  "--warn": "#f59e0b",
  "--warn-ink": "#1a1206",
  "--warn-soft": "#2d2412",
  "--danger": "#f87171",
  "--danger-soft": "#331b1b",
  "--bot": "#a5b4fc",
  "--bot-soft": "#232448",
  "--bubble-me": "#2b5278",
  "--bubble-me-ink": "#ffffff",
  "--shadow": "0 10px 15px -3px rgb(0 0 0 / 0.5), 0 4px 6px -4px rgb(0 0 0 / 0.5)",
  "--glass-mix": "66%",
  // :root computes --glass-bg from the light --bg; recompute it here from the dark one.
  "--glass-bg": "color-mix(in srgb, var(--bg) var(--glass-mix), transparent)",
  "--glass-border": "color-mix(in srgb, var(--ink) 10%, transparent)",
  "--glass-shadow": "0 1px 2px rgb(0 0 0 / 0.3), 0 8px 24px -10px rgb(0 0 0 / 0.5)",
}
