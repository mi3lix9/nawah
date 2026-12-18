import LottieView from "lottie-react-native"
import { StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { type Colors, useColors } from "../../theme.ts"

/** The empty-state animations, each recolored to the theme by layer name (`colorFilters`). */
const ART = {
  bots: {
    source: require("../../../assets/lottie/settings-empty-bots.json"),
    filters: (c: Colors) => [
      { keypath: "Body", color: c.ink2 },
      { keypath: "Shadow", color: c.ruleStrong },
      { keypath: "L eye", color: c.accent },
      { keypath: "R eye", color: c.accent },
    ],
    size: 120,
  },
  computers: {
    source: require("../../../assets/lottie/settings-empty-computers.json"),
    filters: (c: Colors) => [
      ...["Layer 1", "Layer 4", "Layer 5"].map((keypath) => ({ keypath, color: c.accent })),
      // The screen: paper, not a white glare in dark mode.
      ...["Layer 2", "Layer 3"].map((keypath) => ({ keypath, color: c.surface2 })),
    ],
    size: 120,
  },
  search: {
    source: require("../../../assets/lottie/settings-no-results.json"),
    filters: (c: Colors) => [{ keypath: "Magnifying Glass Outlines", color: c.muted }],
    size: 96,
  },
} as const

/** A calm looping picture over a line or two: an empty list or no results. */
export const EmptyState = ({ art, title, note }: { art: keyof typeof ART; title: string; note?: string }) => {
  const c = useColors()
  const a = ART[art]
  return (
    <Animated.View entering={FadeIn.duration(250)} style={s.box} accessibilityRole="text">
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <LottieView
          source={a.source}
          autoPlay
          loop
          colorFilters={a.filters(c)}
          style={{ width: art === "search" ? a.size * 2.4 : a.size, height: a.size }}
        />
      </View>
      <Text style={[s.title, { color: c.ink2 }]}>{title}</Text>
      {note ? <Text style={[s.note, { color: c.muted }]}>{note}</Text> : null}
    </Animated.View>
  )
}

const s = StyleSheet.create({
  box: { alignItems: "center", gap: 6, paddingVertical: 16, paddingHorizontal: 16 },
  title: { fontSize: 15, fontWeight: "500", textAlign: "center" },
  note: { fontSize: 13, textAlign: "center" },
})
