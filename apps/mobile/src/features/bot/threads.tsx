// A Bot chat's threads (web: `features/bot/chat.ts` BotThreadList and ThreadsDrawer): the Bot on top, New thread,
// search and the open threads. A drawer from the start edge on phones and foldables (Telegram's topics), pinned beside
// the chat on a tablet.
import { botStateFor } from "@nawah/client"
import { loadThreadList, rowTime, sameId } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useEffect, useState } from "react"
import {
  BackHandler,
  FlatList,
  I18nManager,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { scheduleOnRN } from "react-native-worklets"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { threadName } from "../conversation/logic.ts"
import { glass } from "../conversation/motion.tsx"
import { MemberAvatar } from "../photo/photo.tsx"
import { botThreadRows } from "./logic.ts"

/** Loads a Bot chat's open threads (again after every reconnect); null: not a threads Bot chat. */
export const useBotThreadList = (conversationId: string | null) => {
  const session = useSession()
  const { connection } = useSessionState()
  useEffect(() => {
    if (!conversationId || connection !== "online") return
    let live = true
    session
      .call("threads.inConversation", {
        conversationId: conversationId as never,
        closed: false,
        subscribed: false,
        before: null,
        limit: 100,
      })
      .then(
        (page) => live && session.update((s) => loadThreadList(s, conversationId, page)),
        () => {},
      )
    return () => void (live = false)
  }, [session, conversationId, connection])
}

export interface ThreadListProps {
  readonly conversationId: string
  /** The open thread, marked in the list. */
  readonly current: string | null
  readonly onPick: (rootId: string) => void
  readonly onNewThread: () => void
}

const Row = ({ m, current, onPick }: { m: Message; current: boolean; onPick: () => void }) => {
  const c = useColors()
  const { store } = useSessionState()
  const unread = store.threadUnread[m.id] === true
  const name = threadName(m, t("title.thread"))
  const working = (store.threads[m.id] ?? []).some((x) => x.streaming)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: current }}
      accessibilityLabel={[name, unread ? t("common.unread") : null].filter(Boolean).join(", ")}
      onPress={onPick}
      style={({ pressed }) => [
        s.row,
        current && { backgroundColor: c.selected },
        pressed && !current && { backgroundColor: c.hover },
      ]}
    >
      <View style={[s.mark, { backgroundColor: unread ? c.accent : working ? c.ok : "transparent" }]} />
      <View style={s.flex}>
        <Text
          numberOfLines={1}
          style={[s.name, { color: unread || current ? c.ink : c.ink2, fontWeight: unread || current ? "600" : "400" }]}
        >
          {name}
        </Text>
        <Text numberOfLines={1} style={[s.meta, { color: c.muted }]}>
          {rowTime(m.lastReplyAt ?? m.createdAt, Date.now())}
        </Text>
      </View>
    </Pressable>
  )
}

/** The Bot, New thread, search and the open threads. */
export const ThreadList = (p: ThreadListProps) => {
  const c = useColors()
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const view = store.conversations[p.conversationId]
  const b = view?.members.bots[0]
  const rows = botThreadRows(store, p.conversationId, query)
  const status = b ? (botStateFor(store, b.bot.id) ?? b.status) : null
  return (
    <View style={s.flex} accessibilityLabel={b ? t("threads.of", { name: b.bot.displayName }) : t("header.threads")}>
      {b && status ? (
        <View style={s.head}>
          <MemberAvatar member={b.bot} name={b.bot.displayName} color="#4f46e5" bot size={40} dot={status.state} />
          <View style={s.flex}>
            <View style={s.line}>
              <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.ink }]}>
                {b.bot.displayName}
              </Text>
              <BotBadge />
            </View>
            <Text numberOfLines={1} style={[s.meta, { color: c.muted }]}>
              {t("header.threads")}
            </Text>
          </View>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={p.onNewThread}
        style={({ pressed }) => [s.newThread, { backgroundColor: c.accent }, pressed && { opacity: 0.8 }]}
      >
        <Icon name="plus" size={18} color={c.accentInk} />
        <Text style={[s.newThreadText, { color: c.accentInk }]}>{t("header.newThread")}</Text>
      </Pressable>
      <View style={s.search}>
        <View style={[s.searchBox, { backgroundColor: c.surface2 }]}>
          <Icon name="search" size={16} color={c.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("threads.search")}
            placeholderTextColor={c.muted}
            accessibilityLabel={t("threads.search")}
            returnKeyType="search"
            style={[s.searchInput, { color: c.ink }]}
          />
        </View>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.list}
        ListEmptyComponent={
          <Text style={[s.empty, { color: c.muted }]}>
            {query.trim() ? t("threads.noMatch", { query: query.trim() }) : t("threads.none")}
          </Text>
        }
        renderItem={({ item }) => (
          <Row m={item} current={sameId(item.id, p.current)} onPick={() => p.onPick(item.id)} />
        )}
      />
    </View>
  )
}

