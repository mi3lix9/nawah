import LottieView from "lottie-react-native"
import { useEffect } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { allEn, t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

const SHOW_MS = 2300

// `onboard.welcome` ("Welcome, {name}!") comes with the web's change; until it is here, no line shows.
const KEY: string = "onboard.welcome"
const welcome = (name: string) => (KEY in allEn ? t(KEY as keyof typeof allEn, { name }) : null)

/** A new account's confetti and check, over the sign-up form; ends after a moment or on a tap. */
export const Celebration = (p: { name: string; onDone: () => void }) => {
  const c = useColors()
  useEffect(() => {
    const timer = setTimeout(p.onDone, SHOW_MS)
    return () => clearTimeout(timer)
  }, [])
  const line = welcome(p.name)
  return (
    <Pressable style={StyleSheet.absoluteFill} onPress={p.onDone} accessibilityLabel={line ?? undefined}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.surface, opacity: 0.9 }]} />
      <LottieView
        source={require("../../../assets/onboarding/celebrate-confetti.json")}
        autoPlay
        loop={false}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
      />
      <View style={s.center}>
        <LottieView
          source={require("../../../assets/onboarding/celebrate-success.json")}
          autoPlay
          loop={false}
          style={s.success}
        />
        {line ? <Text style={[s.h1, { color: c.ink }]}>{line}</Text> : null}
      </View>
    </Pressable>
  )
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  success: { width: 240, height: 240 },
  h1: { fontSize: 28, fontWeight: "700", textAlign: "center" },
})
