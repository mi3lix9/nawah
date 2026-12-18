import AsyncStorage from "@react-native-async-storage/async-storage"
import { DEFAULT_THEME, type NawahTheme, type ThemeMode } from "@nawah/ui/theme"
import { useSyncExternalStore } from "react"
import { Appearance, useColorScheme } from "react-native"
import { type Colors, type Look, loadSettings, lookFor, saveMode, saveTheme, type ThemeSettings } from "./palette.ts"

export type { Colors, Look } from "./palette.ts"

/** `--radius` (packages/ui tokens.css): rounded-lg; rounded-md is radius - 2, rounded-xl radius + 4. */
export const radius = 10

// The theme settings, one store for every screen: a change re-renders everything that draws with them.
let settings: ThemeSettings = { mode: "system", theme: DEFAULT_THEME }
const listeners = new Set<() => void>()
const set = (next: ThemeSettings) => ((settings = next), listeners.forEach((l) => l()))
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const useThemeSettings = () => useSyncExternalStore(subscribe, () => settings)

// One Look per theme and scheme, so every useColors() in a render shares it.
const looks = new WeakMap<NawahTheme, Partial<Record<"light" | "dark", Look>>>()
const lookOf = (theme: NawahTheme, scheme: "light" | "dark") => {
  const byScheme = looks.get(theme) ?? {}
  looks.set(theme, byScheme)
  return (byScheme[scheme] ??= lookFor(theme, scheme))
}

export const useLook = (): Look => lookOf(useThemeSettings().theme, useColorScheme() === "dark" ? "dark" : "light")
export const useColors = (): Colors => useLook().colors

/** Light, Dark or System: overrides the system scheme for every `useColors` and native view; kept on this phone. */
export const setThemePref = (mode: ThemeMode) => {
  Appearance.setColorScheme(mode === "system" ? "unspecified" : mode)
  set({ ...settings, mode })
  void saveMode(AsyncStorage, mode)
}

export const setTheme = (theme: NawahTheme) => {
  set({ ...settings, theme })
  void saveTheme(AsyncStorage, theme)
}

/** Once at start: the stored mode and theme (the default one when missing or broken). */
export const loadThemeSettings = async () => {
  const s = await loadSettings(AsyncStorage)
  if (s.mode !== "system") Appearance.setColorScheme(s.mode)
  set(s)
}
