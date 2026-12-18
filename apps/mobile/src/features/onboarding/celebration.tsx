import LottieView from "lottie-react-native"
import { useEffect } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import Animated, { FadeIn, FadeOut, ZoomIn } from "react-native-reanimated"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

const SHOW_MS = 2300
const HERO = {
  success: require("../../../assets/onboarding/celebrate-success.json"),
  bot: require("../../../assets/onboarding/s3-bot.json"),
} as const

/**
 * A short celebration over the screen: confetti and a hero (a check, or the onboarding Bot) over one line. Ends after a
 * moment or on a tap. A new account says welcome; joining a Group and a new Bot pass their own line.
 */
export const Celebration = (p: { onDone: () => void; name?: string; line?: string; hero?: keyof typeof HERO }) => {
  const c = useColors()
  useEffect(() => {
    const timer = setTimeout(p.onDone, SHOW_MS)
    return () => clearTimeout(timer)
  }, [])
  const line = p.line ?? (p.name !== undefined ? t("onboard.welcome", { name: p.name }) : null)
  return (
    <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={p.onDone} accessibilityLabel={line ?? undefined}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: c.surface, opacity: 0.92 }]} />
        <LottieView
          source={require("../../../assets/onboarding/celebrate-confetti.json")}
          autoPlay
          loop={false}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
        />
        <View style={s.center}>
          <LottieView source={HERO[p.hero ?? "success"]} autoPlay loop={p.hero === "bot"} style={s.hero} />
          {line ? (
            <Animated.Text
              entering={ZoomIn.delay(150).springify().damping(16)}
              accessibilityRole="header"
              style={[s.h1, { color: c.ink }]}
            >
              {line}
            </Animated.Text>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  )
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  hero: { width: 240, height: 240 },
  h1: { fontSize: 28, fontWeight: "700", textAlign: "center" },
})
