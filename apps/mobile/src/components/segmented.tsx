import { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated"
import { useColors } from "../theme.ts"
import { tick } from "./feel.ts"

const PAD = 3
const SPRING = { damping: 22, stiffness: 260, mass: 0.6 }

/**
 * shadcn's Tabs / iOS's segmented control: equal segments with a raised pill that slides to the chosen one.
 * The pill sits at `start`, so it follows the reading direction right-to-left too.
 */
export const Segmented = <T extends string>(p: {
  label: string
  value: T
  options: ReadonlyArray<{ readonly value: T; readonly label: string; readonly count?: number }>
  onChange: (v: T) => void
  role?: "tablist" | "radiogroup"
}) => {
  const c = useColors()
  const [width, setWidth] = useState(0)
  const n = p.options.length
  const seg = width > 0 ? (width - PAD * 2) / n : 0
  const at = Math.max(
    0,
    p.options.findIndex((o) => o.value === p.value),
  )
  const pill = useAnimatedStyle(() => ({ start: withSpring(PAD + at * seg, SPRING), width: seg }), [at, seg])
  const tabs = p.role !== "radiogroup"
  return (
    <View
      accessibilityRole={p.role ?? "tablist"}
      accessibilityLabel={p.label}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[s.track, { backgroundColor: c.surface2 }]}
    >
      {seg > 0 ? (
        <Animated.View style={[s.pill, { backgroundColor: c.bg, shadowColor: c.ink }, pill]} pointerEvents="none" />
      ) : null}
      {p.options.map((o) => {
        const on = o.value === p.value
        return (
          <Pressable
            key={o.value}
            accessibilityRole={tabs ? "tab" : "radio"}
            accessibilityState={tabs ? { selected: on } : { checked: on }}
            onPress={() => on || (tick(), p.onChange(o.value))}
            style={s.segment}
          >
            <Text numberOfLines={1} style={[s.label, { color: on ? c.ink : c.muted }]}>
              {o.label}
            </Text>
            {o.count !== undefined ? (
              <Text style={[s.count, { color: on ? c.ink2 : c.muted, backgroundColor: c.hover }]}>{o.count}</Text>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

const s = StyleSheet.create({
  track: { flexDirection: "row", borderRadius: 10, padding: PAD, height: 38 },
  pill: {
    position: "absolute",
    top: PAD,
    bottom: PAD,
    borderRadius: 8,
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segment: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  label: { fontSize: 14, fontWeight: "600" },
  count: { fontSize: 11, fontWeight: "600", borderRadius: 999, paddingHorizontal: 6, overflow: "hidden" },
})
