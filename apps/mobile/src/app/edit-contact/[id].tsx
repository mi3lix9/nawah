// Add to contacts / Edit contact (web EditContactDialog): my own name for them; only I see it.
import { isContact, personById, shownName } from "@nawah/client"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { confirm } from "../../components/confirm.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { Button, Field } from "../../components/ui.tsx"
import { Sheet } from "../../features/group/sheet.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { removeContact, saveContact } from "../../features/privacy/actions.ts"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

export default function EditContact() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const id = useLocalSearchParams<{ id: string }>().id ?? ""
  const p =
    personById(store, id) ??
    Object.values(store.conversations)
      .flatMap((v) => v.members.people)
      .find((x) => x.person.id === id)
  // Fixed when the sheet opens: saving makes them a contact, which mustn't flip the button mid-save.
  const [adding] = useState(() => !isContact(store, id))
  const [name, setName] = useState(p?.person.contact?.name ?? p?.person.displayName ?? "")
  const [busy, setBusy] = useState(false)
  if (!p)
    return (
      <Sheet title={t("contacts.edit")}>
        <Text style={{ color: c.muted }}>{t("person.gone")}</Text>
      </Sheet>
    )
  const save = () => {
    if (busy) return
    const n = name.trim()
    setBusy(true)
    saveContact(session, id, n === "" || n === p.person.displayName ? null : n, adding)
      .then(() => {
        router.back()
        if (adding) toast(t("contacts.added", { name: n || p.person.displayName }))
      }, toastError)
      .finally(() => setBusy(false))
  }
  const remove = () =>
    confirm({
      title: t("contacts.removeName", { name: shownName(p.person) }),
      body: t("contacts.removeBody"),
      action: t("contacts.remove"),
      onConfirm: () =>
        void removeContact(session, id).then(() => {
          router.back()
          toast(t("contacts.removed", { name: shownName(p.person) }))
        }, toastError),
    })
  return (
    <Sheet title={t(adding ? "contacts.add" : "contacts.edit")}>
      <View style={s.who}>
        <MemberAvatar member={p.person} name={p.person.displayName} color={p.person.avatarColor} size={44} />
        <View style={s.flex}>
          <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
            {p.person.displayName}
          </Text>
          <Text numberOfLines={1} style={[s.handle, { color: c.muted }]}>{`@${p.person.handle}`}</Text>
        </View>
      </View>
      <Field
        label={t("contacts.name")}
        value={name}
        onChangeText={setName}
        placeholder={p.person.displayName}
        maxLength={60}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={save}
      />
      <Text style={[s.hint, { color: c.muted }]}>{t("contacts.nameHint")}</Text>
      <Button label={t(adding ? "contacts.add" : "common.save")} disabled={busy} onPress={save} />
      {adding ? null : <Button kind="danger" label={t("contacts.remove")} onPress={remove} />}
    </Sheet>
  )
}

const s = StyleSheet.create({
  who: { flexDirection: "row", alignItems: "center", gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: "500" },
  handle: { fontSize: 12, writingDirection: "ltr", textAlign: "left" },
  hint: { fontSize: 12, marginTop: -8 },
})
