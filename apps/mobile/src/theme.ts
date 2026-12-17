import AsyncStorage from "@react-native-async-storage/async-storage"
import { Appearance, useColorScheme } from "react-native"

/** `packages/ui/src/tokens.css`, same names (camelCase), light and dark. Follows the system. */
const light = {
  bg: "#ffffff",
  surface: "#f6f7f7",
  surface2: "#eef1f1",
  hover: "#f0f3f3",
  selected: "#dcedeb",
  ink: "#111414",
  ink2: "#3c4444",
  muted: "#636c6c",
  rule: "#e4e8e8",
  ruleStrong: "#cfd6d6",
  accent: "#0f766e",
  accentInk: "#ffffff",
  accentSoft: "#e3f2f0",
  mention: "#0f766e",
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
  bubbleMe: "#111414",
  bubbleMeInk: "#ffffff",
  /** Read checks on my (accent) bubble: mint, readable on `accent`. */
  read: "#a7f3d0",
}
export type Colors = typeof light

const dark: Colors = {
  ...light,
  bg: "#0f1212",
  surface: "#161a1a",
  surface2: "#1d2222",
  hover: "#1f2525",
  selected: "#173a37",
  ink: "#eef2f2",
  ink2: "#c7cfcf",
  muted: "#8f9a9a",
  rule: "#262d2d",
  ruleStrong: "#343d3d",
  accent: "#2dd4bf",
  accentInk: "#062723",
  accentSoft: "#123532",
  mention: "#2dd4bf",
  warn: "#f59e0b",
  warnInk: "#1a1206",
  warnSoft: "#2d2412",
  danger: "#f87171",
  dangerSoft: "#331b1b",
  bot: "#a5b4fc",
  botSoft: "#232448",
  bubbleMe: "#e8eeee",
  bubbleMeInk: "#0f1212",
  read: "#065f46",
}

export const colors = { light, dark }

/** `--radius`. */
export const radius = 12

export const useColors = (): Colors => (useColorScheme() === "dark" ? dark : light)

export type ThemePref = "light" | "dark" | "system"
const THEME_KEY = "nawah.theme"

/** The web's Theme setting: overrides the system scheme for every `useColors` and native view; kept on this phone. */
export const setThemePref = (t: ThemePref) => {
  Appearance.setColorScheme(t === "system" ? "unspecified" : t)
  void AsyncStorage.setItem(THEME_KEY, t)
}

export const loadThemePref = async (): Promise<ThemePref> => {
  const t = await AsyncStorage.getItem(THEME_KEY).catch(() => null)
  const pref = t === "light" || t === "dark" ? t : "system"
  if (pref !== "system") Appearance.setColorScheme(pref)
  return pref
}
