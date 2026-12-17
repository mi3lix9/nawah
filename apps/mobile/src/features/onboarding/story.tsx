import LottieView from "lottie-react-native"
import { useEffect, useRef, useState } from "react"
import { AccessibilityInfo, Animated, Easing, I18nManager, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Button } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { storyStep, storyTap } from "./logic.ts"

const SLIDE_MS = 5000
const SLIDES = ["s1", "s2", "s3", "s4"] as const

// LottieFiles art, one per slide (assets/onboarding/CREDITS.md). Its colours are baked in.
const ART = {
  s1: require("../../../assets/onboarding/s1-chats.json"),
  s2: require("../../../assets/onboarding/s2-threads.json"),
  s3: require("../../../assets/onboarding/s3-bot.json"),
  s4: require("../../../assets/onboarding/s4-approve.json"),
}
/** The frame shown, still, under reduce motion. */
const STILL = 0.5

/** The signed-out welcome: Instagram-style story slides with the account buttons always below. */
export const Story = (p: { onSignUp: () => void; onSignIn: () => void }) => {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reduce, setReduce] = useState(false)
  const [width, setWidth] = useState(1)
  const progress = useRef(new Animated.Value(0)).current
  const art = useRef<LottieView>(null)
  const shown = useRef(-1)
  const last = SLIDES.length - 1

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce)
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce)
    return () => sub.remove()
  }, [])

  // Fill the current bar, then go on; a pause stops it where it is and the next run picks up from there.
  useEffect(() => {
    if (shown.current !== i) {
      shown.current = i
      progress.setValue(0)
    }
    if (reduce) {
      progress.setValue(1)
      return
    }
    if (paused) return
    let anim: Animated.CompositeAnimation | null = null
    progress.stopAnimation((v) => {
      anim = Animated.timing(progress, {
        toValue: 1,
        duration: SLIDE_MS * (1 - v),
        easing: Easing.linear,
        useNativeDriver: false,
      })
      anim.start(({ finished }) => finished && i < last && setI(i + 1))
    })
    return () => anim?.stop()
  }, [i, paused, reduce])

  // Holding the story holds the art too.
  useEffect(() => {
    if (reduce) return
    if (paused) art.current?.pause()
    else art.current?.resume()
  }, [paused, reduce])

  const go = (delta: number) => setI((n) => storyStep(n, delta, SLIDES.length))
  const slide = SLIDES[i]!

  return (
    <View style={[s.screen, { backgroundColor: c.surface, paddingTop: insets.top + 8 }]}>
      <View style={s.bars}>
        {SLIDES.map((k, n) => (
          <View key={k} style={[s.bar, { backgroundColor: c.ruleStrong }]}>
            <Animated.View
              style={[
                s.fill,
                { backgroundColor: c.ink },
                n < i
                  ? { width: "100%" }
                  : n === i
                    ? { width: progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }
                    : { width: 0 },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={s.top}>
        {i < last ? (
          <Text accessibilityRole="button" onPress={() => setI(last)} style={[s.skip, { color: c.muted }]}>
            {t("onboard.skip")}
          </Text>
        ) : null}
      </View>
      <Pressable
        style={s.body}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onPress={(e) => go(storyTap(e.nativeEvent.locationX, width, I18nManager.isRTL))}
        onLongPress={() => setPaused(true)}
        onPressOut={() => setPaused(false)}
        delayLongPress={250}
        accessibilityRole="adjustable"
        accessibilityLabel={`${t(`onboard.${slide}.title`)}. ${t(`onboard.${slide}.body`)}`}
        accessibilityValue={{ min: 1, max: SLIDES.length, now: i + 1 }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => go(e.nativeEvent.actionName === "increment" ? 1 : -1)}
      >
        <LottieView
          ref={art}
          key={slide}
          source={ART[slide]}
          autoPlay={!reduce}
          loop
          {...(reduce ? { progress: STILL } : {})}
          style={s.art}
        />
        <View style={s.copy}>
          <Text style={[s.h1, { color: c.ink }]}>{t(`onboard.${slide}.title`)}</Text>
          <Text style={[s.sub, { color: c.muted }]}>{t(`onboard.${slide}.body`)}</Text>
        </View>
      </Pressable>
      <View style={[s.actions, { paddingBottom: insets.bottom + 16 }]}>
        <Button label={t("onboard.getStarted")} onPress={p.onSignUp} />
        <Button kind="plain" label={t("onboard.haveAccount")} onPress={p.onSignIn} />
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  bars: { flexDirection: "row", gap: 4, paddingHorizontal: 12 },
  bar: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  fill: { height: 3 },
  top: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 16, height: 40, alignItems: "center" },
  skip: { fontSize: 15, fontWeight: "600", padding: 8 },
  body: { flex: 1, justifyContent: "center", gap: 32, paddingHorizontal: 24 },
  art: { alignSelf: "center", width: 240, height: 240 },
  copy: { gap: 8 },
  h1: { fontSize: 28, fontWeight: "700", textAlign: "center" },
  sub: { fontSize: 16, lineHeight: 22, textAlign: "center" },
  actions: { gap: 8, paddingHorizontal: 24 },
})
