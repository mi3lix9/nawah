// Native overlays (one/ui sheets and dialogs) render outside the app's root <div>, so they don't inherit the theme's
// inline custom properties from it. The root layout provides them here and every native overlay puts them back on its
// popup; without this a dark theme draws dark-on-dark text in sheets.
import { createContext, useContext } from "react"
import type { CSSProperties } from "one/jsx"

export interface ThemeScope {
  readonly style: CSSProperties
  readonly attrs: Readonly<Record<string, string>>
}

export const ThemeContext = createContext<ThemeScope>({ style: {}, attrs: {} })
export const useThemeScope = () => useContext(ThemeContext)
