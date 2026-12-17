import { botDot, customOf, presenceOf, presenceWords, type Store } from "@nawah/client"
import type { ConversationMembers, Group } from "@nawah/contracts"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import * as ImagePicker from "expo-image-picker"
import { useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Avatar, BotBadge, Button, ErrorText, Field } from "../../../components/ui.tsx"
import { canEditGroup, fitsPhoto, photoUri, settingsMembers } from "../../../features/group/logic.ts"
import { GroupAvatar, rememberPhoto } from "../../../features/group/photo.tsx"
import { Sheet } from "../../../features/group/sheet.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"

/** The Group changed here: show it now (GroupChanged confirms it) on this screen and the home row. */
const withGroup = (s: Store, g: Group): Store => ({
  ...s,
  groups: s.groups[g.id] ? { ...s.groups, [g.id]: { ...s.groups[g.id]!, group: g } } : s.groups,
  home: s.home.map((r) => (r.type === "group" && r.group.id === g.id ? { ...r, group: g } : r)),
})

/** Square crop in the picker, then 512 px JPEG, lowering quality until it fits the server's 512 KB. */
const pickPhoto = async (): Promise<string | null> => {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
  })
  const asset = picked.canceled ? null : picked.assets[0]
  if (!asset) return null
  const image = await ImageManipulator.manipulate(asset.uri).resize({ width: 512, height: 512 }).renderAsync()
  for (const compress of [0.8, 0.6, 0.4]) {
    const out = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true })
    if (out.base64 && fitsPhoto(out.base64)) return out.base64
  }
  throw new Error(t("settings.tooBig"))
}

/** Group settings: photo, name and members. Owner and admins edit; members see it read-only. */
export default function GroupSettings() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const { id } = useLocalSearchParams<{ id: string }>()
  const view = store.groups[id]
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  const [name, setName] = useState(view?.group.name ?? "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    session.call("groups.members", { groupId: id as never }).then(setMembers, (e: Error) => toast(e.message))
  }, [session, id])
  if (!view) return <Sheet title={t("settings.title")}>{null}</Sheet>
  const edit = canEditGroup(view.me.role)

  const run = (f: () => Promise<Group | null>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    f().then(
      (g) => (g && session.update((s) => withGroup(s, g)), setBusy(false)),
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
  const trimmed = name.trim()

  return (
    <Sheet title={t("settings.title")}>
      <View style={s.photo}>
        <GroupAvatar group={view.group} size={96} />
        {edit ? (
          <View style={s.photoButtons}>
            <Button label={t("settings.changePhoto")} kind="plain" disabled={busy} onPress={changePhoto} />
            {view.group.photoUpdatedAt !== null ? (
              <Button
                label={t("settings.removePhoto")}
                kind="danger"
                disabled={busy}
                onPress={() => run(() => session.call("groups.setPhoto", { groupId: id as never, photo: null }))}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {edit ? (
        <>
          <Field label={t("settings.name")} maxLength={80} value={name} onChangeText={setName} />
          <Button
            label={t("settings.saveName")}
            disabled={busy || trimmed === "" || trimmed === view.group.name}
            onPress={() => run(() => session.call("groups.update", { groupId: id as never, name: trimmed }))}
          />
        </>
      ) : (
        <Text accessibilityRole="header" style={[s.name, { color: c.ink }]}>
          {view.group.name}
        </Text>
      )}
      <Text style={[s.heading, { color: c.muted }]}>
        {members
          ? t("settings.membersCount", { count: members.people.length + members.bots.length })
          : t("settings.members")}
      </Text>
      {!members ? (
        <Text style={{ color: c.muted, fontSize: 14 }}>{t("common.loading")}</Text>
      ) : (
        settingsMembers(members, view.members).map((m) => {
          const presence = m.kind === "person" ? presenceOf(store, m.person) : null
          const custom = m.kind === "person" ? customOf(store, m.person) : null
          return (
            <View key={m.id} style={s.row}>
              {m.kind === "person" ? (
                <Avatar
                  name={m.person.person.displayName}
                  color={m.person.person.avatarColor}
                  size={36}
                  dot={presence}
                />
              ) : (
                <Avatar name={m.bot.bot.displayName} color="#4f46e5" bot size={36} dot={botDot(store, m.bot)} />
              )}
              <View style={s.who}>
                <View style={s.line}>
                  <Text numberOfLines={1} style={[s.memberName, { color: c.ink }]}>
                    {m.kind === "person" ? m.person.person.displayName : m.bot.bot.displayName}
                  </Text>
                  {m.kind === "bot" ? <BotBadge /> : null}
                </View>
                <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 }}>
                  {m.kind === "person"
                    ? [
                        `@${m.person.person.handle}`,
                        presence ? presenceWords(presence) : null,
                        custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : `@${m.bot.bot.handle}`}
                </Text>
              </View>
              {m.role !== "member" ? (
                <Text style={[s.role, { color: c.ink2, backgroundColor: c.surface2 }]}>{t(`role.${m.role}`)}</Text>
              ) : null}
            </View>
          )
        })
      )}
    </Sheet>
  )
}

const s = StyleSheet.create({
  photo: { alignItems: "center", gap: 8 },
  photoButtons: { flexDirection: "row", gap: 8 },
  name: { fontSize: 18, fontWeight: "600", textAlign: "center" },
  heading: { marginTop: 8, fontSize: 12, fontWeight: "600", letterSpacing: 0.6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  who: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  memberName: { flexShrink: 1, fontSize: 15, fontWeight: "500" },
  role: {
    fontSize: 12,
    fontWeight: "600",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    overflow: "hidden",
  },
})
