// A person's profile (web ProfileView, Telegram's): big photo, the name I see, last seen, Message, Add / Edit contact,
// Copy, details, then Remove contact and Block / Unblock.
import {
  customOf,
  isBlockedByMe,
  isContact,
  personById,
  presenceOf,
  sameId,
  shownName,
  statusWords,
} from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import * as Clipboard from "expo-clipboard"
import { router, Stack, useLocalSearchParams } from "expo-router"
import type { ReactNode } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { confirm } from "../../components/confirm.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { removeContact } from "../../features/privacy/actions.ts"
import { askBlock, askUnblock } from "../../features/privacy/ask.ts"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"

type IconName = Parameters<typeof Icon>[0]["name"]

const Action = ({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}
    >
      <View style={[s.actionCircle, { backgroundColor: c.surface2 }]}>
        <Icon name={icon} size={20} color={c.ink} />
      </View>
      <Text numberOfLines={1} style={[s.actionLabel, { color: c.ink2 }]}>
        {label}
      </Text>
    </Pressable>
  )
}

const Detail = ({ label, children, ltr }: { label: string; children: ReactNode; ltr?: boolean }) => {
  const c = useColors()
  return (
    <View style={s.detail}>
      <Text style={[s.detailLabel, { color: c.muted }]}>{label}</Text>
      <Text numberOfLines={1} style={[s.detailValue, { color: c.ink }, ltr && s.ltr]}>
        {children}
      </Text>
    </View>
  )
}

const ListRow = ({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: IconName
  label: string
  onPress: () => void
  danger: boolean
}) => {
  const c = useColors()
  const ink = danger ? c.danger : c.accent
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={{ color: c.hover }}
      style={({ pressed }) => [s.listRow, pressed && { backgroundColor: c.hover }]}
    >
      <Icon name={icon} size={18} color={ink} />
      <Text style={[s.listLabel, { color: ink }]}>{label}</Text>
    </Pressable>
  )
}

/** Anyone the store knows: Contacts, Blocked people, or a loaded conversation's members. */
const findPerson = (store: Parameters<typeof personById>[0], id: string): PersonWithStatus | null =>
  personById(store, id) ??
  Object.values(store.conversations)
    .flatMap((v) => v.members.people)
    .find((p) => p.person.id === id) ??
  null

export default function PersonPage() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const id = useLocalSearchParams<{ id: string }>().id ?? ""
  const p = findPerson(store, id)
  if (!p)
    return (
      <View style={[s.gone, { backgroundColor: c.bg }]}>
        <Text style={{ color: c.muted }}>{t("person.gone")}</Text>
      </View>
    )
  const me = sameId(p.person.id, store.me?.person.id)
  const name = shownName(p.person)
  const contact = isContact(store, p.person.id)
  const blocked = isBlockedByMe(store, p.person.id)
  const custom = customOf(store, p)
  const message = () =>
    void session.call("chats.open", { personId: p.person.id }).then((x) => router.push(`/c/${x.id}`), toastError)
  const copy = () => void Clipboard.setStringAsync(`@${p.person.handle}`).then(() => toast(t("common.copied")))
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={s.page}>
      <Stack.Screen options={{ title: t("person.title") }} />
      <View style={s.head}>
        <MemberAvatar
          member={p.person}
          name={p.person.displayName}
          color={p.person.avatarColor}
          size={112}
          dot={presenceOf(store, p)}
        />
        <Text accessibilityRole="header" numberOfLines={1} style={[s.name, { color: c.ink }]}>
          {name}
        </Text>
        <Text style={[s.status, { color: c.muted }]}>{statusWords(store, p, Date.now())}</Text>
      </View>
      <View style={s.actions}>
        {!me && !blocked ? <Action icon="chat" label={t("person.message")} onPress={message} /> : null}
        {!me ? (
          <Action
            icon={contact ? "userCheck" : "userPlus"}
            label={t(contact ? "contacts.edit" : "contacts.add")}
            onPress={() => router.push(`/edit-contact/${p.person.id}`)}
          />
        ) : null}
        <Action icon="copy" label={t("person.copy")} onPress={copy} />
      </View>
      <View style={[s.card, { backgroundColor: c.surface2 }]}>
        <Detail label={t("person.username")} ltr>
          <Text style={{ color: c.accent }}>{`@${p.person.handle}`}</Text>
        </Detail>
        {p.person.contact?.name && p.person.contact.name !== p.person.displayName ? (
          <Detail label={t("contacts.theirName")}>{p.person.displayName}</Detail>
        ) : null}
        {custom ? (
          <Detail label={t("person.status")}>{`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()}</Detail>
        ) : null}
        <Detail label={t("person.joined")}>
          {new Date(p.person.createdAt).toLocaleDateString(intlTag(), { month: "long", year: "numeric" })}
        </Detail>
      </View>
      {!me ? (
        <View style={[s.card, { backgroundColor: c.surface2 }]}>
          {contact ? (
            <ListRow
              icon="trash"
              danger
              label={t("contacts.remove")}
              onPress={() =>
                confirm({
                  title: t("contacts.removeName", { name }),
                  body: t("contacts.removeBody"),
                  action: t("contacts.remove"),
                  onConfirm: () =>
                    void removeContact(session, p.person.id).then(
                      () => toast(t("contacts.removed", { name })),
                      toastError,
                    ),
                })
              }
            />
          ) : null}
          <ListRow
            icon="ban"
            danger={!blocked}
            label={t(blocked ? "blocked.unblock" : "blocked.block")}
            onPress={() => (blocked ? askUnblock : askBlock)(session, p.person.id, name)}
          />
        </View>
      ) : null}
    </ScrollView>
  )
}

const s = StyleSheet.create({
  page: { padding: 16, paddingBottom: 40, gap: 16, width: "100%", maxWidth: 520, alignSelf: "center" },
  gone: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  head: { alignItems: "center", gap: 4, paddingTop: 8 },
  name: { marginTop: 12, fontSize: 20, fontWeight: "600" },
  status: { fontSize: 14 },
  actions: { flexDirection: "row", justifyContent: "center", gap: 8 },
  action: { width: 104, alignItems: "center", gap: 6 },
  actionCircle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  actionLabel: { fontSize: 12 },
  card: { borderRadius: radius + 4, overflow: "hidden" },
  detail: { paddingHorizontal: 16, paddingVertical: 8 },
  detailLabel: { fontSize: 12 },
  detailValue: { fontSize: 15 },
  ltr: { writingDirection: "ltr" },
  listRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  listLabel: { fontSize: 15 },
})
