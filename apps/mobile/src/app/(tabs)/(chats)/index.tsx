import { botDot, homeRowKey, homeRowPreview, homeRowTitle, presenceOf, rowTime, type Store } from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import LottieView from "lottie-react-native"
import { router, Stack, usePathname } from "expo-router"
import { type ReactNode, useEffect, useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import Animated, { FadeIn, LinearTransition, ZoomIn } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSessionState } from "../../../bridge/provider.tsx"
import { Avatar, Badge, BotBadge, Icon } from "../../../components/ui.tsx"
import { GroupAvatar, MemberAvatar } from "../../../features/photo/photo.tsx"
import { t } from "../../../i18n/index.ts"
import { CHATS, chatOfPath, setOpen, useOpen } from "../../../layout/open.ts"
import { Wallpaper } from "../../../components/wallpaper.tsx"
import { ChatPane, EmptyPane, floatingCard, GlassPage } from "../../../layout/panes.tsx"
import { barColor, isDark } from "../../../layout/tint.ts"
import { useSizeClass } from "../../../layout/useSizeClass.ts"
import { useColors, useLook } from "../../../theme.ts"

const emptyArt = require("../../../../assets/lottie/shell-empty-chats.json")

/**
 * The web's Home list (`apps/web/src/shell/HomeList.ts`): same rows, order, words and badges. A phone pushes the chat;
 * a foldable or tablet keeps the list on the left and the open chat on the right (Telegram iPad, WhatsApp foldable).
 */
export default function Home() {
  const { colors: c, wallpaper } = useLook()
  const wide = useSizeClass() !== "phone"
  const open = useOpen(CHATS)
  const top = useSafeAreaInsets().top
  const path = usePathname()
  const { store, connection } = useSessionState()
  const [filter, setFilter] = useState("")
  const q = filter.trim().toLowerCase()
  const rows = store.home.filter((r) => q === "" || homeRowTitle(r).toLowerCase().includes(q))

  // Rotating or folding keeps the open chat: wide pulls a pushed chat into the pane, phone pushes the pane's chat.
  useEffect(() => {
    const pushed = chatOfPath(path)
    if (wide && pushed) {
      setOpen(CHATS, pushed)
      router.dismissTo("/")
    } else if (!wide && open && path === "/") {
      setOpen(CHATS, null)
      router.push(`/c/${open}`)
    }
  }, [wide, path, open])

  const list = (
    <Animated.FlatList
      data={rows}
      keyExtractor={homeRowKey}
      renderItem={({ item }) => <Row store={store} row={item} wide={wide} open={open} />}
      itemLayoutAnimation={LinearTransition.duration(200)}
      contentContainerStyle={s.list}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        connection === "offline" ? (
          <Text accessibilityRole="text" style={[s.offline, { backgroundColor: c.warnSoft, color: c.warn }]}>
            {t("home.reconnecting")}
          </Text>
        ) : undefined
      }
      ListEmptyComponent={
        store.home.length === 0 ? (
          <View style={s.emptyArt}>
            {/* Its art is light; dim it on a dark page. */}
            <LottieView source={emptyArt} autoPlay loop style={[s.lottie, isDark(c.bg) && { opacity: 0.7 }]} />
            <Text style={[s.empty, { color: c.muted }]}>{t("home.empty")}</Text>
          </View>
        ) : (
          <Text style={[s.empty, { color: c.muted }]}>{t("home.noMatch")}</Text>
        )
      }
    />
  )

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: !wide,
          headerStyle: { backgroundColor: barColor(c, wallpaper) },
          contentStyle: { backgroundColor: "transparent" },
          title: t("tabs.chats"),
          headerLargeTitleEnabled: true,
          headerSearchBarOptions: {
            placeholder: t("home.find"),
            autoCapitalize: "none",
            hideWhenScrolling: false,
            textColor: c.ink,
            hintTextColor: c.muted,
            tintColor: c.accent,
            barTintColor: c.surface2,
            headerIconColor: c.ink,
            onChangeText: (e) => setFilter(e.nativeEvent.text),
            onCancelButtonPress: () => setFilter(""),
            onClose: () => setFilter(""),
          },
        }}
      />
      {wide ? (
        <Wallpaper>
          <View style={s.split}>
            <View style={[s.column, floatingCard(c, "start"), { marginTop: top + 8 }]}>
              <ColumnHeader filter={filter} onFilter={setFilter} />
              {list}
              <NewRow />
            </View>
            <View style={s.flex}>{open ? <ChatPane id={open} /> : <EmptyPane line={t("shell.pickChat")} />}</View>
          </View>
        </Wallpaper>
      ) : (
        <GlassPage>
          {list}
          <NewRow />
        </GlassPage>
      )}
    </>
  )
}

/** The web's New row, shaped like a chat, under the list (ChatGPT's "New chat"). */
const NewRow = () => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("home.new")}
      onPress={() => router.push("/new")}
      style={({ pressed }) => [s.row, s.newRow, pressed && { backgroundColor: c.hover }]}
    >
      <View style={[s.newIcon, { borderColor: c.rule, backgroundColor: c.surface2 }]}>
        <Icon name="compose" size={18} color={c.ink} />
      </View>
      <Text numberOfLines={1} style={[s.title, { color: c.ink, fontWeight: "600" }]}>
        {t("home.newChat")}
      </Text>
    </Pressable>
  )
}

