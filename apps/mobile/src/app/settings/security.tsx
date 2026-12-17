import type { SessionInfo } from "@nawah/contracts"
import { Fragment, useEffect, useState } from "react"
import { Alert, Pressable, StyleSheet, Text, View } from "react-native"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSession } from "../../bridge/provider.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { Button, ErrorText, Field, Icon } from "../../components/ui.tsx"
import { sessionWords } from "../../features/settings/sections.ts"
import { Divider, Group, Inset, Page, Row } from "../../features/settings/ui.tsx"
import { useColors } from "../../theme.ts"

const signedIn = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

/** Security: password, where I'm signed in, and signing out. */
export default function SecurityPage() {
  const c = useColors()
  const session = useSession()
  const accounts = useAccounts()
  const account = accounts.active
  const [sessions, setSessions] = useState<ReadonlyArray<SessionInfo> | null>(null)
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => session.call("me.sessions", {}).then(setSessions, toastError)
  useEffect(() => void load(), [session])

  const signOut = () => account && void accounts.signOut(account.id)
  const changePassword = () => {
    if (pw.next.length < 8) return setError("Use a new password of at least 8 characters.")
    if (pw.next !== pw.confirm) return setError("The new passwords don't match.")
    setBusy(true)
    setError(null)
    session.call("me.changePassword", { current: pw.current, next: pw.next }).then(
      () => {
        setPw({ current: "", next: "", confirm: "" })
        setBusy(false)
        toast("Password changed. Other sessions are signed out.")
        void load()
      },
      (e: Error) => (setError(e.message), setBusy(false)),
    )
  }
  // This device's session is this account: ending it signs out here.
  const revoke = (s: SessionInfo) =>
    s.current ? signOut() : void session.call("me.revokeSession", { sessionId: s.id }).then(load, toastError)
  const revokeOthers = () =>
    Alert.alert("Sign out all other sessions?", "Every other device signed in to this account is signed out.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out others",
        style: "destructive",
        onPress: () => void session.call("me.revokeOtherSessions", {}).then(load, toastError),
      },
    ])
  const others = sessions?.filter((s) => !s.current).length ?? 0

  return (
    <Page>
      <Group title="Change password">
        <Inset>
          <Field
            label="Current password"
            secureTextEntry
            autoComplete="current-password"
            value={pw.current}
            onChangeText={(current) => setPw({ ...pw, current })}
          />
          <Field
            label="New password"
            secureTextEntry
            autoComplete="new-password"
            value={pw.next}
            onChangeText={(next) => setPw({ ...pw, next })}
          />
          <Field
            label="Confirm new password"
            secureTextEntry
            autoComplete="new-password"
            value={pw.confirm}
            onChangeText={(confirm) => setPw({ ...pw, confirm })}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            label="Change password"
            disabled={busy || pw.current === "" || pw.next === ""}
            onPress={changePassword}
          />
        </Inset>
      </Group>

      <Group title="Sessions" note="Signing out a session ends it on that device.">
        {!sessions ? (
          <Inset>
            <Text style={{ color: c.muted, fontSize: 14 }}>Loading…</Text>
          </Inset>
        ) : (
          sessions.map((x, i) => {
            const w = sessionWords(x, signedIn(x.createdAt))
            return (
              <Fragment key={x.id}>
                {i > 0 ? <Divider /> : null}
                <View style={s.item}>
                  <View style={[s.tile, { backgroundColor: c.surface2 }]}>
                    <Icon name="laptop" size={18} />
                  </View>
                  <View style={s.flex}>
                    <Text numberOfLines={1} style={[s.title, { color: c.ink }]}>
                      {w.title}
                    </Text>
                    <Text numberOfLines={2} style={[s.sub, { color: x.current ? c.accent : c.muted }]}>
                      {w.sub}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Sign out ${w.title}`}
                    onPress={() => revoke(x)}
                    style={[s.small, { borderColor: c.ruleStrong }]}
                  >
                    <Text style={[s.smallText, { color: c.danger }]}>Sign out</Text>
                  </Pressable>
                </View>
              </Fragment>
            )
          })
        )}
        {others > 0 ? (
          <>
            <Divider />
            <Row label="Sign out all other sessions" danger chevron={false} onPress={revokeOthers} />
          </>
        ) : null}
      </Group>

      <Group>
        <Row icon="logout" label="Sign out" danger chevron={false} onPress={signOut} />
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingHorizontal: 16 },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 15, fontWeight: "500" },
  sub: { fontSize: 12, marginTop: 1 },
  small: { height: 32, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, justifyContent: "center" },
  smallText: { fontSize: 14, fontWeight: "500" },
})
