import { botDot, botStateWords } from "@nawah/client"
import { router } from "expo-router"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toastError } from "../../components/toast.tsx"
import { BotBadge } from "../../components/ui.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { useBotsAndComputers } from "../../features/settings/hooks.ts"
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated"
import { EmptyState } from "../../features/settings/empty.tsx"
import { Divider, Group, Page, Row } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** My Bots: each with its state and computer, a chat and its settings. */
export default function BotsPage() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  useBotsAndComputers()
  const openBotChat = (botId: string) =>
    session.call("bots.openChat", { botId: botId as never }).then((conv) => router.push(`/c/${conv.id}`), toastError)

  return (
    <Page>
      <Group title={t("me.bots")}>
        {store.bots.length === 0 ? (
          <EmptyState art="bots" title={t("me.noBots")} />
        ) : (
          store.bots.map((b, i) => {
            const st = store.botStatus[b.bot.id] ?? b.status
            const machine = store.connectors.find((k) => k.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
            return (
              <Animated.View key={b.bot.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
                {i > 0 ? <Divider inset={false} /> : null}
                <View style={s.item}>
                  <MemberAvatar
                    member={b.bot}
                    name={b.bot.displayName}
                    color="#4f46e5"
                    bot
                    size={40}
                    dot={botDot(store, b)}
                  />
                  <View style={s.flex}>
                    <View style={s.row}>
                      <Text numberOfLines={1} style={[s.itemTitle, { color: c.ink }]}>
                        {b.bot.displayName}
                      </Text>
                      <BotBadge />
                    </View>
                    <Text numberOfLines={2} style={[s.tiny, { color: c.muted }]}>
                      {`@${b.bot.handle} · `}
                      {t("me.botLine", {
                        state: botStateWords(st.state, st.detail),
                        machine,
                        project: b.bot.t3ProjectName,
                      })}
                    </Text>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => void openBotChat(b.bot.id)} style={s.ghost}>
                    <Text style={[s.small, { color: c.accent, fontWeight: "500" }]}>{t("home.chat")}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push(`/bot-settings/${b.bot.id}`)}
                    style={s.ghost}
                  >
                    <Text style={[s.small, { color: c.accent, fontWeight: "500" }]}>{t("me.settings")}</Text>
                  </Pressable>
                </View>
              </Animated.View>
            )
          })
        )}
      </Group>
      <Group>
        <Row
          icon="plus"
          accent
          label={t("me.newBot")}
          onPress={() => router.push({ pathname: "/new", params: { kind: "bot" } })}
        />
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  small: { fontSize: 14 },
  tiny: { fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingStart: 16, paddingEnd: 8 },
  itemTitle: { flexShrink: 1, fontSize: 15, fontWeight: "500" },
  ghost: { height: 36, paddingHorizontal: 8, justifyContent: "center", borderRadius: 999 },
})
