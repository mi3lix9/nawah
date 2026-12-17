import type { InvitePreview } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { serverHost } from "../../accounts/accounts.ts"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSession } from "../../bridge/provider.tsx"
import { toast } from "../../components/toast.tsx"
import { Avatar, Button } from "../../components/ui.tsx"
import { inviteAccount, rememberInvite } from "../../features/group/invite.ts"
import { normalizeServerUrl } from "../../accounts/accounts.ts"
import { useColors } from "../../theme.ts"

/** The web's Join page (`features/join/view.ts`). An invite for another server offers that server's account. */
export default function Join() {
  const accounts = useAccounts()
  const { code, server } = useLocalSearchParams<{ code: string; server?: string }>()
  // Open now: no sign-in needs to open it later.
  useEffect(() => rememberInvite(null), [])
  const which = inviteAccount(
    accounts.state?.accounts ?? [],
    accounts.active!,
    server ? normalizeServerUrl(server) : null,
  )
  return (
    <View style={s.screen}>
      <Card>
        {which._tag === "active" ? (
          <Preview code={code} />
        ) : (
          <OtherServer
            host={serverHost(server!)}
            action={
              which._tag === "switch"
                ? {
                    label: `Switch to ${accounts.label(which.account)}`,
                    run: () => accounts.switchTo(which.account.id),
                  }
                : {
                    label: `Sign in to ${serverHost(server!)}`,
                    run: () =>
                      accounts.changeServer(server!).then(() => {
                        rememberInvite({ code, server: normalizeServerUrl(server!) })
                        router.push("/sign-in")
                      }),
                  }
            }
          />
        )}
      </Card>
    </View>
  )
}

const Card = ({ children }: { children: React.ReactNode }) => {
  const c = useColors()
  return <View style={[s.card, { borderColor: c.rule, backgroundColor: c.bg }]}>{children}</View>
}

const OtherServer = ({ host, action }: { host: string; action: { label: string; run: () => Promise<unknown> } }) => {
  const c = useColors()
  return (
    <>
      <Text style={[s.h1, { color: c.ink }]}>This invite is for {host}</Text>
      <Text style={[s.muted, { color: c.muted }]}>Accounts are per server. Use your account there to join.</Text>
      <View style={s.wide}>
        <Button label={action.label} onPress={() => void action.run().catch((e: Error) => toast(e.message))} />
      </View>
    </>
  )
}

const Preview = ({ code }: { code: string }) => {
  const c = useColors()
  const session = useSession()
  const [state, setState] = useState<{ preview: InvitePreview | null; error: string | null }>({
    preview: null,
    error: null,
  })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setState({ preview: null, error: null })
    session.call("groups.previewInvite", { code }).then(
      (preview) => setState({ preview, error: null }),
      (e: Error) => setState({ preview: null, error: e.message }),
    )
  }, [session, code])
  const { preview, error } = state
  if (error)
    return (
      <>
        <Text style={[s.h1, { color: c.ink }]}>This invite doesn't work</Text>
        <Text accessibilityRole="alert" style={[s.muted, { color: c.muted }]}>
          {error}
        </Text>
        <Text accessibilityRole="link" style={[s.link, { color: c.accent }]} onPress={() => router.dismissTo("/")}>
          Back to chats
        </Text>
      </>
    )
  if (!preview) return <Text style={[s.muted, { color: c.muted }]}>Loading the invite…</Text>
  return (
    <>
      <Avatar name={preview.group.name} color={colorFor(preview.group.name)} shape="square" size={72} />
      <Text style={[s.muted, { color: c.muted }]}>You're invited to</Text>
      <Text style={[s.h1, { color: c.ink, fontSize: 24 }]}>{preview.group.name}</Text>
      <Text style={[s.muted, { color: c.muted }]}>
        {`${preview.memberCount} member${preview.memberCount === 1 ? "" : "s"} · invite expires ${new Date(preview.expiresAt).toLocaleDateString()}`}
      </Text>
      <View style={s.wide}>
        <Button
          label="Join Group"
          disabled={busy}
          onPress={() => {
            setBusy(true)
            session.call("groups.join", { code }).then(
              (g) => router.replace(`/g/${g.id}`),
              (e: Error) => (toast(e.message), setBusy(false)),
            )
          }}
        />
      </View>
    </>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 384, alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 24, padding: 24 },
  h1: { fontSize: 20, fontWeight: "700", textAlign: "center" },
  muted: { fontSize: 14, textAlign: "center" },
  link: { fontSize: 14, fontWeight: "600" },
  wide: { alignSelf: "stretch", marginTop: 8 },
})
