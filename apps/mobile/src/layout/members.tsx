// A Group's members beside its room on a tablet: the web's members panel (`apps/web/src/features/conversation/members.ts`).
import { botDot, botStateWords, customOf, type GroupView, presenceOf } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import { BotBadge, Icon } from "../components/ui.tsx"
import { memberSections } from "../features/group/logic.ts"
import { useRoles } from "../features/group/roles.tsx"
import { MemberAvatar } from "../features/photo/photo.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

export const MembersPanel = ({ view, onClose }: { view: GroupView; onClose: () => void }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  const groupId = view.group.id
  const count = view.members.length
  // Reloads when someone joins or leaves (the Group's member list changes).
  useEffect(() => {
    session.call("groups.members", { groupId: groupId as never }).then(setMembers, () => {})
  }, [session, groupId, count])
  // Roles shown separately get their own blocks; the roles load with Group settings or here.
  const groupRoles = useRoles(groupId)
  const sections = members ? memberSections(members, view.members, (p) => presenceOf(store, p), groupRoles) : []
  return (
    <Animated.View entering={FadeIn.duration(160)} style={s.flex}>
      <View style={[s.head, { borderColor: c.rule }]}>
        <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
          {t("shell.members")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("members.hide")}
          hitSlop={6}
          onPress={onClose}
          style={({ pressed }) => [s.close, pressed && { backgroundColor: c.hover }]}
        >
          <Icon name="close" size={18} color={c.ink2} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.body} accessibilityLabel={t("shell.members")}>
        {sections.map((sec) => (
          <View key={sec.key}>
            <Text style={[s.heading, { color: c.muted }]}>
              {`${(sec.title ?? t(`members.${sec.key as "admins"}`)).toUpperCase()} — ${sec.rows.length.toLocaleString()}`}
            </Text>
            {sec.rows.map((row) => {
              const person = row.kind === "person" ? row.p : null
              const bot = row.kind === "bot" ? row.b : null
              const dot = person ? presenceOf(store, person) : botDot(store, bot!)
              const custom = person ? customOf(store, person) : null
              const name = person ? person.person.displayName : bot!.bot.displayName
              const sub = bot
                ? botStateWords(dot, (store.botStatus[bot.bot.id] ?? bot.status).detail)
                : custom
                  ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()
                  : null
              return (
                <View
                  key={person?.person.id ?? bot!.bot.id}
                  style={[s.row, (dot === "offline" || dot === "off") && s.dim]}
                >
                  {person ? (
                    <MemberAvatar
                      member={person.person}
                      name={name}
                      color={person.person.avatarColor}
                      size={32}
                      dot={dot}
                    />
                  ) : (
                    <MemberAvatar member={bot!.bot} name={name} color={c.bot} bot size={32} dot={dot} />
                  )}
                  <View style={s.who}>
                    <View style={s.line}>
                      <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
                        {name}
                      </Text>
                      {bot ? <BotBadge /> : null}
                    </View>
                    {sub ? (
                      <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
                        {sub}
                      </Text>
                    ) : null}
                  </View>
                </View>
              )
            })}
          </View>
        ))}
      </ScrollView>
    </Animated.View>
  )
}

// Web: header h-[65px] border-b ps-4 pe-2; list px-2 pb-4; headings px-2 pt-4 pb-1 11px; rows gap-2.5 px-2 py-1.5.
const s = StyleSheet.create({
  flex: { flex: 1 },
  head: {
    height: 65,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    paddingStart: 16,
    paddingEnd: 8,
  },
  title: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  close: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 8, paddingBottom: 16 },
  heading: {
    paddingHorizontal: 8,
    paddingTop: 16,
    paddingBottom: 4,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  dim: { opacity: 0.5 },
  who: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sub: { fontSize: 12, lineHeight: 16 },
})
