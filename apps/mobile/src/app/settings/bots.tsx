import { botDot, botStateWords } from "@nawah/client"
import { router } from "expo-router"
import { Fragment } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toastError } from "../../components/toast.tsx"
import { BotBadge } from "../../components/ui.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { useBotsAndComputers } from "../../features/settings/hooks.ts"
import { Divider, Group, Inset, Page, Row } from "../../features/settings/ui.tsx"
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
      <Group title="Bots">
        {store.bots.length === 0 ? (
          <Inset>
            <Text style={[s.small, { color: c.muted }]}>No Bots yet.</Text>
          </Inset>
        ) : (
          store.bots.map((b, i) => {
            const st = store.botStatus[b.bot.id] ?? b.status
            const machine = store.connectors.find((k) => k.id === b.bot.connectorId)?.name ?? "its owner's computer"
            return (
              <Fragment key={b.bot.id}>
                {i > 0 ? <Divider /> : null}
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
                      {`@${b.bot.handle} · ${botStateWords(st.state, st.detail)} · Runs on: ${machine} · ${b.bot.t3ProjectName}`}
                    </Text>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => void openBotChat(b.bot.id)} style={s.ghost}>
                    <Text style={[s.small, { color: c.accent, fontWeight: "500" }]}>Chat</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push(`/bot-settings/${b.bot.id}`)}
                    style={s.ghost}
                  >
                    <Text style={[s.small, { color: c.accent, fontWeight: "500" }]}>Settings</Text>
                  </Pressable>
                </View>
              </Fragment>
            )
          })
        )}
      </Group>
      <Group>
        <Row icon="plus" label="New Bot" onPress={() => router.push("/new")} />
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  small: { fontSize: 14 },
  tiny: { fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingLeft: 16, paddingRight: 8 },
  itemTitle: { flexShrink: 1, fontSize: 15, fontWeight: "500" },
  ghost: { height: 36, paddingHorizontal: 8, justifyContent: "center", borderRadius: 999 },
})
