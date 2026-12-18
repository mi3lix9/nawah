// The chat's floating chrome and short motions: glass, swipe to reply, typing dots, scroll-to-bottom, date pill,
// a new message's entrance and the empty chat's animation. Short and subtle on purpose.
import * as Haptics from "expo-haptics"
import LottieView from "lottie-react-native"
import { type ReactNode, useEffect } from "react"
import { I18nManager, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import Animated, {
  FadeIn,
  FadeInUp,
  FadeOut,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
  ZoomOut,
} from "react-native-reanimated"
import { scheduleOnRN } from "react-native-worklets"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { type Colors, useColors } from "../../theme.ts"

/**
 * The theme's page color with a hairline: chrome floating over the wallpaper. Opaque by default: the web's glass
 * blurs what's behind it (`backdrop-filter`), native can't, so any see-through shows the messages under it sharply.
 */
export const glass = (c: Colors, alpha = 1): ViewStyle => ({
  backgroundColor:
    alpha < 1 && /^#[0-9a-f]{6}$/i.test(c.bg)
      ? `${c.bg}${Math.round(alpha * 255)
          .toString(16)
          .padStart(2, "0")}`
      : c.bg,
  // Web `--glass-border`: a 1 px ring of the ink at 9%.
  borderColor: /^#[0-9a-f]{6}$/i.test(c.ink) ? `${c.ink}17` : c.rule,
  borderWidth: 1,
})

export const tap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
export const tick = () => void Haptics.selectionAsync().catch(() => {})

const REPLY_AT = 64

/**
 * Telegram's swipe to reply: drag a message toward the start edge; a reply arrow fades in at the end, one tick at
 * the threshold, and letting go past it replies. Vertical scrolls fail it, so the list still scrolls.
 */
export const SwipeReply = ({
  enabled,
  onReply,
  children,
}: {
  enabled: boolean
  onReply: () => void
  children: ReactNode
}) => {
  const c = useColors()
  const dir = I18nManager.isRTL ? 1 : -1
  const x = useSharedValue(0)
  const armed = useSharedValue(false)
  const pan = usePanGesture({
    enabled,
    activeOffsetX: dir < 0 ? -14 : 14,
    failOffsetX: dir < 0 ? 24 : -24,
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      "worklet"
      const d = Math.max(0, Math.min(e.translationX * dir, REPLY_AT * 1.4))
      x.value = d
      if (d >= REPLY_AT !== armed.value) {
        armed.value = d >= REPLY_AT
        if (armed.value) scheduleOnRN(tick)
      }
    },
    onDeactivate: () => {
      "worklet"
      if (armed.value) scheduleOnRN(onReply)
      armed.value = false
      x.value = withSpring(0, { duration: 260, dampingRatio: 0.9 })
    },
  })
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * dir }] }))
  const icon = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [16, REPLY_AT], [0, 1], "clamp"),
    transform: [{ scale: interpolate(x.value, [16, REPLY_AT], [0.6, 1], "clamp") }],
  }))
  return (
    <View>
      <Animated.View pointerEvents="none" style={[s.replyIcon, glass(c, 0.9), icon]}>
        <Icon name="reply" size={16} color={c.ink2} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={row}>{children}</Animated.View>
      </GestureDetector>
    </View>
  )
}

/**
 * Swiping the chat toward the end edge (anywhere, not only at the edge: the start-edge swipe is the system's Back on
 * Android) calls `onSwipe`; a Bot chat opens its threads drawer with it. The opposite way of swipe to reply.
 */
export const useEndSwipe = (onSwipe: (() => void) | undefined) => {
  const dir = I18nManager.isRTL ? -1 : 1
  const go = () => onSwipe?.()
  return usePanGesture({
    enabled: onSwipe !== undefined,
    activeOffsetX: dir > 0 ? 24 : -24,
    failOffsetX: dir > 0 ? -12 : 12,
    failOffsetY: [-16, 16],
    onDeactivate: (e) => {
      "worklet"
      if (e.translationX * dir > 60) {
        scheduleOnRN(tick)
        scheduleOnRN(go)
      }
    },
  })
}

/**
 * A row that just arrived: my own slides up from the composer, others fade in. Rows already there on open don't
 * move. The list is inverted (drawn upside down), so "up" on screen is FadeInUp's down.
 */
export const Appear = ({ fresh, mine, children }: { fresh: boolean; mine: boolean; children: ReactNode }) => (
  // Always this wrapper, so a row never remounts when it stops being fresh; `entering` only matters at mount.
  <Animated.View entering={fresh ? (mine ? FadeInUp.duration(200) : FadeIn.duration(220)) : undefined}>
    {children}
  </Animated.View>
)

