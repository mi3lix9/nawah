import { botDot, homeRowKey, homeRowPreview, homeRowTitle, presenceOf, rowTime, type Store } from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { router } from "expo-router"
import { useState } from "react"
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSessionState } from "../../bridge/provider.tsx"
import { Avatar, Badge, BotBadge, Icon } from "../../components/ui.tsx"
import { GroupAvatar, MemberAvatar } from "../../features/photo/photo.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** The web's phone Home list (`apps/web/src/shell/HomeList.ts`): same rows, order, words and badges. */
export default function Home() {
  const c = useColors()
  const top = useSafeAreaInsets().top
  const { store, connection } = useSessionState()
  const [filter, setFilter] = useState("")
  const q = filter.trim().toLowerCase()
  const rows = store.home.filter((r) => q === "" || homeRowTitle(r).toLowerCase().includes(q))
  return (
    <View style={[s.screen, { backgroundColor: c.bg, paddingTop: top }]}>
      <View style={s.header}>
        <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
          {t("tabs.chats")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("home.new")}
          onPress={() => router.push("/new")}
          style={[s.newButton, { backgroundColor: c.ink }]}
        >
          <Icon name="plus" size={18} color={c.bg} />
        </Pressable>
      </View>
      <View style={[s.search, { backgroundColor: c.surface2 }]}>
        <Icon name="search" size={16} color={c.muted} />
        <TextInput
          value={filter}
          onChangeText={setFilter}
          placeholder={t("home.find")}
          accessibilityLabel={t("home.find")}
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          autoCorrect={false}
          style={[s.searchInput, { color: c.ink }]}
        />
      </View>
      {connection === "offline" ? (
        <Text accessibilityRole="text" style={[s.offline, { backgroundColor: c.warnSoft, color: c.warn }]}>
          {t("home.reconnecting")}
        </Text>
      ) : null}
      <FlatList
        data={rows}
        keyExtractor={homeRowKey}
        renderItem={({ item }) => <Row store={store} row={item} />}
        contentContainerStyle={s.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={[s.empty, { color: c.muted }]}>
            {store.home.length === 0 ? t("home.empty") : t("home.noMatch")}
          </Text>
        }
      />
    </View>
  )
}

const RowAvatar = ({ store, row }: { store: Store; row: HomeRow }) => {
  if (row.type === "group") return <GroupAvatar group={row.group} size={48} />
  const bot = row.members.bots[0]
  if (row.conversation.kind === "bot-chat" && bot) {
    return (
      <MemberAvatar
        member={bot.bot}
        name={bot.bot.displayName}
        color="#4f46e5"
        bot
        size={48}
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
        size={48}
        dot={presenceOf(store, person)}
      />
    )
  }
  return <Avatar name={homeRowTitle(row)} color={colorFor(homeRowTitle(row))} size={48} />
}

const Row = ({ store, row }: { store: Store; row: HomeRow }) => {
  const c = useColors()
  const title = homeRowTitle(row)
  const unread = row.type === "group" ? row.unreadRooms > 0 : row.unread
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const isBot = row.type === "conversation" && row.conversation.kind === "bot-chat"
  const preview = homeRowPreview(store, row)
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
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => router.push(row.type === "group" ? `/g/${row.group.id}` : `/c/${row.conversation.id}`)}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: c.hover }]}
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
            {row.mentioned ? <Badge mention label={t("common.mentionsYou")} /> : null}
            {row.type === "group" ? (
              row.unreadRooms > 0 ? (
                <Badge count={row.unreadRooms} label={t("home.roomsUnread", { count: row.unreadRooms })} />
              ) : null
            ) : row.unread ? (
              <Badge count={1} label={t("common.unread")} />
            ) : null}
          </View>
        </View>
      </View>
    </Pressable>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
  h1: { flex: 1, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
  newButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 999,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 14 },
  offline: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
  },
  list: { paddingBottom: 8, gap: 2 },
  empty: { paddingHorizontal: 24, paddingVertical: 40, textAlign: "center", fontSize: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 8,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rowText: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, fontSize: 15 },
  time: { marginStart: "auto", paddingStart: 8, fontSize: 12 },
  preview: { flex: 1, marginTop: 2, fontSize: 14 },
  badges: { flexDirection: "row", alignItems: "center", gap: 4, paddingStart: 8 },
})
