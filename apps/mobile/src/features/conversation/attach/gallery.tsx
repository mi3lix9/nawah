// The Gallery tab: the camera tile, then recent photos and videos in 3 columns, each with a numbered select circle.
import { formatDuration } from "@nawah/client"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import * as MediaLibrary from "expo-media-library/legacy"
import { useEffect, useState } from "react"
import { FlatList, I18nManager, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import Animated, { ZoomIn, ZoomOut } from "react-native-reanimated"
import { Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import type { Picked } from "../logic.ts"
import { tick } from "../motion.tsx"
import { mimeOf } from "./logic.ts"

const PAGE = 60
/**
 * Telegram keeps the camera icon and select circle top-right and a video's length bottom-left in RTL too (design-refs).
 * React Native on Android swaps left and right in RTL, so these name the side that lands there.
 */
const RIGHT = I18nManager.isRTL ? "left" : "right"
const LEFT = I18nManager.isRTL ? "right" : "left"
const GAP = 2

const pickedOf = (a: MediaLibrary.Asset): Picked => ({
  key: a.id,
  uri: a.uri,
  name: a.filename,
  mime: mimeOf(a.filename, a.mediaType === "video" ? "video" : "photo"),
  width: a.width,
  height: a.height,
  durationMs: a.mediaType === "video" ? Math.round(a.duration * 1000) : null,
})

/** What the system pickers (camera, Android's photo picker) give back. */
export const pickedFromPicker = (a: ImagePicker.ImagePickerAsset): Picked => {
  const video = a.type === "video"
  const name = a.fileName ?? a.uri.split("/").pop() ?? (video ? "video.mp4" : "photo.jpg")
  return {
    key: a.assetId ?? a.uri,
    uri: a.uri,
    name,
    mime: a.mimeType ?? mimeOf(name, video ? "video" : "photo"),
    width: a.width,
    height: a.height,
    durationMs: video ? (a.duration ?? null) : null,
  }
}

export type Album = { readonly id: string; readonly title: string } | null

export const useAlbums = (granted: boolean) => {
  const [albums, setAlbums] = useState<ReadonlyArray<MediaLibrary.Album>>([])
  useEffect(() => {
    if (!granted) return
    MediaLibrary.getAlbumsAsync().then(
      (list) => setAlbums(list.filter((a) => a.assetCount > 0).sort((a, b) => b.assetCount - a.assetCount)),
      () => {},
    )
  }, [granted])
  return albums
}

/** Asks for the photo library once; Expo Go or a refusal leaves only the system picker. */
export const useLibraryAccess = () => {
  const [granted, setGranted] = useState<boolean | null>(null)
  useEffect(() => {
    MediaLibrary.requestPermissionsAsync(false, ["photo", "video"]).then(
      (r) => setGranted(r.granted),
      () => setGranted(false),
    )
  }, [])
  return granted
}

export const Gallery = (p: {
  granted: boolean | null
  album: Album
  selected: ReadonlyArray<Picked>
  onToggle: (item: Picked) => void
  /** The camera or the system picker gave files: they go straight to the preview. */
  onPicked: (items: ReadonlyArray<Picked>) => void
  /** Scrolling only once full screen; at half height a drag moves the sheet. */
  scrollEnabled: boolean
  onPreview: (item: Picked) => void
}) => {
  const c = useColors()
  const { width } = useWindowDimensions()
  const size = (width - GAP * 2) / 3
  const [assets, setAssets] = useState<ReadonlyArray<MediaLibrary.Asset>>([])
  const [after, setAfter] = useState<string | undefined>(undefined)
  const [more, setMore] = useState(true)
  const albumId = p.album?.id

  const load = (from: string | undefined) =>
    MediaLibrary.getAssetsAsync({
      first: PAGE,
      after: from,
      mediaType: ["photo", "video"],
      sortBy: [[MediaLibrary.SortBy.creationTime, false]],
      ...(albumId && { album: albumId }),
    }).then(
      (page) => {
        setAssets((a) => (from ? [...a, ...page.assets] : page.assets))
        setAfter(page.endCursor)
        setMore(page.hasNextPage)
      },
      () => setMore(false),
    )
  useEffect(() => {
    if (p.granted) void load(undefined)
  }, [p.granted, albumId]) // eslint-disable-line react-hooks/exhaustive-deps

  const camera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync().catch(() => null)
    if (!perm?.granted) return
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images", "videos"], quality: 0.9 })
    if (!r.canceled) p.onPicked(r.assets.map(pickedFromPicker))
  }
  const system = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 0.9,
    })
    if (!r.canceled) p.onPicked(r.assets.map(pickedFromPicker))
  }

  type Cell = { type: "camera" } | { type: "system" } | { type: "asset"; asset: MediaLibrary.Asset }
  const cells: ReadonlyArray<Cell> = [
    { type: "camera" },
    // Without library access (or with nothing in it) the system picker stands in for the grid.
    ...(p.granted && assets.length > 0 ? [] : [{ type: "system" } as const]),
    ...assets.map((asset) => ({ type: "asset", asset }) as const),
  ]
  return (
    <FlatList
      data={cells}
      numColumns={3}
      scrollEnabled={p.scrollEnabled}
      keyExtractor={(x) => (x.type === "asset" ? x.asset.id : x.type)}
      columnWrapperStyle={s.gap}
      contentContainerStyle={s.gap}
      onEndReachedThreshold={0.5}
      onEndReached={() => more && after && void load(after)}
      renderItem={({ item }) => {
        if (item.type === "camera")
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("attach.camera")}
              onPress={() => void camera()}
              style={[s.cell, { width: size, height: size, backgroundColor: "#1f2427" }]}
            >
              <View style={s.cameraIcon}>
                <Icon name="camera" size={28} color="#ffffff" />
              </View>
            </Pressable>
          )
        if (item.type === "system")
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("attach.openGallery")}
              onPress={() => void system()}
              style={[s.cell, s.center, { width: size, height: size, backgroundColor: c.surface2 }]}
            >
              <Icon name="gallery" size={28} color={c.accent} />
              <Text style={[s.systemText, { color: c.ink2 }]}>{t("attach.openGallery")}</Text>
            </Pressable>
          )
        const a = item.asset
        const picked = pickedOf(a)
        const n = p.selected.findIndex((x) => x.key === a.id)
        return (
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityState={{ selected: n >= 0 }}
            accessibilityLabel={a.mediaType === "video" ? t("content.video") : t("content.photo")}
            onPress={() => p.onPreview(picked)}
            style={[s.cell, { width: size, height: size, backgroundColor: c.surface2 }]}
          >
            <Image
              source={{ uri: a.uri }}
              style={[s.fill, n >= 0 && s.picked]}
              contentFit="cover"
              recyclingKey={a.id}
            />
            {a.mediaType === "video" ? (
              <View style={s.duration}>
                <Icon name="play" size={12} color="#ffffff" />
                <Text style={s.durationText}>{formatDuration(a.duration * 1000)}</Text>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: n >= 0 }}
              accessibilityLabel={t("attach.select")}
              hitSlop={10}
              onPress={() => {
                tick()
                p.onToggle(picked)
              }}
              style={s.circleSlot}
            >
              {n >= 0 ? (
                <Animated.View
                  entering={ZoomIn.duration(140)}
                  exiting={ZoomOut.duration(100)}
                  style={[s.circle, { backgroundColor: c.accent, borderColor: "#ffffff" }]}
                >
                  <Text style={s.number}>{n + 1}</Text>
                </Animated.View>
              ) : (
                <View style={[s.circle, s.empty]} />
              )}
            </Pressable>
          </Pressable>
        )
      }}
    />
  )
}

const s = StyleSheet.create({
  gap: { gap: GAP },
  cell: { overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center", gap: 6, padding: 8 },
  fill: { width: "100%", height: "100%" },
  picked: { transform: [{ scale: 0.86 }], borderRadius: 4 },
  cameraIcon: { position: "absolute", top: 10, [RIGHT]: 10 },
  systemText: { fontSize: 12, textAlign: "center" },
  circleSlot: { position: "absolute", top: 6, [RIGHT]: 6, width: 26, height: 26 },
  circle: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  empty: { borderColor: "#ffffff", backgroundColor: "rgba(0,0,0,0.18)" },
  number: { color: "#ffffff", fontSize: 13, fontWeight: "700" },
  duration: {
    position: "absolute",
    bottom: 6,
    [LEFT]: 6,
    direction: "ltr",
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  durationText: { color: "#ffffff", fontSize: 12, fontVariant: ["tabular-nums"] },
})
