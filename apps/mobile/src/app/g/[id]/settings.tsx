import { can, presenceOf, type Store } from "@nawah/client"
import { type ConversationMembers, type Group, isBotMember } from "@nawah/contracts"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { SafeAreaView } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { tick } from "../../../components/feel.ts"
import { Segmented } from "../../../components/segmented.tsx"
import { toast } from "../../../components/toast.tsx"
import { ErrorText, Icon } from "../../../components/ui.tsx"
import { canEditGroup, canManageRooms } from "../../../features/group/logic.ts"
import { BansTab, GeneralTab, RolesTab, useRoles } from "../../../features/group/roles.tsx"
import { MembersTab } from "../../../features/group/members-tab.tsx"
import { RoomsTab } from "../../../features/group/rooms-tab.tsx"
import { photoUri } from "../../../features/photo/logic.ts"
import { GroupAvatar, pickPhoto, rememberPhoto } from "../../../features/photo/photo.tsx"
import { t } from "../../../i18n/index.ts"
import { radius, useColors } from "../../../theme.ts"

/** The Group changed here: show it now (GroupChanged confirms it) on this screen and the home row. */
const withGroup = (s: Store, g: Group): Store => ({
  ...s,
  groups: s.groups[g.id] ? { ...s.groups, [g.id]: { ...s.groups[g.id]!, group: g } } : s.groups,
  home: s.home.map((r) => (r.type === "group" && r.group.id === g.id ? { ...r, group: g } : r)),
})

type Tab = "general" | "members" | "roles" | "bans" | "rooms"

/**
 * Group settings, as on the web: a compact profile (photo, name with a pen to rename in place, counts) with Telegram's
 * action tiles, over two tabs: Members (ends with Leave Group) and Rooms (by Section; owner and admins edit there).
 * Its own title bar, so it reads the same as a sheet or full screen.
 */
