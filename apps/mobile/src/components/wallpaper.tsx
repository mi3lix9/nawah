import { LinearGradient } from "expo-linear-gradient"
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { useLook } from "../theme.ts"

/** The theme's wallpaper (else the page color) filling its parent; chrome floats over it. */
export const Wallpaper = ({ children }: { children?: ReactNode }) => {
  const { colors, wallpaper } = useLook()
  return (
    <View style={[s.flex, { backgroundColor: colors.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      {children}
    </View>
  )
}

const s = StyleSheet.create({ flex: { flex: 1 } })
