// A Group's members beside its room on a tablet (web: the members side panel); same rows as Group settings.
import { botDot, customOf, type GroupView, presenceOf, presenceWords } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import { BotBadge } from "../components/ui.tsx"
import { settingsMembers } from "../features/group/logic.ts"
import { MemberAvatar } from "../features/photo/photo.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

export const MembersPanel = ({ view }: { view: GroupView }) => {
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
  return (
    <Animated.View entering={FadeIn.duration(160)} style={s.flex}>
      <ScrollView contentContainerStyle={s.body} accessibilityLabel={t("shell.members")}>
        <Text style={[s.heading, { color: c.muted }]}>
          {members
            ? t("settings.membersCount", { count: members.people.length + members.bots.length })
            : t("settings.members")}
        </Text>
        {members
          ? settingsMembers(members, view.members).map((m) => {
              const presence = m.kind === "person" ? presenceOf(store, m.person) : null
              const custom = m.kind === "person" ? customOf(store, m.person) : null
              const name = m.kind === "person" ? m.person.person.displayName : m.bot.bot.displayName
              return (
                <View key={m.id} style={s.row}>
                  {m.kind === "person" ? (
                    <MemberAvatar
                      member={m.person.person}
                      name={name}
                      color={m.person.person.avatarColor}
                      size={32}
                      dot={presence}
                    />
                  ) : (
                    <MemberAvatar
                      member={m.bot.bot}
                      name={name}
                      color={c.bot}
                      bot
                      size={32}
                      dot={botDot(store, m.bot)}
                    />
                  )}
                  <View style={s.who}>
                    <View style={s.line}>
                      <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
                        {name}
                      </Text>
                      {m.kind === "bot" ? <BotBadge /> : null}
                    </View>
                    <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>
                      {[
                        m.role !== "member" ? t(`role.${m.role}`) : null,
                        presence ? presenceWords(presence) : null,
                        custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || (m.kind === "person" ? `@${m.person.person.handle}` : `@${m.bot.bot.handle}`)}
                    </Text>
                  </View>
                </View>
              )
            })
          : null}
      </ScrollView>
    </Animated.View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: 16, gap: 6 },
  heading: { fontSize: 12, fontWeight: "600", letterSpacing: 0.6, marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  who: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flexShrink: 1, fontSize: 14, fontWeight: "500" },
})
