// Screen headers, as the web's phone layout draws them: back, avatar, title, a second line.
import { botStateWords, customOf, presenceOf, presenceWords, sameId, type ConversationView } from "@nawah/client"
import { colorFor } from "@nawah/ui/names"
import { router } from "expo-router"
import { type ReactNode, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSessionState } from "../../bridge/provider.tsx"
import { Avatar, BotBadge, Icon } from "../../components/ui.tsx"
import { useColors } from "../../theme.ts"
import { useActions } from "./hooks.ts"
import { botChatStop } from "./logic.ts"

export const Header = ({ children }: { children: ReactNode }) => {
  const c = useColors()
  const top = useSafeAreaInsets().top
  return (
    <View style={[s.header, { paddingTop: top + 8, borderColor: c.rule, backgroundColor: c.bg }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={8}
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        style={({ pressed }) => [s.back, pressed && { backgroundColor: c.hover }]}
      >
        <Icon name="back" size={22} color={c.ink} />
      </Pressable>
      {children}
    </View>
  )
}

const Titles = ({
  title,
  sub,
  subColor,
  badge,
}: {
  title: string
  sub: string
  subColor?: string
  badge?: boolean
}) => {
  const c = useColors()
  return (
    <View style={s.titles}>
      <View style={s.line}>
        <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.ink }]}>
          {title}
        </Text>
        {badge ? <BotBadge /> : null}
      </View>
      {sub ? (
        <Text numberOfLines={1} style={[s.sub, { color: subColor ?? c.muted }]}>
          {sub}
        </Text>
      ) : null}
    </View>
  )
}

/** Chat and group chat headers (a room has its own screen). */
export const ConversationHeader = ({ view }: { view: ConversationView | undefined }) => {
  const { store } = useSessionState()
  if (!view) return <Header>{null}</Header>
  const c = view.conversation
  if (c.kind === "chat") {
    const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
    const presence = other ? presenceOf(store, other) : "offline"
    const custom = other ? customOf(store, other) : null
    return (
      <Header>
        {other ? (
          <Avatar name={other.person.displayName} color={other.person.avatarColor} size={40} dot={presence} />
        ) : null}
        <Titles
          title={other?.person.displayName ?? "Chat"}
          sub={[presenceWords(presence), custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null]
            .filter(Boolean)
            .join(" · ")}
        />
      </Header>
    )
  }
  return (
    <Header>
      <Avatar name={c.title ?? "Group chat"} color={colorFor(c.title ?? "g")} size={40} />
      <Titles
        title={c.title ?? "Group chat"}
        sub={view.members.people.map((p) => p.person.displayName.split(" ")[0]).join(", ")}
      />
    </Header>
  )
}

/** Bot chat header: state in words, where it runs, New thread, and Stop while it works. */
export const BotHeader = ({ view, onNewThread }: { view: ConversationView; onNewThread: () => void }) => {
  const c = useColors()
  const { store } = useSessionState()
  const actions = useActions()
  const b = view.members.bots[0]
  if (!b) return <Header>{null}</Header>
  const status = store.botStatus[b.bot.id] ?? b.status
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const machine = store.connectors.find((k) => k.id === b.bot.connectorId)?.name ?? "its owner's computer"
  const stop = botChatStop(store, view)
  const stateColor = { working: c.accent, "needs-you": c.warn, off: c.muted, idle: c.ok }[status.state] ?? c.muted
  return (
    <Header>
      <Avatar name={b.bot.displayName} color="#4f46e5" bot size={44} dot={status.state} />
      <View style={s.titles}>
        <View style={s.line}>
          <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.ink }]}>
            {b.bot.displayName}
          </Text>
          <BotBadge />
        </View>
        <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[s.state, { color: stateColor }]}>
          {botStateWords(status.state, status.detail)}
        </Text>
        <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
          {`${mine ? "Made by you" : "Made by its owner"} · Runs on: ${machine} · ${b.bot.t3ProjectName}`}
        </Text>
      </View>
      <HeaderButton label="New thread" icon="plus" onPress={onNewThread} />
      {stop ? <StopButton onPress={() => void actions.stop(stop.botId, stop.turnId)} name={b.bot.displayName} /> : null}
    </Header>
  )
}

export const ThreadHeader = ({
  title,
  stop,
  onNewThread,
}: {
  title: string
  stop: { botId: string; turnId: string } | null
  onNewThread: (() => void) | null
}) => {
  const c = useColors()
  const actions = useActions()
  return (
    <Header>
      <Text accessibilityRole="header" style={[s.title, s.titles, { color: c.ink }]}>
        {title}
      </Text>
      {onNewThread ? <HeaderButton label="New thread" icon="plus" onPress={onNewThread} /> : null}
      {stop ? <StopButton onPress={() => void actions.stop(stop.botId, stop.turnId)} /> : null}
    </Header>
  )
}

const HeaderButton = ({ label, icon, onPress }: { label: string; icon: "plus"; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [s.small, { borderColor: c.ruleStrong }, pressed && { backgroundColor: c.hover }]}
    >
      <Icon name={icon} size={16} color={c.ink} />
    </Pressable>
  )
}

const StopButton = ({ onPress, name }: { onPress: () => void; name?: string }) => {
  const c = useColors()
  const [busy, setBusy] = useState(false)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ? `Stop ${name}` : "Stop"}
      disabled={busy}
      onPress={() => (setBusy(true), onPress())}
      style={({ pressed }) => [s.stop, { backgroundColor: c.dangerSoft }, (pressed || busy) && { opacity: 0.6 }]}
    >
      <View style={[s.stopSquare, { backgroundColor: c.danger }]} />
      <Text style={{ color: c.danger, fontWeight: "600", fontSize: 14 }}>Stop</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginLeft: -4 },
  titles: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: "600" },
  state: { fontSize: 13, fontWeight: "500" },
  sub: { fontSize: 12 },
  small: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stop: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, borderRadius: 10, paddingHorizontal: 10 },
  stopSquare: { width: 10, height: 10, borderRadius: 2 },
})