/** The list column's own title and search on a foldable or tablet: a native header would span both panes. */
const ColumnHeader = ({ filter, onFilter }: { filter: string; onFilter: (q: string) => void }) => {
  const c = useColors()
  return (
    <View>
      <View style={s.header}>
        <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
          {t("tabs.chats")}
        </Text>
      </View>
      <View style={[s.search, { borderColor: c.rule, backgroundColor: c.bg }]}>
        <Icon name="search" size={15} color={c.muted} />
        <TextInput
          value={filter}
          onChangeText={onFilter}
          placeholder={t("home.find")}
          accessibilityLabel={t("home.find")}
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          autoCorrect={false}
          style={[s.searchInput, { color: c.ink }]}
        />
      </View>
    </View>
  )
}

const RowAvatar = ({ store, row }: { store: Store; row: HomeRow }) => {
  if (row.type === "group") return <GroupAvatar group={row.group} size={40} />
  const bot = row.members.bots[0]
  if (row.conversation.kind === "bot-chat" && bot) {
    return (
      <MemberAvatar
        member={bot.bot}
        name={bot.bot.displayName}
        color="#4f46e5"
        bot
        size={40}
        dot={botDot(store, bot)}
      />
    )
  }
  const person = row.members.people[0]
  if (row.conversation.kind === "chat" && person) {
    return (
      <MemberAvatar
        member={person.person}
        name={person.person.displayName}
        color={person.person.avatarColor}
        size={40}
        dot={presenceOf(store, person)}
      />
    )
  }
  return <Avatar name={homeRowTitle(row)} color={colorFor(homeRowTitle(row))} size={40} />
}

const Row = ({ store, row, wide, open }: { store: Store; row: HomeRow; wide: boolean; open: string | null }) => {
  const c = useColors()
  const title = homeRowTitle(row)
  const unread = row.type === "group" ? row.unreadRooms > 0 : row.unread
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const isBot = row.type === "conversation" && row.conversation.kind === "bot-chat"
  const preview = homeRowPreview(store, row)
  const on = wide && row.type === "conversation" && row.conversation.id === open
  const label = [
    title,
    isBot ? t("who.bot") : row.type === "group" ? t("title.group") : null,
    row.mentioned ? t("common.mentionsYouLower") : null,
    row.type === "group" && row.unreadRooms > 0
      ? t("home.unreadRooms", { count: row.unreadRooms })
      : unread
        ? t("common.unreadLower")
        : null,
  ]
    .filter(Boolean)
    .join(", ")
  return (
    <Animated.View entering={FadeIn.duration(180)}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={label}
        accessibilityState={{ selected: on }}
        onPress={() =>
          row.type === "group"
            ? router.push(`/g/${row.group.id}`)
            : wide
              ? setOpen(CHATS, row.conversation.id)
              : router.push(`/c/${row.conversation.id}`)
        }
        style={({ pressed }) => [
          s.row,
          on && { backgroundColor: c.selected },
          pressed && { backgroundColor: on ? c.selected : c.hover, transform: [{ scale: 0.985 }] },
        ]}
      >
        <RowAvatar store={store} row={row} />
        <View style={s.rowText}>
          <View style={s.line}>
            <Text numberOfLines={1} style={[s.title, { color: c.ink, fontWeight: unread ? "600" : "500" }]}>
              {title}
            </Text>
            {isBot ? <BotBadge /> : null}
            <Text style={[s.time, { color: c.muted }]}>{rowTime(time, Date.now())}</Text>
          </View>
          <View style={s.line}>
            <Text
              numberOfLines={1}
              style={[
                s.preview,
                preview.tone === "warn"
                  ? { color: c.warn, fontWeight: "500" }
                  : { color: preview.tone === "accent" ? c.accent : c.muted },
              ]}
            >
              {preview.text}
            </Text>
            <View style={s.badges}>
              {row.mentioned ? (
                <Pop>
                  <Badge mention label={t("common.mentionsYou")} />
                </Pop>
              ) : null}
              {row.type === "group" ? (
                row.unreadRooms > 0 ? (
                  <Pop key={row.unreadRooms}>
                    <Badge count={row.unreadRooms} label={t("home.roomsUnread", { count: row.unreadRooms })} />
                  </Pop>
                ) : null
              ) : row.unread ? (
                <Pop>
                  <Badge count={1} label={t("common.unread")} />
                </Pop>
              ) : null}
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  )
}

/** A badge that pops in when it appears or its count changes. */
const Pop = ({ children }: { children: ReactNode }) => (
  <Animated.View entering={ZoomIn.duration(180)}>{children}</Animated.View>
)

const s = StyleSheet.create({
  flex: { flex: 1 },
  split: { flex: 1, flexDirection: "row" },
  column: { width: 340 },
  emptyArt: { alignItems: "center", paddingTop: 32 },
  lottie: { width: 200, height: 142 },
  header: { flexDirection: "row", alignItems: "center", height: 56, paddingHorizontal: 18 },
  h1: { flex: 1, fontSize: 20, fontWeight: "600" },
  newRow: { marginVertical: 4 },
  newIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 36,
    marginHorizontal: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  searchInput: { flex: 1, padding: 0, fontSize: 14 },
  offline: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
  },
  list: { paddingTop: 4, paddingBottom: 8, gap: 1 },
  empty: { paddingHorizontal: 24, paddingVertical: 40, textAlign: "center", fontSize: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 8,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  rowText: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, fontSize: 14, lineHeight: 20 },
  time: { marginStart: "auto", paddingStart: 8, fontSize: 12, lineHeight: 16 },
  preview: { flex: 1, fontSize: 13, lineHeight: 20 },
  badges: { flexDirection: "row", alignItems: "center", gap: 4, paddingStart: 8 },
})
