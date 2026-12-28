// Ports apps/web/src/platform/{theme,wallpaper,locale}.ts: the light/dark scheme, the chat theme's tokens as CSS
// variables, the wallpaper photo, and the locale with its direction. The root layout puts these on its root element
// (<html> on the web, the app's root <div> on native), so tokens.css and every `var(--token)` follow them.
import { dirOf, type Locale, setLocale } from "@nawah/ui/i18n"
import { themeTokens } from "@nawah/ui/theme"
import { setUserScheme, useSystemScheme } from "one"
import { useEffect, useMemo } from "react"
import { savedServer } from "../session/backend.ts"
import { knownInfo } from "../session/serverInfo.ts"
import { startLocale } from "../session/serverLook.ts"
import { capped, darkVars, layoutTokens, type } from "@nawah/ui/tokens"
import { useTextScale } from "./device"
import { type Size, useLayout } from "./layout.ts"
import { useUi } from "./ui.ts"

// Set once at startup, before any view reads it (as on the web, where switching reloads the page).
export const locale: Locale = startLocale(knownInfo(savedServer()))
setLocale(locale)
export const dir = dirOf(locale)

export interface Appearance {
  readonly scheme: "light" | "dark"
  /** Root attributes: tokens.css switches on data-theme; glass turns solid with no wallpaper to show through. */
  readonly attrs: {
    readonly lang: Locale
    readonly dir: "ltr" | "rtl"
    readonly "data-theme": "light" | "dark"
    readonly "data-wallpaper": "fill" | "none"
    readonly "data-wallpaper-photo"?: ""
    /** The layout (./layout.ts): the tokens' sizes and `md:` / `max-md:` follow it (shell.css). */
    readonly "data-size": Size
    /** The type tokens are larger than usual (native.css). */
    readonly "data-text-scaled"?: ""
    readonly "data-panes": "1" | "2" | "3"
    /** For what only Android draws wrong (native.css). */
    readonly "data-android"?: ""
  }
  /** The chat theme's tokens (and the wallpaper photo) as CSS custom properties, for the root's style. */
  readonly vars: Readonly<Record<`--${string}`, string>>
}

/** The web's text grows by itself (rem): the capped places stop at their cap. */
const webCaps = Object.fromEntries(
  Object.entries(capped).map(([k, c]) => [`--type-${k}`, `min(var(--type-${c.of}), ${c.most}px)`]),
)

/** The type tokens at the system's text size (native). */
const textSizes = (scale: number, body: number) => {
  const sizes = { ...Object.fromEntries(Object.entries(type).map(([k, v]) => [`type-${k}`, v])), "type-body": body }
  const held = Object.entries(capped).map(([k, c]) => [`--type-${k}`, `${Math.min(type[c.of] * scale, c.most)}px`])
  const own = Object.entries(sizes).map(([k, v]) => [`--${k}`, `${v * scale}px`])
  return Object.fromEntries([...own, ...held, ["--write-line", `${24 * scale}px`]])
}

export const useAppearance = (): Appearance => {
  const theme = useUi((u) => u.theme)
  const chatTheme = useUi((u) => u.chatTheme)
  const image = useUi((u) => u.wallpaperImage)
  const system = useSystemScheme()
  const { size, panes } = useLayout()
  const text = useTextScale()
  const scheme = theme === "system" ? system : theme
  // Native chrome (headers, tabs, sheets) follows the same choice.
  useEffect(() => setUserScheme(theme), [theme])
  return useMemo(() => {
    const vars: Record<`--${string}`, string> = {}
    if (process.env.ONE_PLATFORM === "web") Object.assign(vars, webCaps)
    if (process.env.ONE_PLATFORM !== "web" && scheme === "dark") Object.assign(vars, darkVars)
    for (const [k, v] of Object.entries(themeTokens(chatTheme, scheme))) vars[`--${k}`] = v
    if (text !== 1) Object.assign(vars, textSizes(text, layoutTokens(size, panes).body))
    // The dim (dark mode only) is a theme token, so it follows light/dark.
    if (image)
      vars["--wallpaper-image"] =
        `linear-gradient(var(--wallpaper-dim), var(--wallpaper-dim)), url("${image}") center / cover no-repeat`
    return {
      scheme,
      vars,
      attrs: {
        lang: locale,
        dir,
        "data-theme": scheme,
        "data-wallpaper": chatTheme.wallpaper ? "fill" : "none",
        ...(image ? { "data-wallpaper-photo": "" as const } : {}),
        "data-size": size,
        ...(text === 1 ? {} : { "data-text-scaled": "" as const }),
        "data-panes": `${panes}`,
        ...(process.env.ONE_PLATFORM === "android" ? { "data-android": "" as const } : {}),
      },
    }
  }, [chatTheme, scheme, image, size, panes, text])
}
