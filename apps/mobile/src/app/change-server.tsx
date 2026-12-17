import { router } from "expo-router"
import { useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { useAccounts } from "../accounts/provider.tsx"
import { errorMessage } from "../components/toast.tsx"
import { Button, ErrorText, Field } from "../components/ui.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

export default function ChangeServer() {
  const c = useColors()
  const { server, defaultServerUrl, changeServer, resetServer } = useAccounts()
  const [url, setUrl] = useState(server.url === defaultServerUrl ? "" : server.url)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const use = async () => {
    setBusy(true)
    setError(null)
    try {
      await changeServer(url)
      router.back()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <View style={[s.sheet, { backgroundColor: c.bg }]}>
      <Text style={[s.h1, { color: c.ink }]}>{t("server.change")}</Text>
      <Text style={[s.sub, { color: c.muted }]}>{t("server.sub")}</Text>
      <Field
        label={t("server.address")}
        placeholder="https://nawah.example.com"
        value={url}
        onChangeText={setUrl}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        autoFocus
        onSubmitEditing={use}
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button
        label={busy ? t("server.checking") : t("server.use")}
        onPress={use}
        disabled={busy || url.trim() === ""}
      />
      {server.url !== defaultServerUrl ? (
        <Button
          kind="plain"
          label={t("server.useDefault")}
          onPress={() => {
            resetServer()
            router.back()
          }}
        />
      ) : null}
    </View>
  )
}

const s = StyleSheet.create({
  sheet: { flex: 1, padding: 24, gap: 16 },
  h1: { fontSize: 20, fontWeight: "700" },
  sub: { fontSize: 14, marginTop: -8 },
})
