import { rowTime, timeLabel } from "@nawah/client"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated"
import { confirmDestructive } from "../../components/feel.ts"
import { toast, toastError } from "../../components/toast.tsx"
import { Icon, StatusDot } from "../../components/ui.tsx"
import { useBotsAndComputers } from "../../features/settings/hooks.ts"
import { EmptyState } from "../../features/settings/empty.tsx"
import { Divider, Group, Inset, Page } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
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
    toast(t("common.copied"))
    setTimeout(() => setCopied(false), 3000)
  }
  const revoke = (connectorId: string, name: string) =>
    confirmDestructive({
      title: t("me.revokeTitle", { name }),
      body: t("me.revokeBody"),
      action: t("me.revoke"),
      onConfirm: () =>
        void session.call("connectors.revoke", { connectorId: connectorId as never }).then(load, toastError),
    })

  return (
    <Page>
      <Group title={t("computers.list")}>
        {store.connectors.length === 0 ? (
          <EmptyState art="computers" title={t("me.noComputers")} />
        ) : (
          store.connectors.map((k, i) => (
            <Animated.View key={k.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
              {i > 0 ? <Divider inset={false} /> : null}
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
                    {t("me.computerLine", {
                      version: k.t3Version,
                      state: k.online
                        ? t("me.online")
                        : k.lastSeenAt
                          ? t("me.lastSeen", { time: rowTime(k.lastSeenAt, Date.now()) })
                          : t("me.neverConnected"),
                    })}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("me.revokeNamed", { name: k.name })}
                  onPress={() => revoke(k.id, k.name)}
                  style={[s.smallButton, { borderColor: c.ruleStrong }]}
                >
                  <Text style={[s.small, { color: c.danger, fontWeight: "500" }]}>{t("me.revoke")}</Text>
                </Pressable>
              </View>
            </Animated.View>
          ))
        )}
      </Group>
      <Group title={t("computers.connect")}>
        <Inset>
          {link ? (
            linkExpired ? (
              <View style={s.row}>
                <Text accessibilityRole="text" style={[s.small, s.flex, { color: c.ink2 }]}>
                  {t("me.expired")}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void connect()}
                  style={[s.smallButton, { borderColor: c.ruleStrong }]}
                >
                  <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>{t("me.newCommand")}</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                <Text style={[s.small, { color: c.ink2 }]}>{t("me.runThis", { time: timeLabel(link.expiresAt) })}</Text>
                <View style={[s.command, { backgroundColor: c.surface2 }]}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.flex}>
                    <Text selectable accessibilityLabel={t("me.connectorCommand")} style={[s.code, { color: c.ink }]}>
                      {link.command}
                    </Text>
                  </ScrollView>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copy(link.command)}
                    style={[s.copy, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}
                  >
                    <Icon name={copied ? "check" : "copy"} size={15} />
                    <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>
                      {copied ? t("common.copied") : t("me.copy")}
                    </Text>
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
              <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>{t("me.connect")}</Text>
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
    paddingStart: 12,
    marginTop: 12,
  },
  code: { fontFamily: "monospace", fontSize: 12, writingDirection: "ltr" },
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
