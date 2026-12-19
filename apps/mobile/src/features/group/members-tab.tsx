import { botDot, botStateWords, type GroupView, presenceOf, shownName, statusWords, type Store } from "@nawah/client"
import { BotChatOpener } from "../bot/access.tsx"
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
import { useMemberRoles } from "./roles.tsx"

/** Owner and Admin in the accent (Telegram's role words at the row's end); Member says nothing. */
const RoleTag = ({ role }: { role: GroupRole | undefined }) => {
  const c = useColors()
  if (!role) return null
  // Web: the owner and admins on an accent pill, everyone else in plain muted words.
  return role === "member" ? (
    <Text style={[s.roleText, { color: c.muted }]}>{t("role.member")}</Text>
  ) : (
    <Text style={[s.role, { color: c.accent, backgroundColor: c.accentSoft }]}>{t(`role.${role}`)}</Text>
  )
}

const Member = (p: {
  view: GroupView
  id: string
  lead: React.ReactNode
  name: string
  badge?: boolean
  sub: string
  role: GroupRole | undefined
}) => {
  const c = useColors()
  // Roles as chips under the name; Owner (not a role) keeps its tag. The … gives roles, removes and bans.
  const roles = useMemberRoles(p.view, p.id, p.name)
  return (
    <View style={s.member}>
      {p.lead}
      <View style={s.flex} accessible accessibilityLabel={`${p.name}, ${p.sub}`}>
        <View style={s.line}>
          <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
            {p.name}
          </Text>
          {p.badge ? <BotBadge /> : null}
          {p.role === "owner" ? <RoleTag role="owner" /> : null}
        </View>
        <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
          {p.sub}
        </Text>
        {roles.chips}
      </View>
      {roles.menu}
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
        <Icon name="search" size={15} color={c.muted} />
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
            return (
              <Animated.View key={p.person.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
                {i > 0 ? <Divider /> : null}
                <Member
                  view={view}
                  id={p.person.id}
                  lead={
                    <MemberAvatar
                      member={p.person}
                      name={p.person.displayName}
                      color={p.person.avatarColor}
                      size={36}
                      dot={presence}
                    />
                  }
                  name={shownName(p.person)}
                  sub={`@${p.person.handle} · ${statusWords(store, p, Date.now())}`}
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
              {i > 0 ? <Divider /> : null}
              <BotChatOpener bot={b.bot}>
                <Member
                  view={view}
                  id={b.bot.id}
                  lead={
                    <MemberAvatar
                      member={b.bot}
                      name={b.bot.displayName}
                      color="#4f46e5"
                      bot
                      size={36}
                      dot={botDot(store, b)}
                    />
                  }
                  name={b.bot.displayName}
                  badge
                  sub={`@${b.bot.handle} · ${botStateWords(b.status.state, b.status.detail)}`}
                  role={roleOf(b.bot.id)}
                />
              </BotChatOpener>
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
  // SettingsRow: min-h-12 gap-3 px-3.5 py-2.5 text-sm; sub text-xs; role rounded-md px-1.5 py-0.5 text-xs font-medium
  member: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  name: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sub: { fontSize: 12, lineHeight: 16 },
  role: {
    fontSize: 12,
    fontWeight: "500",
    borderRadius: radius - 2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: "hidden",
  },
  roleText: { fontSize: 12 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 36,
    borderRadius: radius,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
})
