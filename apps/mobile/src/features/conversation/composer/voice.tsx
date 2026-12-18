// Voice messages: hold the mic in an empty composer to record, slide toward the start edge to cancel, let go to send.
import { waveformFromSamples } from "@nawah/client"
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from "expo-audio"
import { formatDuration } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { I18nManager, StyleSheet, Text } from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import Animated, {
  FadeIn,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated"
import { scheduleOnRN } from "react-native-worklets"
import { warn } from "../../../components/feel.ts"
import { toast } from "../../../components/toast.tsx"
import { Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import { voiceLevel } from "../attach/logic.ts"
import type { Picked } from "../logic.ts"
import { glass, tap } from "../motion.tsx"

/** Sliding this far toward the start edge cancels. */
const CANCEL_AT = 110
/** Shorter than this is a tap, not a message: Telegram says "hold to record". */
const MIN_MS = 700

export const useVoice = (onRecorded: (voice: Picked) => void) => {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true })
  const [live, setLive] = useState<{ ms: number; level: number } | null>(null)
  const samples = useRef<Array<number>>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const starting = useRef<Promise<boolean> | null>(null)
  /** When recording began: the length is timed here (the recorder's own count can run on from a previous take). */
  const startedAt = useRef(0)
  /** Finger offset toward the start edge, 0…CANCEL_AT+, for the slide-to-cancel hint. */
  const slide = useSharedValue(0)

  const begin = () => {
    tap()
    starting.current = (async () => {
      const perm = await requestRecordingPermissionsAsync()
      if (!perm.granted) {
        toast(t("voice.denied"))
        return false
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      recorder.record()
      startedAt.current = Date.now()
      samples.current = []
      setLive({ ms: 0, level: 0 })
      timer.current = setInterval(() => {
        const st = recorder.getStatus()
        const level = voiceLevel(st.metering)
        samples.current.push(level)
        setLive({ ms: Date.now() - startedAt.current, level })
      }, 100)
      return true
    })().catch((e: Error) => (toast(e.message), false))
  }

  const end = async (send: boolean) => {
    const started = await starting.current
    starting.current = null
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    const ms = started ? Date.now() - startedAt.current : 0
    setLive(null)
    if (!started) return
    await recorder.stop().catch(() => {})
    void setAudioModeAsync({ allowsRecording: false }).catch(() => {})
    const uri = recorder.uri
    if (!send) return warn()
    if (!uri || ms < MIN_MS) return toast(t("voice.hold"))
    onRecorded({
      key: uri,
      uri,
      name: `voice-${Date.now()}.m4a`,
      mime: "audio/mp4",
      kind: "voice",
      durationMs: ms,
      waveform: waveformFromSamples(Float32Array.from(samples.current)),
    })
  }
  useEffect(() => () => void (timer.current && clearInterval(timer.current)), [])
  return { live, slide, begin, end }
}

type Voice = ReturnType<typeof useVoice>

/** The mic in the send circle's place: press and hold. It grows while recording. */
export const MicButton = ({ voice }: { voice: Voice }) => {
  const c = useColors()
  const dir = I18nManager.isRTL ? 1 : -1
  const cancelled = useSharedValue(false)
  const pan = usePanGesture({
    minDistance: 0,
    shouldCancelWhenOutside: false,
    onBegin: () => {
      "worklet"
      cancelled.value = false
      voice.slide.value = 0
      scheduleOnRN(voice.begin)
    },
    onUpdate: (e) => {
      "worklet"
      voice.slide.value = Math.max(0, e.translationX * dir)
      if (!cancelled.value && voice.slide.value > CANCEL_AT) {
        cancelled.value = true
        scheduleOnRN(voice.end, false)
      }
    },
    onFinalize: () => {
      "worklet"
      voice.slide.value = withSpring(0)
      if (!cancelled.value) scheduleOnRN(voice.end, true)
    },
  })
  const recording = voice.live !== null
  const grow = useAnimatedStyle(() => ({
    transform: [
      { translateX: -voice.slide.value * dir * 0.4 },
      { scale: withSpring(recording ? 1.5 : 1, { damping: 14 }) },
    ],
  }))
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={t("voice.record")}
        accessibilityHint={t("voice.hint")}
        style={[s.mic, recording ? { backgroundColor: c.accent } : glass(c), grow]}
      >
        <Icon name="mic" size={20} color={recording ? c.accentInk : c.ink2} />
      </Animated.View>
    </GestureDetector>
  )
}

/** In the pill while recording: a pulsing dot, the time, and "‹ Slide to cancel" that follows the finger. */
export const RecordingStrip = ({ ms, slide }: { ms: number; slide: SharedValue<number> }) => {
  const c = useColors()
  const dir = I18nManager.isRTL ? 1 : -1
  const pulse = useSharedValue(1)
  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.25, { duration: 600 }), -1, true)
  }, [pulse])
  const dot = useAnimatedStyle(() => ({ opacity: pulse.value }))
  const hint = useAnimatedStyle(() => ({
    transform: [{ translateX: slide.value * dir }],
    opacity: interpolate(slide.value, [0, CANCEL_AT], [1, 0.2], "clamp"),
  }))
  return (
    <Animated.View entering={FadeIn.duration(120)} style={s.strip} accessibilityLiveRegion="polite">
      <Animated.View style={[s.dot, { backgroundColor: c.danger }, dot]} />
      <Text style={[s.time, { color: c.ink }]}>{formatDuration(ms)}</Text>
      <Animated.View style={[s.hint, hint]}>
        <Icon name="back" size={14} color={c.muted} />
        <Text style={[s.hintText, { color: c.muted }]}>{t("voice.slideCancel")}</Text>
      </Animated.View>
    </Animated.View>
  )
}

const s = StyleSheet.create({
  mic: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  strip: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36, paddingHorizontal: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  time: { fontSize: 15, fontVariant: ["tabular-nums"], minWidth: 44 },
  hint: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  hintText: { fontSize: 14 },
})
