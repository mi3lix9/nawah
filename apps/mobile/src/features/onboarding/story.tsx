import { useEffect, useRef, useState } from "react"
import { AccessibilityInfo, Animated, Easing, I18nManager, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Avatar, BotBadge, Button, Icon, StatusDot } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { type Colors, radius, useColors } from "../../theme.ts"
import { storyStep, storyTap } from "./logic.ts"

const SLIDE_MS = 5000
const SLIDES = ["s1", "s2", "s3", "s4"] as const

/** A grey line standing in for text in the mocks. */
const Line = ({ w, c }: { w: number; c: string }) => <View style={[s.line, { width: w, backgroundColor: c }]} />

const Visual = ({ slide, c }: { slide: (typeof SLIDES)[number]; c: Colors }) => {
  switch (slide) {
    case "s1":
      return (
        <View style={s.visual}>
          <View style={s.row}>
            <Avatar name="Team" color={c.accent} shape="square" size={36} />
            <View style={[s.bubble, { backgroundColor: c.surface2 }]}>
              <Line w={140} c={c.ruleStrong} />
              <Line w={90} c={c.ruleStrong} />
            </View>
          </View>
          <View style={[s.bubble, s.mine, { backgroundColor: c.bubbleMe }]}>
            <Line w={120} c={c.ruleStrong} />
          </View>
          <View style={s.row}>
            <Avatar name="Sara" color={c.ok} size={36} dot="online" />
            <View style={[s.bubble, { backgroundColor: c.surface2 }]}>
              <Line w={100} c={c.ruleStrong} />
            </View>
          </View>
        </View>
      )
    case "s2":
      return (
        <View style={[s.visual, s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>
          <View style={s.row}>
            <Avatar name="Omar" color={c.warn} size={32} />
            <View style={s.gap}>
              <Line w={150} c={c.ruleStrong} />
              <Line w={110} c={c.ruleStrong} />
            </View>
          </View>
          <View style={[s.thread, { borderColor: c.accent }]}>
            <View style={s.row}>
              <Text style={[s.mention, { color: c.mention, backgroundColor: c.accentSoft }]}>@sara</Text>
              <Line w={80} c={c.ruleStrong} />
            </View>
            <View style={s.row}>
              <Icon name="thread" size={16} color={c.accent} />
              <Text style={[s.small, { color: c.accent }]}>{t("replies.count", { count: 3 })}</Text>
            </View>
          </View>
        </View>
      )
    case "s3":
      return (
        <View style={[s.visual, s.center]}>
          <Avatar name="Bot" color={c.bot} size={96} bot dot="working" />
          <BotBadge />
          <View style={[s.chip, { backgroundColor: c.surface2, borderColor: c.rule }]}>
            <Icon name="laptop" size={16} color={c.ink2} />
            <StatusDot dot="working" size={8} />
            <Icon name="terminal" size={16} color={c.ink2} />
          </View>
        </View>
      )
    case "s4":
      return (
        <View style={[s.visual, s.card, { backgroundColor: c.bg, borderColor: c.warn }]}>
          <View style={s.row}>
            <Icon name="shield" size={20} color={c.warn} />
            <Line w={160} c={c.ruleStrong} />
          </View>
          <View style={[s.code, { backgroundColor: c.surface2 }]}>
            <Icon name="terminal" size={14} color={c.muted} />
            <Line w={130} c={c.ruleStrong} />
          </View>
          <View style={s.row} importantForAccessibility="no-hide-descendants">
            <View style={[s.fake, { backgroundColor: c.accent }]}>
              <Text style={[s.fakeText, { color: c.accentInk }]}>{t("approval.allowOnce")}</Text>
            </View>
            <View style={[s.fake, { borderColor: c.ruleStrong, borderWidth: 1 }]}>
              <Text style={[s.fakeText, { color: c.danger }]}>{t("approval.deny")}</Text>
            </View>
          </View>
        </View>
      )
  }
}

/** The signed-out welcome: Instagram-style story slides with the account buttons always below. */
export const Story = (p: { onSignUp: () => void; onSignIn: () => void }) => {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reduce, setReduce] = useState(false)
  const [width, setWidth] = useState(1)
  const progress = useRef(new Animated.Value(0)).current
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
        <Visual slide={slide} c={c} />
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
  visual: { alignSelf: "center", gap: 12, minHeight: 200, justifyContent: "center" },
  center: { alignItems: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  gap: { gap: 6 },
  bubble: { gap: 6, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { alignSelf: "flex-end" },
  line: { height: 8, borderRadius: 4 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, width: 280 },
  thread: { borderStartWidth: 2, paddingStart: 12, gap: 8, marginStart: 16 },
  mention: { fontSize: 14, fontWeight: "600", borderRadius: 6, paddingHorizontal: 4, overflow: "hidden" },
  small: { fontSize: 14, fontWeight: "600" },
  chip: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 999, padding: 8 },
  code: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 8, padding: 10 },
  fake: { flex: 1, height: 36, borderRadius: radius, alignItems: "center", justifyContent: "center" },
  fakeText: { fontSize: 14, fontWeight: "600" },
  copy: { gap: 8 },
  h1: { fontSize: 28, fontWeight: "700", textAlign: "center" },
  sub: { fontSize: 16, lineHeight: 22, textAlign: "center" },
  actions: { gap: 8, paddingHorizontal: 24 },
})
