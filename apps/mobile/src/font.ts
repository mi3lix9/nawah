import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
} from "@expo-google-fonts/ibm-plex-sans-arabic"
import { type ComponentType, createElement, useContext } from "react"
import { StyleSheet, type StyleProp, type TextStyle, unstable_TextAncestorContext } from "react-native"

/** The web's font (`--font-sans`): IBM Plex Sans Arabic, both scripts, one file per weight. */
export const FONTS = {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
}

/** Android picks a custom font's weight only by family name, so each weight is its own family. */
export const font = (weight: TextStyle["fontWeight"] = "400"): TextStyle => {
  const w = weight === "bold" ? 700 : weight === "normal" ? 400 : Number(weight) || 400
  return {
    fontFamily:
      w >= 700
        ? "IBMPlexSansArabic_700Bold"
        : w >= 600
          ? "IBMPlexSansArabic_600SemiBold"
          : w >= 500
            ? "IBMPlexSansArabic_500Medium"
            : "IBMPlexSansArabic_400Regular",
    fontWeight: "normal",
  }
}

/** The style with the web font for its weight; a set family (monospace, serif) wins. */
export const withFont = (style: StyleProp<TextStyle>, nested = false) => {
  const f = StyleSheet.flatten(style) ?? {}
  // Nested text without its own weight inherits its parent's family, so a bold line keeps its bold spans.
  if (f.fontFamily || (nested && f.fontWeight === undefined)) return style
  return [style, font(f.fontWeight)]
}

type Styled = { style?: StyleProp<TextStyle> }

/** Redefines the `react-native` export `name` as `Inner` with the web font; statics (TextInput.State) carry over. */
const wrap = (rn: Record<string, unknown>, name: "Text" | "TextInput") => {
  const Inner = rn[name] as ComponentType<Styled>
  const Outer = (props: Styled) =>
    createElement(Inner, { ...props, style: withFont(props.style, useContext(unstable_TextAncestorContext)) })
  Object.defineProperty(rn, name, { value: Object.assign(Outer, Inner), configurable: true, enumerable: true })
}

let applied = false
/**
 * Once at start: every `Text` and `TextInput` draws in the web's font. React Native has no app-wide default font;
 * its index exports are configurable getters read on each use, so redefining them reaches every screen.
 * shortcut: redefines React Native's exports; upgrade to a native font family (expo-font config) in a dev build.
 */
export const applyFont = () => {
  if (applied) return
  applied = true
  const rn = require("react-native") as Record<string, unknown>
  wrap(rn, "Text")
  wrap(rn, "TextInput")
}
