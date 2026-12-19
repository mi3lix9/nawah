// A Group's rooms by Section (web: `apps/web/src/shell/RoomsSidebar.ts`), as the phone screen or a tablet's left column.
import { can, type GroupView, loadThreadList, orderedRooms, threadIsUnread } from "@nawah/client"
import type { RoomWithUnread } from "@nawah/contracts"
import { router } from "expo-router"
import { useEffect, useState } from "react"
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import Animated, { ZoomIn } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import { Badge, Icon } from "../components/ui.tsx"
import { threadName } from "../features/conversation/logic.ts"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

/** Web's SIDEBAR_THREADS / SIDEBAR_LOAD: five threads under a room, one page enough to count "N more" up to 20. */
const SHOWN = 5
const LOAD = SHOWN + 21

/** A room's icon: its emoji, or # without one (web `RoomGlyph`, 17px). */
export const RoomGlyph = ({ icon, color }: { icon: string | null; color: string }) =>
  icon ? <Text style={s.glyph}>{icon}</Text> : <Icon name="hash" size={17} color={color} />

/** The open threads I follow under their room, newest first, the rest behind "N more" (web `SidebarThreads`). */
const RoomThreads = ({ r }: { r: RoomWithUnread }) => {
  const c = useColors()
  const { store } = useSessionState()
  const all = (store.threadLists[r.room.conversationId] ?? []).filter(
    (m) => m.threadClosedAt === null && store.threadSubscribed[m.id] === true,
  )
  if (all.length === 0) return null
  const shown = all.slice(0, SHOWN)
  const rest = all.length - shown.length
  const line = (last: boolean) => (
    <>
      <View style={[s.elbow, { borderColor: c.ruleStrong }]} />
      {last ? null : <View style={[s.trunk, { borderColor: c.ruleStrong }]} />}
    </>
  )
  return (
    <View style={s.threads} accessibilityLabel={t("threads.of", { name: r.room.name })}>
      {shown.map((m, i) => {
        const fresh = threadIsUnread(store, m.id)
        return (
          <View key={m.id} style={s.threadItem}>
            {line(i === shown.length - 1 && rest === 0)}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[threadName(m, t("title.thread")), fresh ? t("common.unreadLower") : null]
                .filter(Boolean)
                .join(", ")}
              onPress={() => router.push(`/t/${m.id}`)}
              style={({ pressed }) => [s.thread, pressed && { backgroundColor: c.hover }]}
            >
              <Text
                numberOfLines={1}
                style={[s.threadName, fresh ? { color: c.ink, fontWeight: "600" } : { color: c.muted }]}
              >
                {threadName(m, t("title.thread"))}
              </Text>
              {fresh ? <View style={[s.fresh, { backgroundColor: c.accent }]} /> : null}
            </Pressable>
          </View>
        )
      })}
      {rest > 0 ? (
        <View style={s.threadItem}>
          {line(true)}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/g/${r.room.groupId}/r/${r.room.id}`)}
            style={({ pressed }) => [s.thread, pressed && { backgroundColor: c.hover }]}
          >
            <Text style={[s.more, { color: c.muted }]}>
              {t("threads.more", { count: all.length >= LOAD ? `${rest}+` : rest })}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const RoomRow = ({ r, on, onOpen }: { r: RoomWithUnread; on: boolean; onOpen: (roomId: string) => void }) => {
  const c = useColors()
  return (
    <>
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ selected: on }}
        accessibilityLabel={[
          `#${r.room.name}`,
          r.mentioned ? t("common.mentionsYouLower") : null,
          r.unread ? t("common.unreadLower") : null,
        ]
          .filter(Boolean)
          .join(", ")}
        onPress={() => onOpen(r.room.id)}
        // The open room is a filled accent pill (Telegram's selected topic).
        style={({ pressed }) => [
          s.room,
          pressed && { backgroundColor: c.hover, transform: [{ scale: 0.985 }] },
          on && { backgroundColor: c.accent },
        ]}
      >
        <View style={on && s.dim}>
          <RoomGlyph icon={r.room.icon} color={on ? c.accentInk : c.muted} />
        </View>
        <Text
          numberOfLines={1}
          style={[
            s.roomName,
            on ? { color: c.accentInk } : r.unread ? { color: c.ink, fontWeight: "600" } : { color: c.ink2 },
          ]}
        >
          {r.room.name}
        </Text>
        <View style={s.badges}>
          {r.mentioned ? (
            <Animated.View entering={ZoomIn.duration(180)}>
              <Badge mention label={t("common.mentionsYou")} />
            </Animated.View>
          ) : null}
          {r.unread ? (
            <Animated.View entering={ZoomIn.duration(180)}>
              <Badge count={1} label={t("common.unread")} />
            </Animated.View>
          ) : null}
        </View>
      </Pressable>
      <RoomThreads r={r} />
    </>
  )
}