const Dot = ({ color, delay }: { color: string; delay: number }) => {
  const y = useSharedValue(0)
  const still = useReducedMotion()
  useEffect(() => {
    if (still) return
    y.value = withDelay(
      delay,
      withRepeat(withSequence(withTiming(-3, { duration: 260 }), withTiming(0, { duration: 260 })), -1),
    )
  }, [delay, still, y])
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return <Animated.View style={[s.dot, { backgroundColor: color }, style]} />
}

/** Three bouncing dots, as every chat app shows typing. */
export const TypingDots = ({ color }: { color: string }) => (
  <View style={s.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Dot color={color} delay={0} />
    <Dot color={color} delay={130} />
    <Dot color={color} delay={260} />
  </View>
)

/** Back to the newest message, with how many are below; shown while scrolled up. */
export const ScrollDownButton = ({ count, onPress }: { count: number; onPress: () => void }) => {
  const c = useColors()
  return (
    <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(120)} style={s.down}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count > 0 ? t("body.toBottomCount", { count }) : t("body.toBottom")}
        onPress={onPress}
        style={({ pressed }) => [s.downButton, glass(c, 0.94), pressed && { opacity: 0.7 }]}
      >
        <Icon name="chevronDown" size={22} color={c.ink2} />
      </Pressable>
      {count > 0 ? (
        <View style={[s.badge, { backgroundColor: c.accent }]}>
          <Text style={[s.badgeText, { color: c.accentInk }]}>{count > 99 ? "99+" : count}</Text>
        </View>
      ) : null}
    </Animated.View>
  )
}

/** The day of the messages at the top, floating under the header while the list scrolls (Telegram). */
export const DatePill = ({ label, top }: { label: string; top: number }) => {
  const c = useColors()
  return (
    <Animated.View
      pointerEvents="none"
      entering={FadeIn.duration(120)}
      exiting={FadeOut.duration(300)}
      style={[s.pill, { top }]}
    >
      <Text style={[s.pillText, { borderColor: c.rule, backgroundColor: c.bg, color: c.muted }]}>{label}</Text>
    </Animated.View>
  )
}

const SAY_HI = require("../../../assets/lottie/chat-say-hi.json")
const BOT = require("../../../assets/onboarding/s3-bot.json")

/** An empty chat: a small looping animation over "Say hello", on a glass card (Telegram's empty chat). */
export const EmptyChat = ({ words, bot = false }: { words: string; bot?: boolean }) => {
  const c = useColors()
  const still = useReducedMotion()
  return (
    <Animated.View entering={FadeIn.duration(250)} style={[s.empty, glass(c, 0.8)]}>
      <LottieView
        source={bot ? BOT : SAY_HI}
        autoPlay={!still}
        loop
        // The hand-made one takes the theme's colors; the Bot one keeps its own.
        colorFilters={
          bot
            ? undefined
            : [
                { keypath: "bubble-me", color: c.accent },
                { keypath: "bubble-other", color: c.ruleStrong },
                { keypath: "dot", color: c.muted },
              ]
        }
        style={bot ? s.botArt : s.art}
      />
      <Text style={[s.emptyText, { color: c.ink2 }]}>{words}</Text>
    </Animated.View>
  )
}

/** A pressable that pops in from nothing: the send button when there's text. */
export const PopIn = ({ children }: { children: ReactNode }) => (
  <Animated.View entering={ZoomIn.springify().duration(220)} exiting={ZoomOut.duration(140)}>
    {children}
  </Animated.View>
)

const s = StyleSheet.create({
  replyIcon: {
    position: "absolute",
    end: 14,
    top: "50%",
    marginTop: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  // Web `.typing-dots`: 7 px dots, gap-1.
  dots: { flexDirection: "row", alignItems: "center", gap: 4, height: 12 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  down: { position: "absolute", end: 14, bottom: 12 },
  downButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: -6,
    start: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, fontWeight: "700" },
  pill: { position: "absolute", alignSelf: "center" },
  // The day divider's chip (web `DayDivider`), floating.
  pillText: {
    overflow: "hidden",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 2,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  empty: {
    alignSelf: "center",
    alignItems: "center",
    gap: 4,
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingBottom: 18,
    marginVertical: 48,
    maxWidth: 280,
  },
  art: { width: 140, height: 120 },
  botArt: { width: 160, height: 140 },
  emptyText: { fontSize: 15, textAlign: "center" },
})
