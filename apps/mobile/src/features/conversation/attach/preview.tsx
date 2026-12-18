// What goes out, before it goes: photos and videos large (swipe), files as rows, each with × to drop it; then the
// caption and send. Photos and files go as separate messages, so this shows one kind at a time.
import { formatBytes, formatDuration } from "@nawah/client"
import { Image } from "expo-image"
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import Animated, { FadeOut, LinearTransition } from "react-native-reanimated"
import { Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import type { Picked } from "../logic.ts"

export const Preview = (p: { items: ReadonlyArray<Picked>; onRemove: (item: Picked) => void; visual: boolean }) => {
  const c = useColors()
  const { width } = useWindowDimensions()
  if (p.visual)
    return (
      <FlatList
        data={p.items}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(x) => x.key}
        renderItem={({ item, index }) => (
          <View style={[s.page, { width }]}>
            <View style={[s.frame, { backgroundColor: c.surface2 }]}>
              <Image source={{ uri: item.uri }} style={s.fill} contentFit="contain" />
              {item.mime.startsWith("video/") ? (
                <View style={s.videoTag}>
                  <Icon name="play" size={14} color="#ffffff" />
                  {item.durationMs ? <Text style={s.videoText}>{formatDuration(item.durationMs)}</Text> : null}
                </View>
              ) : null}
              <Text style={s.count}>{t("content.ofCount", { at: index + 1, count: p.items.length })}</Text>
              <Remove item={item} onRemove={p.onRemove} />
            </View>
          </View>
        )}
      />
    )
  return (
    <View style={s.files}>
      {p.items.map((item) => (
        <Animated.View
          key={item.key}
          layout={LinearTransition.duration(160)}
          exiting={FadeOut.duration(120)}
          style={[s.file, { backgroundColor: c.surface, borderColor: c.rule }]}
        >
          <View style={[s.fileIcon, { backgroundColor: c.accent }]}>
            <Icon name={item.mime.startsWith("audio/") ? "music" : "file"} size={20} color={c.accentInk} />
          </View>
          <View style={s.flex}>
            <Text numberOfLines={1} ellipsizeMode="middle" style={[s.name, { color: c.ink }]}>
              {item.name}
            </Text>
            {item.size !== undefined ? (
              <Text style={[s.size, { color: c.muted }]}>{formatBytes(item.size)}</Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("attach.remove", { name: item.name })}
            hitSlop={8}
            onPress={() => p.onRemove(item)}
            style={s.close}
          >
            <Icon name="close" size={18} color={c.muted} />
          </Pressable>
        </Animated.View>
      ))}
    </View>
  )
}

const Remove = ({ item, onRemove }: { item: Picked; onRemove: (item: Picked) => void }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={t("attach.remove", { name: item.name })}
    hitSlop={8}
    onPress={() => onRemove(item)}
    style={s.remove}
  >
    <Icon name="close" size={18} color="#ffffff" />
  </Pressable>
)

const s = StyleSheet.create({
  page: { flex: 1, padding: 16 },
  frame: { flex: 1, borderRadius: 16, overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  remove: {
    position: "absolute",
    top: 10,
    end: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  count: {
    position: "absolute",
    top: 14,
    start: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: "hidden",
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "600",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  videoTag: {
    position: "absolute",
    bottom: 12,
    start: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  videoText: { color: "#ffffff", fontSize: 13, fontVariant: ["tabular-nums"] },
  files: { padding: 16, gap: 8 },
  file: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fileIcon: { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 15, fontWeight: "500" },
  size: { fontSize: 13 },
  close: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, minWidth: 0 },
})