/** Rooms without a Section first, then each Section (collapsible), then Add room for owners and admins. */
export const RoomsList = ({
  view,
  open,
  onOpen,
}: {
  view: GroupView
  open?: string | null
  onOpen: (roomId: string) => void
}) => {
  const c = useColors()
  const session = useSession()
  const { connection } = useSessionState()
  const bottom = useSafeAreaInsets().bottom
  const [collapsed, setCollapsed] = useState<ReadonlyArray<string>>([])
  const rooms = orderedRooms(view)
  const convs = rooms.map((r) => r.room.conversationId).join()
  // Each room's newest open threads I follow, for the rows under it (again after a reconnect).
  useEffect(() => {
    if (connection !== "online") return
    let live = true
    for (const id of convs.split(",").filter(Boolean))
      session
        .call("threads.inConversation", {
          conversationId: id as never,
          closed: false,
          subscribed: true,
          before: null,
          limit: LOAD,
        })
        .then(
          (page) => live && session.update((s) => loadThreadList(s, id, page)),
          () => {},
        )
    return () => void (live = false)
  }, [session, convs, connection])
  const bySection = (sectionId: string | null) => rooms.filter((r) => r.room.sectionId === sectionId)
  const row = (r: RoomWithUnread) => <RoomRow key={r.room.id} r={r} on={r.room.id === open} onOpen={onOpen} />
  return (
    <View style={s.flex}>
      <ScrollView
        contentContainerStyle={s.list}
        contentInsetAdjustmentBehavior="automatic"
        accessibilityLabel={t("group.roomsIn", { name: view.group.name })}
      >
        <View style={s.section}>{bySection(null).map(row)}</View>
        {view.sections.map((sec) => {
          const closed = collapsed.includes(sec.id)
          return (
            <View key={sec.id} style={s.section}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: !closed }}
                onPress={() => setCollapsed((x) => (closed ? x.filter((k) => k !== sec.id) : [...x, sec.id]))}
                style={s.sectionHead}
              >
                <View style={closed ? { transform: [{ rotate: I18nManager.isRTL ? "90deg" : "-90deg" }] } : undefined}>
                  <Icon name="chevronDown" size={14} color={c.muted} />
                </View>
                <Text style={[s.sectionName, { color: c.muted }]}>
                  {I18nManager.isRTL ? sec.name : sec.name.toUpperCase()}
                </Text>
              </Pressable>
              {closed ? null : bySection(sec.id).map(row)}
            </View>
          )
        })}
      </ScrollView>
      {can(view.myPermissions, "ManageRooms") ? (
        <View style={[s.footer, { borderTopColor: c.rule, paddingBottom: bottom + 8 }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/g/${view.group.id}/add-room`)}
            style={({ pressed }) => [s.room, pressed && { backgroundColor: c.hover }]}
          >
            <Icon name="plus" size={18} />
            <Text style={[s.roomName, { color: c.ink2 }]}>{t("group.addRoom")}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingVertical: 8 },
  // Web: mx-2 flex gap-2 rounded-md px-3 py-1.5 text-[15px].
  room: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 8,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  roomName: { flexShrink: 1, fontSize: 15, lineHeight: 22 },
  glyph: { width: 19, height: 19, fontSize: 17, lineHeight: 19, textAlign: "center" },
  dim: { opacity: 0.8 },
  badges: { marginStart: "auto", flexDirection: "row", alignItems: "center", gap: 4 },
  section: { marginBottom: 8 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingVertical: 6 },
  sectionName: { fontSize: 12, lineHeight: 16, fontWeight: "600", letterSpacing: 0.3 },
  threads: { marginTop: 4, marginBottom: 2 },
  threadItem: { paddingVertical: 1 },
  // The thread's elbow from the room's icon column (web Connector: start 27, w-3, rounded-es 7).
  elbow: {
    position: "absolute",
    start: 27,
    top: 0,
    height: "50%",
    width: 12,
    borderStartWidth: 1,
    borderBottomWidth: 1,
    borderBottomStartRadius: 7,
  },
  trunk: { position: "absolute", start: 27, top: "50%", bottom: 0, borderStartWidth: 1 },
  thread: {
    flexDirection: "row",
    alignItems: "center",
    marginStart: 44,
    marginEnd: 8,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  threadName: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20 },
  fresh: { marginStart: 8, width: 8, height: 8, borderRadius: 4 },
  more: { fontSize: 12, lineHeight: 16 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, padding: 8 },
})
