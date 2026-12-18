import { PATTERN_TILE } from "@nawah/ui/theme"
import { LinearGradient } from "expo-linear-gradient"
import { memo, type ReactNode, useState } from "react"
import { StyleSheet, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { useLook } from "../theme.ts"

/** The web's `.chat-wallpaper`: the theme's doodles (one tile repeated, 288 px) over its fill, else the page color.
 *  Fills its parent; chrome floats over it. */
export const Wallpaper = ({ children }: { children?: ReactNode }) => {
  const { colors, wallpaper, pattern } = useLook()
  return (
    <View style={[s.flex, { backgroundColor: colors.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      {pattern ? <Doodles tile={pattern} /> : null}
      {children}
    </View>
  )
}

/** The tile repeated from the top-start corner, as the web's `0 0 / 288px repeat` draws it. */
const Doodles = memo(({ tile }: { tile: string }) => {
  const [box, setBox] = useState({ w: 0, h: 0 })
  const cols = Math.ceil(box.w / PATTERN_TILE)
  const rows = Math.ceil(box.h / PATTERN_TILE)
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, s.clip]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <View style={[s.grid, { width: cols * PATTERN_TILE }]}>
        {Array.from({ length: cols * rows }, (_, i) => (
          <SvgXml key={i} xml={tile} width={PATTERN_TILE} height={PATTERN_TILE} />
        ))}
      </View>
    </View>
  )
})

const s = StyleSheet.create({
  flex: { flex: 1 },
  clip: { overflow: "hidden" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
})
