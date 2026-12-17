import type { Person } from "@nawah/contracts"
import { useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast } from "../../components/toast.tsx"
import { Button, ErrorText, Field } from "../../components/ui.tsx"
import { MemberAvatar, PhotoButtons } from "../../features/photo/photo.tsx"
import { Group, Inset, Page } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** Profile: photo, name, and the handle (which never changes). */
export default function ProfilePage() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const me = store.me
  // null until edited: the field follows my name, even when it loads after the page opens.
  const [edited, setName] = useState<string | null>(null)
  const name = edited ?? me?.person.displayName ?? ""
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!me) return <Page>{null}</Page>

  // Show the change now; PersonChanged confirms it for every screen.
  const run = (f: () => Promise<Person | null>, done?: string) => {
    if (busy) return
    setBusy(true)
    setError(null)
    f().then(
      (p) => {
        if (p) session.update((s) => (s.me ? { ...s, me: { ...s.me, person: p } } : s))
        if (p && done) toast(done)
        setBusy(false)
      },
      (e: Error) => (setError(e.message), setBusy(false)),
    )
  }
  const trimmed = name.trim()

  return (
    <Page>
      <View style={s.photo}>
        <MemberAvatar member={me.person} name={me.person.displayName} color={me.person.avatarColor} size={104} />
        <PhotoButtons
          has={me.person.photoUpdatedAt !== null}
          save={(photo) => session.call("me.setPhoto", { photo })}
          onSaved={(person) => session.update((s) => (s.me ? { ...s, me: { ...s.me, person } } : s))}
        />
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Group title={t("mySettings.name")}>
        <Inset>
          <Field label={t("mySettings.name")} maxLength={60} value={name} onChangeText={setName} autoComplete="name" />
          <Button
            label={t("common.save")}
            disabled={busy || trimmed === "" || trimmed === me.person.displayName}
            onPress={() =>
              run(
                () =>
                  // Saved: the field follows my name again, so a rename on another device shows here.
                  session.call("me.update", { displayName: trimmed }).then((p) => (setName(null), p)),
                t("profile.nameSaved"),
              )
            }
          />
        </Inset>
      </Group>
      <Group title={t("mySettings.handle")} note={t("mySettings.handleNote")}>
        <Inset>
          <Text selectable style={[s.handle, { color: c.ink, writingDirection: "ltr" }]}>
            @{me.person.handle}
          </Text>
        </Inset>
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  photo: { alignItems: "center", gap: 8 },
  handle: { fontSize: 16 },
})
