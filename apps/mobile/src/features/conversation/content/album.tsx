// Photos and videos: Telegram's mosaic in the bubble, and a full-screen viewer with swipe, pinch zoom and a player.
import { albumLayout, formatDuration } from "@nawah/client"
import type { Media } from "@nawah/contracts"
import { Image } from "expo-image"
import { useVideoPlayer, VideoView } from "expo-video"
import { memo, useState } from "react"
import {
  FlatList,
  I18nManager,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import {
  GestureDetector,
  GestureHandlerRootView,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler"
import { scheduleOnRN } from "react-native-worklets"
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated"
import { SafeAreaView } from "react-native-safe-area-context"
import { Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import { useMediaUrl } from "./url.ts"

/** The album's width in the bubble (web: 20 rem less the bubble's padding). */
export const ALBUM_WIDTH = 264
const GAP = 2

const ratioOf = (m: Media) => (m.width && m.height ? m.width / m.height : 1)

export const Album = ({ items }: { items: ReadonlyArray<Media> }) => {
  const [open, setOpen] = useState<number | null>(null)
  const rows = albumLayout(items.map(ratioOf))
  return (
    <View accessibilityLabel={t("content.album", { count: items.length })} style={s.album}>
      {rows.map((row, r) => (
        <View key={r} style={[s.row, { height: row.height * ALBUM_WIDTH }]}>
          {row.tiles.map((tile) => (
            <Tile
              key={tile.index}
              m={items[tile.index]!}
              width={tile.width * ALBUM_WIDTH - (row.tiles.length > 1 ? GAP : 0)}
              onPress={() => setOpen(tile.index)}
            />
          ))}
        </View>
      ))}
      {open !== null ? <Viewer items={items} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  )
}

const Tile = ({ m, width, onPress }: { m: Media; width: number; onPress: () => void }) => {
  const c = useColors()
  const url = useMediaUrl(m.id)
  const video = m.kind === "video"
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={video ? t("content.video") : t("content.photo")}
      onPress={onPress}
      style={[s.tile, { width, backgroundColor: c.surface2 }]}
    >
      {/* A video's first frame comes from its own player; until then the tile is the surface with a play button. */}
      {url && !video ? <Image source={{ uri: url }} style={s.fill} contentFit="cover" transition={150} /> : null}
      {url && video ? <VideoFrame url={url} /> : null}
      {video ? (
        <>
          <View style={s.playMark}>
            <Icon name="play" size={22} color="#ffffff" />
          </View>
          {m.durationMs !== null ? <Text style={s.duration}>{formatDuration(m.durationMs)}</Text> : null}
        </>
      ) : null}
    </Pressable>
  )
}

/** A paused player as the poster: its first frame, no controls. */
const VideoFrame = ({ url }: { url: string }) => {
  const player = useVideoPlayer(url, (p) => {
    p.muted = true
  })
  return <VideoView player={player} style={s.fill} contentFit="cover" nativeControls={false} pointerEvents="none" />
}

/** Full screen, black: swipe between items, pinch or double-tap a photo to zoom, a video plays with controls. */
export const Viewer = (p: { items: ReadonlyArray<Media>; start: number; onClose: () => void }) => {
  const { width } = useWindowDimensions()
  const [at, setAt] = useState(p.start)
  const [zoomed, setZoomed] = useState(false)
  const zoomedNow = useSharedValue(false)
  return (
    <Modal visible animationType="fade" onRequestClose={p.onClose} statusBarTranslucent>
      <GestureHandlerRootView style={s.viewer}>
        <StatusBar barStyle="light-content" />
        <FlatList
          data={p.items}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          initialScrollIndex={p.start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(m) => m.id}
          onMomentumScrollEnd={(e) => setAt(Math.round(Math.abs(e.nativeEvent.contentOffset.x) / width))}
          renderItem={({ item, index }) => (
            <View style={{ width, flex: 1, overflow: "hidden" }}>
              {item.kind === "video" ? (
                <ViewerVideo m={item} active={index === at} />
              ) : (
                <ZoomImage m={item} zoomed={zoomedNow} onZoom={setZoomed} />
              )}
            </View>
          )}
        />
        <SafeAreaView style={s.viewerBar} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("page.close")}
            onPress={p.onClose}
            hitSlop={10}
            style={s.viewerClose}
          >
            <Icon name="close" size={22} color="#ffffff" />
          </Pressable>
          {p.items.length > 1 ? (
            <Text style={s.viewerCount}>{t("content.ofCount", { at: at + 1, count: p.items.length })}</Text>
          ) : null}
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  )
}

const ViewerVideo = ({ m, active }: { m: Media; active: boolean }) => {
  const url = useMediaUrl(m.id)
  return url ? <Player url={url} active={active} /> : null
}

const Player = ({ url, active }: { url: string; active: boolean }) => {
  const player = useVideoPlayer(url)
  if (!active) player.pause()
  return <VideoView player={player} style={s.fill} contentFit="contain" nativeControls />
}

const clamp = (v: number, lo: number, hi: number) => {
  "worklet"
  return Math.min(hi, Math.max(lo, v))
}

/**
 * Pinch to 1–4×, pan while zoomed, double-tap toggles 2×; back at 1× the list swipes again. `zoomed` is a shared value
 * and the component is memoized: a zoom never re-renders it (a re-render after a gesture makes Reanimated warn).
 */
const ZoomImage = memo(function ZoomImage({
  m,
  zoomed,
  onZoom,
}: {
  m: Media
  zoomed: SharedValue<boolean>
  onZoom: (zoomed: boolean) => void
}) {
  const url = useMediaUrl(m.id)
  const scale = useSharedValue(1)
  const base = useSharedValue(1)
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const from = useSharedValue({ x: 0, y: 0 })
  const settle = (next: number) => {
    "worklet"
    scale.value = withTiming(next)
    base.value = next
    if (next === 1) {
      x.value = withTiming(0)
      y.value = withTiming(0)
    }
    zoomed.value = next > 1
    scheduleOnRN(onZoom, next > 1)
  }
  const pinch = usePinchGesture({
    onUpdate: (e) => {
      "worklet"
      scale.value = clamp(base.value * e.scale, 1, 4)
    },
    onDeactivate: () => {
      "worklet"
      settle(scale.value < 1.05 ? 1 : scale.value)
    },
  })
  const pan = usePanGesture({
    // At 1× the list takes the swipe.
    enabled: zoomed,
    onActivate: () => {
      "worklet"
      from.value = { x: x.value, y: y.value }
    },
    onUpdate: (e) => {
      "worklet"
      x.value = from.value.x + e.translationX
      y.value = from.value.y + e.translationY
    },
  })
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      "worklet"
      settle(base.value > 1 ? 1 : 2)
    },
  })
  const gesture = useSimultaneousGestures(pinch, useExclusiveGestures(doubleTap, pan))
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }))
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[s.fill, style]}>
        {url ? <Image source={{ uri: url }} style={s.fill} contentFit="contain" accessibilityLabel={m.name} /> : null}
      </Animated.View>
    </GestureDetector>
  )
})

const s = StyleSheet.create({
  // Inside the bubble's padding: a little bleed so the mosaic reads as the bubble's top, as on the web.
  album: { width: ALBUM_WIDTH, gap: GAP, borderRadius: 8, overflow: "hidden" },
  row: { flexDirection: "row", gap: GAP },
  tile: { overflow: "hidden" },
  fill: { flex: 1, width: "100%", height: "100%" },
  playMark: {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: 44,
    height: 44,
    marginTop: -22,
    marginLeft: -22,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  duration: {
    position: "absolute",
    top: 6,
    start: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    overflow: "hidden",
    color: "#ffffff",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  viewer: { flex: 1, backgroundColor: "#000000" },
  viewerBar: {
    position: "absolute",
    top: 0,
    start: 0,
    end: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 8,
  },
  viewerClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  viewerCount: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    writingDirection: I18nManager.isRTL ? "rtl" : "ltr",
  },
})
