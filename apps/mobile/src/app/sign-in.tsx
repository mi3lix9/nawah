import { router } from "expo-router"
import { useEffect, useState } from "react"
import { Image, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native"
import { serverHost } from "../accounts/accounts.ts"
import { useAccounts } from "../accounts/provider.tsx"
import { errorMessage } from "../components/toast.tsx"
import { peekInvite, takeInvite } from "../features/group/invite.ts"
import { Button, ErrorText, Field } from "../components/ui.tsx"
import { t } from "../i18n/index.ts"
import { radius, useColors } from "../theme.ts"

/** Copy and fields from the web's `features/auth/view.ts`, plus which server it signs in to. */
export default function SignIn() {
  const c = useColors()
  const { server, defaultServerUrl, authenticate, resetServer, changeServer } = useAccounts()
  const [up, setUp] = useState(false)
  const [f, setF] = useState({ email: "", password: "", handle: "", displayName: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  // Opened by an invite while signed out: sign in to the invite's server (if it answers; else keep this one).
  useEffect(() => {
    const target = peekInvite()?.server
    if (target && target !== server.url) changeServer(target).catch(() => {})
  }, [])
  useEffect(() => {
    if (!done) return
    router.dismissTo("/")
    // An invite sent the person here: open it now that they have an account.
    const invite = takeInvite()
    if (invite) {
      router.push({
        pathname: "/join/[code]",
        params: { code: invite.code, ...(invite.server ? { server: invite.server } : {}) },
      })
    }
  }, [done])
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v })

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await authenticate({ mode: up ? "sign-up" : "sign-in", ...f })
      resetServer()
      setDone(true)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={[s.screen, { backgroundColor: c.surface }]}>
      <ScrollView contentContainerStyle={s.center} keyboardShouldPersistTaps="handled">
        <View style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>
          <View>
            <Image source={require("../../assets/icon.png")} style={s.logo} />
            <Text style={[s.h1, { color: c.ink }]}>{up ? t("auth.makeAccount") : t("auth.signInTo")}</Text>
            <Text style={[s.sub, { color: c.muted }]}>{t("auth.sub")}</Text>
          </View>
          <View style={[s.server, { backgroundColor: c.surface, borderColor: c.rule }]}>
            <View style={s.serverText}>
              <Text style={[s.serverLabel, { color: c.muted }]}>
                {server.url === defaultServerUrl ? t("auth.server") : t("auth.customServer")}
              </Text>
              <Text numberOfLines={1} style={[s.serverName, { color: c.ink }]}>
                {server.name ?? serverHost(server.url)}
              </Text>
            </View>
            <Text
              accessibilityRole="link"
              onPress={() => router.push("/change-server")}
              style={[s.link, { color: c.accent }]}
            >
              {t("server.change")}
            </Text>
          </View>
          <Field
            label={t("auth.email")}
            value={f.email}
            onChangeText={set("email")}
            autoComplete="email"
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <Field
            label={t("auth.password")}
            value={f.password}
            onChangeText={set("password")}
            secureTextEntry
            autoComplete={up ? "new-password" : "current-password"}
          />
          {up ? (
            <Field
              label={t("auth.handle")}
              value={f.handle}
              onChangeText={set("handle")}
              autoComplete="username"
              autoCapitalize="none"
            />
          ) : null}
          {up ? (
            <Field
              label={t("auth.displayName")}
              value={f.displayName}
              onChangeText={set("displayName")}
              autoComplete="name"
            />
          ) : null}
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button
            label={busy ? t("auth.oneMoment") : up ? t("auth.signUp") : t("auth.signIn")}
            onPress={submit}
            disabled={busy}
          />
          <Text style={[s.toggle, { color: c.muted }]}>
            {up ? t("auth.haveAccount") : t("auth.newHere")}
            <Text style={{ color: c.accent, fontWeight: "600" }} onPress={() => setUp(!up)}>
              {up ? t("auth.signIn") : t("auth.signUp")}
            </Text>
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  center: { flexGrow: 1, justifyContent: "center", padding: 16 },
  card: { gap: 16, borderRadius: 24, borderWidth: 1, padding: 24 },
  logo: { width: 44, height: 44, borderRadius: 11 },
  h1: { marginTop: 8, fontSize: 24, fontWeight: "700" },
  sub: { fontSize: 14 },
  server: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: radius, padding: 12 },
  serverText: { flex: 1 },
  serverLabel: { fontSize: 12 },
  serverName: { fontSize: 15, fontWeight: "600" },
  link: { fontSize: 14, fontWeight: "600" },
  toggle: { textAlign: "center", fontSize: 14 },
})