/**
 * The threads sliding in from the start edge over the chat (Telegram's topics), with a scrim; swipe it back toward
 * the start, tap the scrim or press Back to close it.
 */
export const ThreadsDrawer = (p: ThreadListProps & { open: boolean; onClose: () => void }) => {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const width = Math.min(360, useWindowDimensions().width * 0.86)
  const dir = I18nManager.isRTL ? 1 : -1 // the start edge's side on screen
  const shown = useSharedValue(0) // 0 closed, 1 open
  const drag = useSharedValue(0)
  const [mounted, setMounted] = useState(p.open)
  useEffect(() => {
    if (p.open) setMounted(true)
    shown.value = withTiming(p.open ? 1 : 0, { duration: 220 }, (done) => {
      if (done && !p.open) scheduleOnRN(setMounted, false)
    })
  }, [p.open, shown])
  useEffect(() => {
    if (!p.open) return
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (p.onClose(), true))
    return () => sub.remove()
  }, [p.open, p.onClose])
  const close = p.onClose
  const pan = usePanGesture({
    activeOffsetX: dir < 0 ? -12 : 12,
    failOffsetY: [-14, 14],
    onUpdate: (e) => {
      "worklet"
      drag.value = Math.max(0, e.translationX * dir)
    },
    onDeactivate: (e) => {
      "worklet"
      if (drag.value > width / 3 || e.velocityX * dir > 600) scheduleOnRN(close)
      drag.value = withTiming(0, { duration: 180 })
    },
  })
  const panel = useAnimatedStyle(() => ({
    transform: [{ translateX: dir * ((1 - shown.value) * width + drag.value) }],
  }))
  const scrim = useAnimatedStyle(() => ({ opacity: shown.value * 0.4 * (1 - drag.value / width) }))
  if (!mounted) return null
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={p.open ? "auto" : "none"}>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrim]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          style={StyleSheet.absoluteFill}
          onPress={p.onClose}
        />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          accessibilityViewIsModal
          style={[
            s.drawer,
            {
              width,
              backgroundColor: c.bg,
              borderColor: c.rule,
              paddingTop: insets.top + 8,
              paddingBottom: insets.bottom,
            },
            panel,
          ]}
        >
          <ThreadList {...p} />
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

/** In a threads Bot chat out of any thread: the drawer and New thread take the composer's place. */
export const NewThreadBar = ({
  onThreads,
  onNewThread,
}: {
  onThreads: (() => void) | null
  onNewThread: () => void
}) => {
  const c = useColors()
  const bottom = useSafeAreaInsets().bottom
  return (
    <View style={[s.bar, { paddingBottom: bottom + 8 }]}>
      {onThreads ? <ThreadsButton onPress={onThreads} /> : null}
      <Pressable
        accessibilityRole="button"
        onPress={onNewThread}
        style={({ pressed }) => [s.barNew, glass(c), pressed && { opacity: 0.7 }]}
      >
        <Icon name="plus" size={18} color={c.accent} />
        <Text style={[s.newThreadText, { color: c.accent }]}>{t("header.newThread")}</Text>
      </Pressable>
    </View>
  )
}

/** The round threads button at the composer's start (Telegram's topics button). */
export const ThreadsButton = ({ onPress }: { onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("header.threads")}
      onPress={onPress}
      style={({ pressed }) => [s.round, glass(c), pressed && { opacity: 0.7 }]}
    >
      <Icon name="sidebar" size={20} color={c.ink2} />
    </Pressable>
  )
}

/** A tablet: the threads pinned at the chat's start. */
export const PinnedThreads = (p: ThreadListProps) => {
  const c = useColors()
  const top = useSafeAreaInsets().top
  return (
    <View style={[s.pinned, { borderColor: c.rule, backgroundColor: c.bg, paddingTop: top + 8 }]}>
      <ThreadList {...p} />
    </View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: "600" },
  meta: { fontSize: 12 },
  newThread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 44,
    borderRadius: 22,
    marginHorizontal: 12,
  },
  newThreadText: { fontSize: 15, fontWeight: "600" },
  search: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0, textAlign: I18nManager.isRTL ? "right" : "left" },
  list: { paddingHorizontal: 8, paddingBottom: 16 },
  empty: { padding: 24, textAlign: "center", fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 12, paddingHorizontal: 10, height: 56 },
  mark: { width: 8, height: 8, borderRadius: 4 },
  name: { fontSize: 15 },
  scrim: { backgroundColor: "#000" },
  drawer: { position: "absolute", top: 0, bottom: 0, start: 0, borderEndWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingTop: 4 },
  barNew: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 48,
    borderRadius: 24,
  },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  pinned: { width: 300, borderEndWidth: StyleSheet.hairlineWidth },
})
