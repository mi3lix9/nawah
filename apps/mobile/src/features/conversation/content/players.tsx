// Voice and audio: play/pause, then a waveform (voice) or the name and a progress line (audio), and the length.
// The player loads on the first tap, so a long chat doesn't open one per message.
import { formatDuration } from "@nawah/client"
import { WAVEFORM_BARS, type Media } from "@nawah/contracts"
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio"
import { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSession } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import { fillOn, tint } from "./tint.ts"
import { resolveMediaUrl } from "./url.ts"

const usePlayback = (m: Media) => {
  const session = useSession()
  const player = useAudioPlayer(null, { updateInterval: 100 })
  const status = useAudioPlayerStatus(player)
  const [loaded, setLoaded] = useState(false)
  const toggle = async () => {
    if (status.playing) return player.pause()
    if (!loaded) {
      try {
        player.replace({ uri: await resolveMediaUrl(session, m.id) })
        setLoaded(true)
      } catch (e) {
        return toast((e as Error).message)
      }
    } else if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
      await player.seekTo(0)
    }
    player.play()
  }
  const durationMs = m.durationMs ?? Math.round(status.duration * 1000)
  const atMs = Math.round(status.currentTime * 1000)
  const share = loaded && durationMs > 0 ? Math.min(1, atMs / durationMs) : 0
  return {
    playing: status.playing,
    toggle,
    share,
    // A file picked without its length shows none until the player knows it.
    label: status.playing || share > 0 ? formatDuration(atMs) : durationMs > 0 ? formatDuration(durationMs) : "",
  }
}

const PlayButton = (p: { playing: boolean; onPress: () => void; ink: string; mine: boolean }) => {
  const c = useColors()
  const { fill: bg, on: fg } = fillOn(c, p.mine)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.playing ? t("content.pause") : t("content.play")}
      onPress={p.onPress}
      style={({ pressed }) => [s.play, { backgroundColor: bg }, pressed && { opacity: 0.8 }]}
    >
      <Icon name={p.playing ? "pause" : "play"} size={22} color={fg} />
    </Pressable>
  )
}

export const VoicePlayer = ({ m, ink, mine }: { m: Media; ink: string; mine: boolean }) => {
  const c = useColors()
  const p = usePlayback(m)
  const bars = m.waveform && m.waveform.length > 0 ? m.waveform : Array.from({ length: WAVEFORM_BARS }, () => 4)
  const played = Math.round(p.share * bars.length)
  const on = fillOn(c, mine).fill
  return (
    <View accessibilityLabel={t("content.voice", { time: p.label })} style={s.row}>
      <PlayButton playing={p.playing} onPress={() => void p.toggle()} ink={ink} mine={mine} />
      <View style={s.words}>
        <View style={s.wave}>
          {/* Telegram draws every other bar at phone width: 32 bars of 3 px. */}
          {bars
            .filter((_, i) => i % 2 === 0)
            .map((v, i) => (
              <View
                key={i}
                style={[
                  s.bar,
                  { height: 3 + (Math.max(v, bars[i * 2 + 1] ?? 0) / 31) * 17 },
                  { backgroundColor: i * 2 < played ? on : tint(on, 0.35) },
                ]}
              />
            ))}
        </View>
        <Text style={[s.time, { color: ink }]}>{p.label}</Text>
      </View>
    </View>
  )
}

export const AudioPlayer = ({ m, ink, mine }: { m: Media; ink: string; mine: boolean }) => {
  const c = useColors()
  const p = usePlayback(m)
  const on = fillOn(c, mine).fill
  return (
    <View accessibilityLabel={`${m.name}, ${p.label}`} style={s.row}>
      <PlayButton playing={p.playing} onPress={() => void p.toggle()} ink={ink} mine={mine} />
      <View style={s.words}>
        <Text numberOfLines={1} style={[s.name, { color: ink }]}>
          {m.name}
        </Text>
        <View style={[s.track, { backgroundColor: tint(on, 0.25) }]}>
          <View style={[s.fillTrack, { width: `${p.share * 100}%`, backgroundColor: on }]} />
        </View>
        <Text style={[s.time, { color: ink }]}>{p.label}</Text>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, width: 240, paddingVertical: 2 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0, gap: 3 },
  wave: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 20 },
  bar: { width: 3, borderRadius: 2 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  track: { height: 3, borderRadius: 2, overflow: "hidden" },
  fillTrack: { height: 3 },
  time: { fontSize: 12, lineHeight: 16, opacity: 0.75, fontVariant: ["tabular-nums"] },
})
