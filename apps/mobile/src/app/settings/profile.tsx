import { personPhotoKey } from "@nawah/client"
import type { Person } from "@nawah/contracts"
import { useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { PersonAvatar, pickPhoto, rememberPhoto } from "../../components/photo.tsx"
import { toast } from "../../components/toast.tsx"
import { Button, ErrorText, Field } from "../../components/ui.tsx"
import { photoUri } from "../../features/group/logic.ts"
import { Group, Inset, Page } from "../../features/settings/ui.tsx"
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
  const changePhoto = () =>
    run(async () => {
      const data = await pickPhoto()
      if (!data) return null
      const p = await session.call("me.setPhoto", { photo: { contentType: "image/jpeg", data } })
      rememberPhoto(personPhotoKey(p), photoUri({ contentType: "image/jpeg", data }))
      return p
    })
  const trimmed = name.trim()

  return (
    <Page>
      <View style={s.photo}>
        <PersonAvatar person={me.person} size={104} />
        <View style={s.buttons}>
          <Button label="Change photo" kind="plain" disabled={busy} onPress={changePhoto} />
          {me.person.photoUpdatedAt !== null ? (
            <Button
              label="Remove photo"
              kind="danger"
              disabled={busy}
              onPress={() => run(() => session.call("me.setPhoto", { photo: null }))}
            />
          ) : null}
        </View>
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Group title="Name">
        <Inset>
          <Field label="Name" maxLength={60} value={name} onChangeText={setName} autoComplete="name" />
          <Button
            label="Save"
            disabled={busy || trimmed === "" || trimmed === me.person.displayName}
            onPress={() =>
              run(
                () =>
                  // Saved: the field follows my name again, so a rename on another device shows here.
                  session.call("me.update", { displayName: trimmed }).then((p) => (setName(null), p)),
                "Name saved",
              )
            }
          />
        </Inset>
      </Group>
      <Group title="Handle" note="Your handle can't be changed.">
        <Inset>
          <Text selectable style={[s.handle, { color: c.ink }]}>
            @{me.person.handle}
          </Text>
        </Inset>
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  photo: { alignItems: "center", gap: 8 },
  buttons: { flexDirection: "row", gap: 8 },
  handle: { fontSize: 16 },
})
