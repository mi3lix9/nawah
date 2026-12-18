import type { Group, InvitePreview } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { colorFor } from "@nawah/ui/names"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { serverHost } from "../../accounts/accounts.ts"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSession } from "../../bridge/provider.tsx"
import { success } from "../../components/feel.ts"
import { toast } from "../../components/toast.tsx"
import { Avatar, Button } from "../../components/ui.tsx"
import { inviteAccount, rememberInvite } from "../../features/group/invite.ts"
import { Celebration } from "../../features/onboarding/celebration.tsx"
import { normalizeServerUrl } from "../../accounts/accounts.ts"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** The web's Join page (`features/join/view.ts`). An invite for another server offers that server's account. */
export default function Join() {
  const accounts = useAccounts()
  const { code, server } = useLocalSearchParams<{ code: string; server?: string }>()
  // Open now: no sign-in needs to open it later.
  useEffect(() => rememberInvite(null), [])
  // Joined: a moment of confetti over the card, then the Group.
  const [joined, setJoined] = useState<Group | null>(null)
  const which = inviteAccount(
    accounts.state?.accounts ?? [],
    accounts.active!,
    server ? normalizeServerUrl(server) : null,
  )
  return (
    <View style={s.screen}>
      <Card>
        {which._tag === "active" ? (
          <Preview code={code} onJoined={(g) => (success(), setJoined(g))} />
        ) : (
          <OtherServer
            host={serverHost(server!)}
            action={
              which._tag === "switch"
                ? {
                    label: t("join.switchTo", { account: accounts.label(which.account) }),
                    run: () => accounts.switchTo(which.account.id),
                  }
                : {
                    label: t("join.signInTo", { host: serverHost(server!) }),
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
      {joined ? (
        <Celebration
          hero="success"
          line={t("moment.joined", { name: joined.name })}
          onDone={() => router.replace(`/g/${joined.id}`)}
        />
      ) : null}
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
      <Text style={[s.h1, { color: c.ink }]}>{t("join.otherServer", { host })}</Text>
      <Text style={[s.muted, { color: c.muted }]}>{t("join.perServer")}</Text>
      <View style={s.wide}>
        <Button label={action.label} onPress={() => void action.run().catch((e: Error) => toast(e.message))} />
      </View>
    </>
  )
}

const Preview = ({ code, onJoined }: { code: string; onJoined: (g: Group) => void }) => {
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
        <Text style={[s.h1, { color: c.ink }]}>{t("join.broken")}</Text>
        <Text accessibilityRole="alert" style={[s.muted, { color: c.muted }]}>
          {error}
        </Text>
        <Text accessibilityRole="link" style={[s.link, { color: c.accent }]} onPress={() => router.dismissTo("/")}>
          {t("common.backToChats")}
        </Text>
      </>
    )
  if (!preview) return <Text style={[s.muted, { color: c.muted }]}>{t("join.loading")}</Text>
  return (
    <>
      <Avatar name={preview.group.name} color={colorFor(preview.group.name)} shape="square" size={72} />
      <Text style={[s.muted, { color: c.muted }]}>{t("join.invited")}</Text>
      <Text style={[s.h1, { color: c.ink, fontSize: 24 }]}>{preview.group.name}</Text>
      <Text style={[s.muted, { color: c.muted }]}>
        {t("join.meta", {
          count: preview.memberCount,
          date: new Date(preview.expiresAt).toLocaleDateString(intlTag()),
        })}
      </Text>
      <View style={s.wide}>
        <Button
          label={t("join.join")}
          disabled={busy}
          onPress={() => {
            setBusy(true)
            session.call("groups.join", { code }).then(
              (g) => onJoined(g),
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
