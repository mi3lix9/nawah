import { PATTERN_TILE } from "@nawah/ui/theme"
import { LinearGradient } from "expo-linear-gradient"
import { createContext, memo, type ReactNode, useContext, useState } from "react"
import { StyleSheet, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { useLook } from "../theme.ts"

/** The web's `.chat-wallpaper`: the theme's doodles (one tile repeated, 288 px) over its fill, else the page color.
 *  Fills its parent; chrome floats over it. Inside another one (a pane of a split screen) it draws nothing, so one
 *  wallpaper runs behind every pane, as on the web. */
export const Wallpaper = ({ children }: { children?: ReactNode }) => {
  const { colors, wallpaper, pattern } = useLook()
  if (useContext(Drawn)) return <View style={s.flex}>{children}</View>
  return (
    <View style={[s.flex, { backgroundColor: colors.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      {pattern ? <Doodles tile={pattern} /> : null}
      <Drawn value={true}>{children}</Drawn>
    </View>
  )
}

const Drawn = createContext(false)

/** The tile repeated from the top-start corner, as the web's `0 0 / 288px repeat` draws it. */
export const Doodles = memo(({ tile, size = PATTERN_TILE }: { tile: string; size?: number }) => {
  const [box, setBox] = useState({ w: 0, h: 0 })
  const cols = Math.ceil(box.w / size)
  const rows = Math.ceil(box.h / size)
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, s.clip]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <View style={[s.grid, { width: cols * size }]}>
        {Array.from({ length: cols * rows }, (_, i) => (
          <SvgXml key={i} xml={tile} width={size} height={size} />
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
