// Telegram's attach sheet (design-refs/telegram-attach-*.png), drawn with Nawah's tokens: it opens at half height
// over the chat and drags to full screen (then "Gallery ▾" picks an album) or down to close. The tab bar at the foot
// scrolls sideways; once something is picked it becomes the caption and send bar.
import { allowedAttachTabs, type AttachTab, attachInitial, attachReduce, type Store } from "@nawah/client"
import { MAX_BODY, type NewContent } from "@nawah/contracts"
import * as DocumentPicker from "expo-document-picker"
import { useEffect, useReducer, useState } from "react"
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native"
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler"
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  interpolate,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated"
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context"
import { scheduleOnRN } from "react-native-worklets"
import { toast } from "../../../components/toast.tsx"
import { Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import type { Picked } from "../logic.ts"
import { glass, tap, tick } from "../motion.tsx"
import { ContactForm, LocationForm, PollForm, TodoForm } from "./forms.tsx"
import { type Album, Gallery, useAlbums, useLibraryAccess } from "./gallery.tsx"
import { isAlbumPick, mimeOf } from "./logic.ts"
import { Preview } from "./preview.tsx"

export interface AttachSend {
  readonly body: string
  readonly files?: ReadonlyArray<Picked>
  readonly content?: NewContent
}

const TABS = {
  gallery: { icon: "gallery", label: "attach.gallery" },
  file: { icon: "file", label: "attach.file" },
  location: { icon: "location", label: "attach.location" },
  poll: { icon: "poll", label: "attach.poll" },
  todo: { icon: "todo", label: "attach.todo" },
  contact: { icon: "contact", label: "attach.contact" },
  audio: { icon: "music", label: "attach.audio" },
} as const satisfies Record<AttachTab, { icon: string; label: string }>

/** Tabs whose picks go out as files (with a caption); the rest are forms that send on their own. */
const picking = (tab: AttachTab) => tab === "gallery" || tab === "file" || tab === "audio"

const SPRING = { damping: 26, stiffness: 260, mass: 0.9 }
const TAB_BAR = 68

export const AttachSheet = (p: {
  open: boolean
  onClose: () => void
  store: Store
  conversationId: string
  onSend: (send: AttachSend) => void
}) => (
  <Modal
    visible={p.open}
    transparent
    statusBarTranslucent
    navigationBarTranslucent
    animationType="none"
    onRequestClose={p.onClose}
  >
    {/* Its own provider: a modal window reads no insets from the screen under it. */}
    {p.open ? (
      <SafeAreaProvider>
        <Sheet {...p} />
      </SafeAreaProvider>
    ) : null}
  </Modal>
)

const Sheet = (p: {
  onClose: () => void
  store: Store
  conversationId: string
  onSend: (send: AttachSend) => void
}) => {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  // Telegram's half: the grid's top a little under the middle of the screen.
  const half = Math.round(height * 0.44)
  // The tabs this room allows (media needs AttachMedia, polls and to-do lists CreatePolls); opens on the first.
  const tabs = allowedAttachTabs(p.store, p.conversationId)
  const [state, dispatch] = useReducer(attachReduce<Picked>, attachInitial<Picked>())
  useEffect(() => {
    if (!tabs.includes(state.tab) && tabs[0]) dispatch({ _tag: "Tab", tab: tabs[0] })
  }, [])
  const [caption, setCaption] = useState("")
  const [previewing, setPreviewing] = useState(false)
  const [album, setAlbum] = useState<Album>(null)
  const [albumsOpen, setAlbumsOpen] = useState(false)
  const granted = useLibraryAccess()
  const albums = useAlbums(granted === true)
  const y = useSharedValue(height)
  const start = useSharedValue(0)
  const keyboard = useAnimatedKeyboard()

  const expand = (expanded: boolean) => dispatch({ _tag: "Expand", expanded })
  const close = () => {
    y.value = withTiming(height, { duration: 200 }, () => scheduleOnRN(p.onClose))
  }
  useEffect(() => {
    y.value = withSpring(state.expanded ? 0 : half, SPRING)
  }, [state.expanded, half]) // eslint-disable-line react-hooks/exhaustive-deps

  const pan = (enabled: boolean) => ({
    enabled,
    activeOffsetY: [-8, 8] as [number, number],
    failOffsetX: [-20, 20] as [number, number],
    onActivate: () => {
      "worklet"
      start.value = y.value
    },
    onUpdate: (e: { translationY: number }) => {
      "worklet"
      y.value = Math.max(0, start.value + e.translationY)
    },
    onDeactivate: (e: { velocityY: number }) => {
      "worklet"
      const v = e.velocityY
      if (v > 1400 || y.value > half + (height - half) * 0.35) {
        y.value = withTiming(height, { duration: 180 }, () => scheduleOnRN(p.onClose))
        return
      }
      const full = v < -500 || (v < 500 && y.value < half / 2)
      y.value = withSpring(full ? 0 : half, SPRING)
      scheduleOnRN(tick)
      scheduleOnRN(expand, full)
    },
  })
  // The top (handle or header) always drags; the body only at half height, where the grid doesn't scroll.
  const headPan = usePanGesture(pan(true))
  const bodyPan = usePanGesture(pan(!state.expanded && !previewing))

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  const backdrop = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [half, height], [1, 0], "clamp") }))
  const bar = useAnimatedStyle(() => ({ transform: [{ translateY: -keyboard.height.value }] }))
  // The body ends above the foot bar (and the keyboard); at half height also above the part off screen.
  const foot = TAB_BAR + insets.bottom + (state.expanded ? 0 : half)
  const lift = useAnimatedStyle(() => ({ paddingBottom: foot + keyboard.height.value }))

  const toggle = (item: Picked) => {
    // Never mix a file into an album: refuse it here, and it goes from File.
    if (state.tab === "gallery" && !isAlbumPick(item) && !state.selected.some((x) => x.key === item.key))
      return toast(t("attach.notAlbum"))
    dispatch({ _tag: "Toggle", item })
  }
  const pickFiles = async (tab: "file" | "audio") => {
    const r = await DocumentPicker.getDocumentAsync({
      multiple: true,
      type: tab === "audio" ? "audio/*" : "*/*",
      copyToCacheDirectory: true,
    }).catch(() => null)
    if (!r || r.canceled) return
    for (const a of r.assets.slice(0, 10))
      toggle({
        key: a.uri,
        uri: a.uri,
        name: a.name,
        mime: a.mimeType ?? mimeOf(a.name, tab === "audio" ? "audio" : "unknown"),
        // From the File tab a photo still goes as a file (Telegram's "send as file").
        kind: tab === "audio" ? "audio" : "file",
        ...(a.size !== undefined && { size: a.size }),
      })
    setPreviewing(true)
    expand(true)
  }
  const choose = (tab: AttachTab) => {
    tick()
    setPreviewing(false)
    setAlbumsOpen(false)
    dispatch({ _tag: "Tab", tab })
    if (tab === "file" || tab === "audio") return void pickFiles(tab)
    if (!picking(tab)) expand(true)
  }
  const sendFiles = () => {
    if (state.selected.length === 0 || caption.trim().length > MAX_BODY) return
    tap()
    p.onSend({ body: caption.trim(), files: state.selected })
    close()
  }
  const sendContent = (content: NewContent) => {
    tap()
    p.onSend({ body: "", content })
    close()
  }

  const count = state.selected.length
  const sending = picking(state.tab) && count > 0
  const title =
    previewing && count > 0
      ? t("attach.selected", { count })
      : state.tab === "gallery"
        ? (album?.title ?? t("attach.gallery"))
        : t(TABS[state.tab].label)
  const body =
    previewing && count > 0 ? (
      <Preview items={state.selected} onRemove={toggle} visual={state.tab === "gallery"} />
    ) : state.tab === "gallery" ? (
      <Gallery
        granted={granted}
        album={album}
        selected={state.selected}
        onToggle={toggle}
        scrollEnabled={state.expanded}
        onPicked={(items) => {
          dispatch({ _tag: "Clear" })
          items.slice(0, 10).forEach(toggle)
          setPreviewing(true)
          expand(true)
        }}
        onPreview={(item) => {
          if (!state.selected.some((x) => x.key === item.key)) toggle(item)
          setPreviewing(true)
          expand(true)
        }}
      />
    ) : state.tab === "poll" ? (
      <PollForm onSend={sendContent} />
    ) : state.tab === "todo" ? (
      <TodoForm onSend={sendContent} />
    ) : state.tab === "location" ? (
      <LocationForm onSend={sendContent} />
    ) : state.tab === "contact" ? (
      <ContactForm store={p.store} conversationId={p.conversationId} onSend={sendContent} />
    ) : (
      <View style={s.pickPane}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void pickFiles(state.tab === "audio" ? "audio" : "file")}
          style={({ pressed }) => [
            s.pickRow,
            { backgroundColor: c.surface, borderColor: c.rule },
            pressed && { opacity: 0.7 },
          ]}
        >
          <View style={[s.pickIcon, { backgroundColor: c.accent }]}>
            <Icon name={state.tab === "audio" ? "music" : "file"} size={20} color={c.accentInk} />
          </View>
          <Text style={[s.pickText, { color: c.ink }]}>
            {state.tab === "audio" ? t("attach.chooseAudio") : t("attach.chooseFile")}
          </Text>
        </Pressable>
      </View>
    )

  return (
    <GestureHandlerRootView style={s.root}>
      <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, backdrop]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("page.close")}
          style={StyleSheet.absoluteFill}
          onPress={close}
        />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[s.sheet, { height, backgroundColor: c.bg, borderColor: c.rule }, sheetStyle]}
      >
        <GestureDetector gesture={headPan}>
          {state.expanded ? (
            <Animated.View
              entering={FadeIn.duration(150)}
              style={[s.header, { paddingTop: insets.top + 4, borderBottomColor: c.rule }]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={previewing ? t("attach.back") : t("page.close")}
                hitSlop={8}
                onPress={() => (previewing ? setPreviewing(false) : close())}
                style={s.headerButton}
              >
                <Icon name={previewing ? "back" : "close"} size={22} color={c.ink} />
              </Pressable>
              <Pressable
                accessibilityRole={state.tab === "gallery" && !previewing && granted ? "button" : "header"}
                disabled={!(state.tab === "gallery" && !previewing && granted)}
                onPress={() => setAlbumsOpen((o) => !o)}
                style={s.titleButton}
              >
                <Text numberOfLines={1} style={[s.title, { color: c.ink }]}>
                  {title}
                </Text>
                {state.tab === "gallery" && !previewing && granted ? (
                  <Icon name={albumsOpen ? "chevronUp" : "chevronDown"} size={18} color={c.ink2} />
                ) : null}
              </Pressable>
            </Animated.View>
          ) : (
            <View accessibilityRole="adjustable" accessibilityLabel={t("attach.drag")} style={s.handleZone}>
              <View style={[s.handle, { backgroundColor: c.ruleStrong }]} />
            </View>
          )}
        </GestureDetector>
        <GestureDetector gesture={bodyPan}>
          <Animated.View style={[s.body, lift]}>{body}</Animated.View>
        </GestureDetector>
        {albumsOpen ? (
          <Animated.View
            entering={FadeInDown.duration(140)}
            exiting={FadeOut.duration(100)}
            style={[s.albums, glass(c), { top: insets.top + 52 }]}
          >
            <ScrollView>
              {[null, ...albums].map((a) => (
                <Pressable
                  key={a?.id ?? "all"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: (album?.id ?? null) === (a?.id ?? null) }}
                  onPress={() => {
                    tick()
                    setAlbum(a ? { id: a.id, title: a.title } : null)
                    setAlbumsOpen(false)
                  }}
                  style={({ pressed }) => [s.albumRow, pressed && { backgroundColor: c.selected }]}
                >
                  <Text numberOfLines={1} style={[s.albumText, { color: c.ink }]}>
                    {a?.title ?? t("attach.gallery")}
                  </Text>
                  {a ? <Text style={[s.albumCount, { color: c.muted }]}>{a.assetCount}</Text> : null}
                  {(album?.id ?? null) === (a?.id ?? null) ? <Icon name="check" size={16} color={c.accent} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </Animated.View>
        ) : null}
      </Animated.View>
      {/* Fixed to the screen's foot at any sheet height (Telegram), above the keyboard while typing a caption. */}
      <Animated.View
        style={[s.foot, { paddingBottom: insets.bottom, backgroundColor: c.bg, borderTopColor: c.rule }, bar]}
      >
        {sending ? (
          <Animated.View key="send" entering={FadeIn.duration(140)} style={s.sendBar}>
            <View style={[s.caption, glass(c)]}>
              <TextInput
                value={caption}
                onChangeText={setCaption}
                placeholder={t("attach.caption")}
                accessibilityLabel={t("attach.caption")}
                placeholderTextColor={c.muted}
                multiline
                maxLength={MAX_BODY}
                style={[s.captionInput, { color: c.ink }]}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("attach.send", { count })}
              onPress={sendFiles}
              style={({ pressed }) => [s.sendCircle, { backgroundColor: c.accent }, pressed && { opacity: 0.8 }]}
            >
              <Icon name="send" size={18} color={c.accentInk} />
              <View style={[s.countBadge, { backgroundColor: c.accentInk, borderColor: c.accent }]}>
                <Text style={[s.countText, { color: c.accent }]}>{count}</Text>
              </View>
            </Pressable>
          </Animated.View>
        ) : (
          <ScrollView key="tabs" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>
            {tabs.map((tab) => {
              const on = state.tab === tab
              return (
                <Pressable
                  key={tab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => choose(tab)}
                  style={s.tab}
                >
                  {/* The pill is its own view, mounted under the active tab: a background set on a view after it mounts
                      loses its rounded corners on Android. */}
                  <View style={s.tabIcon}>
                    {on ? (
                      <Animated.View
                        entering={FadeIn.duration(140)}
                        style={[StyleSheet.absoluteFill, s.pill, { backgroundColor: c.accentSoft }]}
                      />
                    ) : null}
                    <Icon name={TABS[tab].icon} size={22} color={on ? c.accent : c.ink2} />
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[s.tabText, { color: on ? c.accent : c.ink2 }, on && { fontWeight: "600" }]}
                  >
                    {t(TABS[tab].label)}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        )}
      </Animated.View>
    </GestureHandlerRootView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    position: "absolute",
    start: 0,
    end: 0,
    top: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  handleZone: { height: 22, alignItems: "center", justifyContent: "center" },
  handle: { width: 36, height: 4, borderRadius: 2 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  titleButton: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, paddingVertical: 8 },
  title: { fontSize: 19, fontWeight: "600" },
  body: { flex: 1 },
  albums: {
    position: "absolute",
    start: 52,
    width: 240,
    maxHeight: 360,
    borderRadius: 12,
    paddingVertical: 4,
    elevation: 6,
  },
  albumRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 11 },
  albumText: { flex: 1, fontSize: 15 },
  albumCount: { fontSize: 13, fontVariant: ["tabular-nums"] },
  foot: { position: "absolute", start: 0, end: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth },
  tabs: { paddingHorizontal: 6, height: TAB_BAR, alignItems: "center" },
  tab: { width: 72, alignItems: "center", gap: 2 },
  tabIcon: { width: 52, height: 32, alignItems: "center", justifyContent: "center" },
  pill: { borderRadius: 16 },
  tabText: { fontSize: 12 },
  sendBar: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  caption: { flex: 1, minHeight: 48, borderRadius: 24, paddingHorizontal: 16, justifyContent: "center" },
  captionInput: { fontSize: 15, lineHeight: 22, maxHeight: 120, paddingVertical: 10 },
  sendCircle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  countBadge: {
    position: "absolute",
    top: -4,
    end: -4,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  countText: { fontSize: 12, fontWeight: "700" },
  pickPane: { padding: 16 },
  pickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pickIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pickText: { fontSize: 15, fontWeight: "500" },
})
