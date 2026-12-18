import { botDot, botStateWords, customOf, type GroupView, presenceOf, presenceWords, type Store } from "@nawah/client"
import type { ConversationMembers, GroupRole } from "@nawah/contracts"
import { router } from "expo-router"
import { useState } from "react"
import { StyleSheet, Text, TextInput, View } from "react-native"
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated"
import { useSession } from "../../bridge/provider.tsx"
import { confirmDestructive } from "../../components/feel.ts"
import { toastError } from "../../components/toast.tsx"
import { BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"
import { MemberAvatar } from "../photo/photo.tsx"
import { Divider, Group, Row } from "../settings/ui.tsx"
import { matches } from "./logic.ts"

/** Owner and Admin in the accent (Telegram's role words at the row's end); Member says nothing. */
const RoleTag = ({ role }: { role: GroupRole | undefined }) => {
  const c = useColors()
  if (!role || role === "member") return null
  return <Text style={[s.role, { color: c.accent, backgroundColor: c.accentSoft }]}>{t(`role.${role}`)}</Text>
}

const Member = (p: {
  lead: React.ReactNode
  name: string
  badge?: boolean
  sub: string
  role: GroupRole | undefined
}) => {
  const c = useColors()
  return (
    <View style={s.member} accessible accessibilityLabel={`${p.name}, ${p.sub}`}>
      {p.lead}
      <View style={s.flex}>
        <View style={s.line}>
          <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
            {p.name}
          </Text>
          {p.badge ? <BotBadge /> : null}
        </View>
        <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
          {p.sub}
        </Text>
      </View>
      <RoleTag role={p.role} />
    </View>
  )
}

/** Members: a search, people then Bots with their roles, and Leave Group at the end (WhatsApp's Exit group). */
export const MembersTab = ({
  view,
  members,
  store,
}: {
  view: GroupView
  members: ConversationMembers | null
  store: Store
}) => {
  const c = useColors()
  const session = useSession()
  const [query, setQuery] = useState("")
  const roleOf = (id: string) => view.members.find((m) => m.memberId === id)?.role
  const leave = () =>
    confirmDestructive({
      title: t("gs.leaveTitle", { name: view.group.name }),
      body: t("gs.leaveHint"),
      action: t("group.leave"),
      onConfirm: () =>
        void session.call("groups.leave", { groupId: view.group.id }).then(() => router.dismissTo("/"), toastError),
    })
  if (!members) return <Text style={[s.sub, s.pad, { color: c.muted }]}>{t("common.loading")}</Text>
  const people = members.people.filter((p) => matches(query, p.person.displayName, p.person.handle))
  const bots = members.bots.filter((b) => matches(query, b.bot.displayName, b.bot.handle))
  return (
    <>
      <View style={[s.search, { backgroundColor: c.bg, borderColor: c.rule }]}>
        <Icon name="search" size={16} color={c.muted} />
        <TextInput
          accessibilityLabel={t("gs.search")}
          placeholder={t("gs.search")}
          placeholderTextColor={c.muted}
          autoCorrect={false}
          value={query}
          onChangeText={setQuery}
          style={[s.searchInput, { color: c.ink }]}
        />
      </View>
      {people.length === 0 && bots.length === 0 ? (
        <Text accessibilityRole="text" style={[s.sub, s.pad, { color: c.muted }]}>
          {t("gs.noMatch", { query })}
        </Text>
      ) : null}
      {people.length > 0 ? (
        <Group title={`${t("new.people")} · ${people.length}`}>
          {people.map((p, i) => {
            const presence = presenceOf(store, p)
            const custom = customOf(store, p)
            return (
              <Animated.View key={p.person.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
                {i > 0 ? <Divider inset={false} /> : null}
                <Member
                  lead={
                    <MemberAvatar
                      member={p.person}
                      name={p.person.displayName}
                      color={p.person.avatarColor}
                      size={40}
                      dot={presence}
                    />
                  }
                  name={p.person.displayName}
                  sub={[
                    `@${p.person.handle}`,
                    presenceWords(presence),
                    custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  role={roleOf(p.person.id)}
                />
              </Animated.View>
            )
          })}
        </Group>
      ) : null}
      {bots.length > 0 ? (
        <Group title={`${t("mySettings.botsSection")} · ${bots.length}`}>
          {bots.map((b, i) => (
            <Animated.View key={b.bot.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
              {i > 0 ? <Divider inset={false} /> : null}
              <Member
                lead={
                  <MemberAvatar
                    member={b.bot}
                    name={b.bot.displayName}
                    color="#4f46e5"
                    bot
                    size={40}
                    dot={botDot(store, b)}
                  />
                }
                name={b.bot.displayName}
                badge
                sub={`@${b.bot.handle} · ${botStateWords(b.status.state, b.status.detail)}`}
                role={roleOf(b.bot.id)}
              />
            </Animated.View>
          ))}
        </Group>
      ) : null}
      {/* An owner can't leave their own Group. */}
      {view.me.role !== "owner" ? (
        <Group>
          <Row icon="logout" danger label={t("group.leave")} sub={t("gs.leaveHint")} onPress={leave} />
        </Group>
      ) : null}
    </>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pad: { paddingHorizontal: 16 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  member: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 9 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: "500" },
  sub: { fontSize: 13 },
  role: {
    fontSize: 12,
    fontWeight: "600",
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    overflow: "hidden",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 40,
    borderRadius: radius,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
})
