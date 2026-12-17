import * as Clipboard from "expo-clipboard"
import { useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, Share, StyleSheet, Text, View } from "react-native"
import { useAccounts } from "../../../accounts/provider.tsx"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Button, Icon } from "../../../components/ui.tsx"
import { inviteLink } from "../../../features/group/invite.ts"
import { Sheet } from "../../../features/group/sheet.tsx"
import { t } from "../../../i18n/index.ts"
import { radius, useColors } from "../../../theme.ts"

/** The web's Invite sheet: a 7-day link, plus its code and the native share sheet. */
export default function Invite() {
  const c = useColors()
  const session = useSession()
  const server = useAccounts().active?.serverUrl ?? ""
  const { id } = useLocalSearchParams<{ id: string }>()
  const name = useSessionState().store.groups[id]?.group.name ?? t("invite.aGroup")
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    session.call("groups.createInvite", { groupId: id as never, expiresInMs: 7 * 86_400_000, maxUses: null }).then(
      (i) => setCode(i.code),
      (e: Error) => toast(e.message),
    )
  }, [session, id])
  const url = code ? inviteLink(server, code) : null
  const copy = (text: string) => Clipboard.setStringAsync(text).then(() => toast(t("common.copied")))
  return (
    <Sheet title={t("group.invite")}>
      <Text style={[s.text, { color: c.ink2 }]}>{t("invite.anyone")}</Text>
      {!url || !code ? (
        <Text accessibilityRole="text" style={[s.text, { color: c.muted }]}>
          {t("invite.making")}
        </Text>
      ) : (
        <>
          <Box label={t("invite.copyLink")} text={url} onCopy={() => copy(url)} />
          <Box label={t("invite.copyCode")} text={code} onCopy={() => copy(code)} mono />
          <Button
            label={t("invite.share")}
            onPress={() => void Share.share({ message: t("invite.message", { name, url, code }) })}
          />
        </>
      )}
    </Sheet>
  )
}

const Box = (p: { label: string; text: string; onCopy: () => void; mono?: boolean }) => {
  const c = useColors()
  return (
    <View style={[s.box, { backgroundColor: c.surface2 }]}>
      <Text selectable numberOfLines={2} style={[s.boxText, { color: c.ink }, p.mono && s.mono]}>
        {p.text}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={p.label} hitSlop={8} onPress={p.onCopy}>
        <Icon name="copy" size={18} />
      </Pressable>
    </View>
  )
}

const s = StyleSheet.create({
  text: { fontSize: 14 },
  box: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radius, padding: 12 },
  boxText: { flex: 1, fontSize: 13, fontFamily: "monospace", writingDirection: "ltr" },
  mono: { fontSize: 18, letterSpacing: 1 },
})
