import { CHROME_TOKENS, DEFAULT_THEME, type NawahTheme, parseTheme, themeTokens } from "@nawah/ui/theme"
import { Option } from "effect"
import type { Theme } from "../app/model.ts"
import { readPref } from "../client/session.ts"

/** This device's chat theme; the default when none is saved or it no longer parses. */
export const savedChatTheme = (): NawahTheme =>
  Option.getOrElse(parseTheme(readPref("chatTheme") ?? ""), () => DEFAULT_THEME)

/** Sets data-theme and writes the theme's tokens for the scheme on screen as inline CSS variables. */
export const applyTheme = (mode: Theme, theme: NawahTheme) => {
  const root = document.documentElement
  root.dataset["theme"] = mode
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  // A theme without its own chrome falls back to tokens.css, so clear what the last one set.
  for (const k of CHROME_TOKENS) root.style.removeProperty(`--${k}`)
  for (const [k, v] of Object.entries(themeTokens(theme, dark ? "dark" : "light"))) root.style.setProperty(`--${k}`, v)
  // Glass turns solid when there is no wallpaper to show through (tokens.css).
  root.dataset["wallpaper"] = theme.wallpaper ? "fill" : "none"
}
