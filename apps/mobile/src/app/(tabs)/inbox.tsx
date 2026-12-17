import { directory, groupOfConversation, rowTime, whoOf } from "@nawah/client"
import type { InboxItem } from "@nawah/contracts"
import { router, useFocusEffect } from "expo-router"
import { useCallback } from "react"
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import type { Session } from "../../bridge/session.ts"
import { toast } from "../../components/toast.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { Icon } from "../../components/ui.tsx"
import { inboxTarget } from "../../features/inbox/target.ts"
import { useColors } from "../../theme.ts"

const kindWords: Record<
  InboxItem["kind"],
  { readonly words: string; readonly icon: Parameters<typeof Icon>[0]["name"] }
> = {
  mention: { words: "mentioned you", icon: "chat" },
  reply: { words: "replied to you", icon: "thread" },
  approval: { words: "needs your OK", icon: "hand" },
  invite: { words: "invited you", icon: "link" },
}

const loadInbox = (session: Session) =>
  session.call("inbox.list", { beforeCreatedAt: null, limit: 50 }).then(
    (inbox) => session.update((s) => ({ ...s, inbox })),
    (e: Error) => toast(e.message),
  )

const markRead = (session: Session, ids: ReadonlyArray<string>) => {
  session.update((s) => ({
    ...s,
    inbox: s.inbox.map((i) => (ids.includes(i.id) ? { ...i, readAt: i.readAt ?? Date.now() } : i)),
  }))
  return session.call("inbox.markRead", { ids: ids as never }).then(
    () => loadInbox(session),
    (e: Error) => toast(e.message),
  )
}

/** The web's Inbox (`features/inbox/view.ts`): mentions, replies, approvals; tapping opens the place. */
export default function Inbox() {
  const c = useColors()
  const top = useSafeAreaInsets().top
  const session = useSession()
  const { store } = useSessionState()
  useFocusEffect(useCallback(() => void loadInbox(session), [session]))
  const dir = directory(store)
  const unread = store.inbox.filter((i) => i.readAt === null).length

  const open = async (item: InboxItem) => {
    if (!item.conversationId && !item.groupId) return
    void markRead(session, [item.id])
    const known = item.conversationId ? groupOfConversation(store, item.conversationId) : null
    const conversation = !item.conversationId
      ? null
      : known
        ? { groupId: known.view.group.id, roomId: known.room.room.id }
        : await session.call("conversations.get", { conversationId: item.conversationId }).then(
            (v) => v.conversation,
            (e: Error) => (toast(e.message), null),
          )
    const to = inboxTarget(item, conversation)
    if (to) router.push(to as never)
  }

  return (
    <View style={[s.screen, { backgroundColor: c.bg, paddingTop: top }]}>
      <View style={s.header}>
        <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
          Inbox
        </Text>
        {unread > 0 ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() =>
              void markRead(
                session,
                store.inbox.filter((i) => i.readAt === null).map((i) => i.id),
              )
            }
          >
            <Text style={[s.action, { color: c.accent }]}>Mark all read</Text>
          </Pressable>
        ) : null}
      </View>
      <FlatList
        data={store.inbox}
        keyExtractor={(i) => i.id}
        contentContainerStyle={s.list}
        ListEmptyComponent={<Text style={[s.empty, { color: c.muted }]}>Nothing needs you right now.</Text>}
        renderItem={({ item }) => {
          const who = whoOf(dir, item.actorId)
          const k = kindWords[item.kind]
          const isUnread = item.readAt === null
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${who.name} ${k.words}: ${item.preview}${isUnread ? ", unread" : ""}`}
              onPress={() => void open(item)}
              style={({ pressed }) => [
                s.row,
                isUnread && { backgroundColor: c.surface },
                pressed && { backgroundColor: c.hover },
              ]}
            >
              <View>
                <MemberAvatar member={who} name={who.name} color={who.color} bot={who.bot} size={40} />
                <View style={[s.kind, { backgroundColor: c.bg, borderColor: c.rule }]}>
                  <Icon name={k.icon} size={12} color={item.kind === "approval" ? c.warn : c.accent} />
                </View>
              </View>
              <View style={s.text}>
                <Text style={{ color: c.ink, fontSize: 14 }}>
                  <Text style={{ fontWeight: "600" }}>{who.name}</Text> {k.words}
                </Text>
                <Text numberOfLines={2} style={{ color: c.ink2, fontSize: 14, marginTop: 2 }}>
                  {item.preview}
                </Text>
              </View>
              <View style={s.meta}>
                <Text style={{ color: c.muted, fontSize: 12 }}>{rowTime(item.createdAt, Date.now())}</Text>
                {isUnread ? <View style={[s.dot, { backgroundColor: c.accent }]} /> : null}
              </View>
            </Pressable>
          )
        }}
      />
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
  },
  h1: { fontSize: 24, fontWeight: "700", letterSpacing: -0.4 },
  action: { fontSize: 14, fontWeight: "600" },
  list: { paddingHorizontal: 8, paddingBottom: 16 },
  empty: { paddingHorizontal: 24, paddingVertical: 64, textAlign: "center", fontSize: 14 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  kind: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, minWidth: 0 },
  meta: { alignItems: "flex-end", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
})