export default function GroupSettings() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const { id } = useLocalSearchParams<{ id: string }>()
  const view = store.groups[id]
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  const [tab, setTab] = useState<Tab>("members")
  // Roles for the chips on the Members tab, and the Roles tab.
  useRoles(id)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Again when the member list changes (someone joined or left while this is open).
  const memberIds = view?.members.map((m) => m.memberId).join(",")
  useEffect(() => {
    session.call("groups.members", { groupId: id as never }).then(setMembers, (e: Error) => toast(e.message))
  }, [session, id, memberIds])

  const bar = (
    <View style={[s.bar, { borderBottomColor: c.rule, backgroundColor: c.bg }]}>
      <Text accessibilityRole="header" numberOfLines={1} style={[s.barTitle, { color: c.ink }]}>
        {t("gs.tabs")}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        hitSlop={8}
        onPress={() => router.back()}
        style={[s.close, { backgroundColor: c.surface2 }]}
      >
        <Icon name="close" size={16} />
      </Pressable>
    </View>
  )
  if (!view)
    return (
      <SafeAreaView edges={["top"]} style={[s.screen, { backgroundColor: c.bg }]}>
        {bar}
      </SafeAreaView>
    )
  const edit = canEditGroup(view)
  const manageRooms = canManageRooms(view)
  const bansTab = can(view.myPermissions, "BanMembers")
  const hasPhoto = view.group.photoUpdatedAt !== null

  const run = (f: () => Promise<Group | null>, after?: () => void) => {
    if (busy) return
    setBusy(true)
    setError(null)
    f().then(
      (g) => (g && session.update((s) => withGroup(s, g)), setBusy(false), after?.()),
      (e: Error) => (setError(e.message), setBusy(false)),
    )
  }
  const changePhoto = () =>
    run(async () => {
      const data = await pickPhoto()
      if (!data) return null
      const g = await session.call("groups.setPhoto", {
        groupId: id as never,
        photo: { contentType: "image/jpeg", data },
      })
      rememberPhoto(g, photoUri({ contentType: "image/jpeg", data }))
      return g
    })
  const removePhoto = () => run(() => session.call("groups.setPhoto", { groupId: id as never, photo: null }))
  const photoMenu = () =>
    hasPhoto
      ? Alert.alert(t("gs.photo"), undefined, [
          { text: t("settings.changePhoto"), onPress: changePhoto },
          { text: t("settings.removePhoto"), style: "destructive", onPress: removePhoto },
          { text: t("common.cancel"), style: "cancel" },
        ])
      : changePhoto()

  const count = members ? members.people.length + members.bots.length : view.members.length
  const bots = members ? members.bots.length : view.members.filter((m) => isBotMember(m.memberId)).length
  const online = members?.people.filter((p) => presenceOf(store, p) === "online").length ?? 0
  const words = [
    bots
      ? `${t("group.members", { count: count - bots })} · ${t("group.bots", { count: bots })}`
      : t("group.members", { count }),
    online > 0 ? t("gs.online", { count: online }) : null,
    t("gs.roomsCount", { count: view.rooms.length }),
  ]
    .filter(Boolean)
    .join(" · ")
  const name = renaming?.trim() ?? ""
  const tiles: ReadonlyArray<{ label: string; icon: Parameters<typeof Icon>[0]["name"]; to: string }> = [
    ...(can(view.myPermissions, "CreateInvites")
      ? [{ label: t("group.invite"), icon: "link" as const, to: `/g/${id}/invite` }]
      : []),
    ...(can(view.myPermissions, "AddBots")
      ? [{ label: t("group.addBot"), icon: "bot" as const, to: `/g/${id}/add-bot` }]
      : []),
    ...(manageRooms ? [{ label: t("group.addRoom"), icon: "plus" as const, to: `/g/${id}/add-room` }] : []),
  ]

  return (
    // The top inset takes the bar's color, so a sheet's top reads as part of the bar.
    <SafeAreaView edges={["top"]} style={[s.screen, { backgroundColor: c.bg }]}>
      {bar}
      <ScrollView
        style={{ backgroundColor: c.surface }}
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        stickyHeaderIndices={[1]}
      >
        <View style={[s.profile, { backgroundColor: c.bg }]} accessibilityLabel={view.group.name}>
          <Pressable
            accessibilityRole={edit ? "button" : "image"}
            accessibilityLabel={t("gs.photo")}
            disabled={!edit || busy}
            onPress={photoMenu}
          >
            <GroupAvatar group={view.group} size={64} />
            {edit ? (
              <View style={[s.camera, { backgroundColor: c.accent, borderColor: c.surface }]}>
                <Icon name="edit" size={12} color={c.accentInk} />
              </View>
            ) : null}
          </Pressable>
          <View style={s.flex}>
            {renaming !== null ? (
              <Animated.View entering={FadeIn.duration(150)} style={s.nameRow}>
                <TextInput
                  accessibilityLabel={t("gs.rename")}
                  autoFocus
                  maxLength={80}
                  value={renaming}
                  onChangeText={setRenaming}
                  onSubmitEditing={() =>
                    name &&
                    name !== view.group.name &&
                    run(
                      () => session.call("groups.update", { groupId: id as never, name }),
                      () => setRenaming(null),
                    )
                  }
                  style={[s.nameInput, { color: c.ink, borderColor: c.ruleStrong, backgroundColor: c.bg }]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("common.cancel")}
                  hitSlop={6}
                  onPress={() => setRenaming(null)}
                  style={s.tool}
                >
                  <Icon name="close" size={18} color={c.muted} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("settings.saveName")}
                  hitSlop={6}
                  disabled={busy || name === "" || name === view.group.name}
                  onPress={() =>
                    run(
                      () => session.call("groups.update", { groupId: id as never, name }),
                      () => setRenaming(null),
                    )
                  }
                  style={[s.tool, (busy || name === "" || name === view.group.name) && { opacity: 0.4 }]}
                >
                  <Icon name="check" size={18} color={c.accent} />
                </Pressable>
              </Animated.View>
            ) : (
              <View style={s.nameRow}>
                <Text numberOfLines={2} style={[s.name, { color: c.ink }]}>
                  {view.group.name}
                </Text>
                {edit ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("gs.rename")}
                    hitSlop={8}
                    onPress={() => (tick(), setRenaming(view.group.name))}
                    style={s.tool}
                  >
                    <Icon name="edit" size={16} color={c.muted} />
                  </Pressable>
                ) : null}
              </View>
            )}
            <Text numberOfLines={2} style={[s.words, { color: c.muted }]}>
              {words}
            </Text>
          </View>
        </View>
        {/* Web: the profile, actions (secondary buttons) and tabs sit on the page color, the panel below on surface. */}
        <View style={{ backgroundColor: c.bg }}>
          <View style={s.tiles}>
            {tiles.map((x) => (
              <Pressable
                key={x.to}
                accessibilityRole="button"
                onPress={() => router.push(x.to as never)}
                style={({ pressed }) => [s.tile, { backgroundColor: pressed ? c.hover : c.bg, borderColor: c.rule }]}
              >
                <Icon name={x.icon} size={15} color={c.ink} />
                <Text numberOfLines={1} style={[s.tileText, { color: c.ink }]}>
                  {x.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={s.tabs}>
            <Segmented
              label={t("gs.tabs")}
              value={tab}
              options={[
                { value: "general", label: t("perm.tab.general") },
                { value: "members", label: t("gs.members") },
                { value: "roles", label: t("perm.tab.roles") },
                ...(bansTab ? [{ value: "bans" as const, label: t("perm.tab.bans") }] : []),
                { value: "rooms", label: t("gs.rooms") },
              ]}
              onChange={setTab}
            />
          </View>
        </View>
        <View style={s.panel}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {tab === "general" ? (
            <GeneralTab view={view} members={members} />
          ) : tab === "roles" ? (
            <RolesTab view={view} members={members} />
          ) : tab === "bans" && bansTab ? (
            <BansTab view={view} />
          ) : tab === "rooms" ? (
            <RoomsTab view={view} canEdit={manageRooms} />
          ) : (
            <MembersTab view={view} members={members} store={store} />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barTitle: { flex: 1, fontSize: 17, fontWeight: "600" },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  body: { paddingBottom: 40, width: "100%", maxWidth: 720, alignSelf: "center" },
  profile: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 20, paddingVertical: 16 },
  camera: {
    position: "absolute",
    end: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  name: { flexShrink: 1, fontSize: 18, lineHeight: 22, fontWeight: "600" },
  nameInput: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderRadius: radius,
    paddingHorizontal: 10,
    fontSize: 17,
    fontWeight: "600",
  },
  tool: { width: 34, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  words: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  // Web's secondary Button (h-8 px-3 text-sm, border, shadow-xs), one per action.
  tiles: { flexDirection: "row", gap: 8, paddingHorizontal: 20 },
  tile: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: radius - 2,
    borderWidth: 1,
    boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
  },
  tileText: { flexShrink: 1, fontSize: 14, fontWeight: "500" },
  tabs: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 },
  panel: { gap: 16, paddingHorizontal: 12, paddingTop: 16 },
})
