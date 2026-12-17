import { rowTime, timeLabel } from "@nawah/client"
import * as Clipboard from "expo-clipboard"
import { Fragment, useState } from "react"
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { Icon, StatusDot } from "../../components/ui.tsx"
import { useBotsAndComputers } from "../../features/settings/hooks.ts"
import { Divider, Group, Inset, Page } from "../../features/settings/ui.tsx"
import { radius, useColors } from "../../theme.ts"

/** My computers: the ones running Bots, and a one-time command to connect another. */
export default function ComputersPage() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const { load, link, linkExpired, connect } = useBotsAndComputers()
  const [copied, setCopied] = useState(false)

  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text)
    setCopied(true)
    toast("Copied")
    setTimeout(() => setCopied(false), 3000)
  }
  const revoke = (connectorId: string, name: string) =>
    Alert.alert(`Revoke ${name}?`, "Its Bots stop answering until you connect it again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Revoke",
        style: "destructive",
        onPress: () =>
          void session.call("connectors.revoke", { connectorId: connectorId as never }).then(load, toastError),
      },
    ])

  return (
    <Page>
      <Group title="Computers">
        {store.connectors.length === 0 ? (
          <Inset>
            <Text style={[s.small, { color: c.muted }]}>No computers yet. Connect one to run Bots on it.</Text>
          </Inset>
        ) : (
          store.connectors.map((k, i) => (
            <Fragment key={k.id}>
              {i > 0 ? <Divider /> : null}
              <View style={s.item}>
                <View style={[s.tile, { backgroundColor: c.surface2 }]}>
                  <Icon name="laptop" size={20} />
                </View>
                <View style={s.flex}>
                  <View style={s.row}>
                    <Text style={[s.itemTitle, { color: c.ink }]}>{k.name}</Text>
                    <StatusDot dot={k.online ? "online" : "offline"} size={8} />
                  </View>
                  <Text style={[s.tiny, { color: c.muted }]}>
                    {`T3 ${k.t3Version} · ${k.online ? "online" : k.lastSeenAt ? `last seen ${rowTime(k.lastSeenAt, Date.now())}` : "never connected"}`}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Revoke ${k.name}`}
                  onPress={() => revoke(k.id, k.name)}
                  style={[s.smallButton, { borderColor: c.ruleStrong }]}
                >
                  <Text style={[s.small, { color: c.danger, fontWeight: "500" }]}>Revoke</Text>
                </Pressable>
              </View>
            </Fragment>
          ))
        )}
      </Group>
      <Group title="Connect">
        <Inset>
          {link ? (
            linkExpired ? (
              <View style={s.row}>
                <Text accessibilityRole="text" style={[s.small, s.flex, { color: c.ink2 }]}>
                  That command expired.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void connect()}
                  style={[s.smallButton, { borderColor: c.ruleStrong }]}
                >
                  <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>New command</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                <Text style={[s.small, { color: c.ink2 }]}>
                  {`Run this on the computer, with T3 running. The code works once, until ${timeLabel(link.expiresAt)}.`}
                </Text>
                <View style={[s.command, { backgroundColor: c.surface2 }]}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.flex}>
                    <Text selectable accessibilityLabel="Connector command" style={[s.code, { color: c.ink }]}>
                      {link.command}
                    </Text>
                  </ScrollView>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copy(link.command)}
                    style={[s.copy, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}
                  >
                    <Icon name={copied ? "check" : "copy"} size={15} />
                    <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>{copied ? "Copied" : "Copy"}</Text>
                  </Pressable>
                </View>
              </View>
            )
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => (setCopied(false), void connect())}
              style={[s.secondary, { borderColor: c.ruleStrong }]}
            >
              <Icon name="plus" size={16} color={c.ink} />
              <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>Connect this computer</Text>
            </Pressable>
          )}
        </Inset>
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  small: { fontSize: 14 },
  tiny: { fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingHorizontal: 16 },
  tile: { width: 40, height: 40, borderRadius: radius, alignItems: "center", justifyContent: "center" },
  itemTitle: { fontSize: 15, fontWeight: "500" },
  smallButton: { height: 32, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, justifyContent: "center" },
  command: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius,
    padding: 8,
    paddingLeft: 12,
    marginTop: 12,
  },
  code: { fontFamily: "monospace", fontSize: 12 },
  copy: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
  },
  secondary: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    height: 36,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
  },
})
