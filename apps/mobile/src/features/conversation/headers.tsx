// Screen headers, as the web's phone layout draws them: back, avatar, title, a second line.
import { botStateWords, customOf, presenceOf, presenceWords, sameId, type ConversationView } from "@nawah/client"
import { router } from "expo-router"
import { type ReactNode, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, View, type ViewInstance } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSessionState } from "../../bridge/provider.tsx"
import { BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { MemberAvatar } from "../photo/photo.tsx"
import { useColors } from "../../theme.ts"
import { useActions } from "./hooks.ts"
import { glass } from "./motion.tsx"
import { selectionStore, useSelection } from "./local.ts"
import { botChatStop } from "./logic.ts"

/** Goes back, or home when there's nothing to go back to. */
const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"))

/**
 * A chat's header, floating over the wallpaper: Back as its own glass circle, then one joined glass bar (avatar,
 * titles, actions). `where`: the flow under it (a conversation id, or `t:<rootId>`), whose message selection takes
 * its place (Cancel in the circle, "N selected" in the bar). The status bar inset is added only when the header
 * really sits at the window's top (not inside a pane under something else). `onBack` null: no Back (a pane).
 */
export const Header = ({
  where,
  children,
  onBack = goBack,
}: {
  where: string
  children: ReactNode
  onBack?: (() => void) | null
}) => {
  const c = useColors()
  const inset = useSafeAreaInsets().top
  const [atTop, setAtTop] = useState(true)
  const box = useRef<ViewInstance>(null)
  const selected = useSelection(where)
  return (
    <View
      ref={box}
      onLayout={() => box.current?.measureInWindow((_x, y) => setAtTop(y < inset))}
      style={[s.header, { paddingTop: (atTop ? inset : 0) + 6 }]}
    >
      {selected ? (
        <>
          <SelectionCancel />
          <View style={[s.bar, glass(c)]}>
            <SelectionTitle count={selected.length} />
          </View>
        </>
      ) : (
        <>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              hitSlop={6}
              onPress={onBack}
              style={({ pressed }) => [s.circle, glass(c), pressed && { opacity: 0.7 }]}
            >
              <Icon name="back" size={22} color={c.ink} />
            </Pressable>
          ) : null}
          <View style={[s.bar, glass(c)]}>{children}</View>
        </>
      )}
    </View>
  )
}

/** Ends message selection; the native room header uses it too. */
export const SelectionCancel = () => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("select.cancel")}
      hitSlop={8}
      onPress={() => selectionStore.end()}
      style={({ pressed }) => [s.circle, glass(c), pressed && { opacity: 0.7 }]}
    >
      <Icon name="close" size={22} color={c.ink} />
    </Pressable>
  )
}

export const SelectionTitle = ({ count }: { count: number }) => {
  const c = useColors()
  return (
    <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.title, { color: c.ink }]}>
      {t("select.count", { count })}
    </Text>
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

/** Chat header (a room has its own screen, a Bot chat its own header). */
export const ConversationHeader = ({
  view,
  onBack: back,
  hideBack = false,
}: {
  view: ConversationView | undefined
  /** null, or `hideBack`: no Back (in a pane beside the chat list). */
  onBack?: (() => void) | null
  hideBack?: boolean
}) => {
  const { store } = useSessionState()
  const onBack = hideBack ? null : back
  const where = view?.conversation.id ?? ""
  if (view?.conversation.kind !== "chat")
    return (
      <Header where={where} onBack={onBack}>
        {null}
      </Header>
    )
  const other = view.members.people.find((p) => !sameId(p.person.id, store.me?.person.id))
  const presence = other ? presenceOf(store, other) : "offline"
  const custom = other ? customOf(store, other) : null
  return (
    <Header where={where} onBack={onBack}>
      {other ? (
        <MemberAvatar
          member={other.person}
          name={other.person.displayName}
          color={other.person.avatarColor}
          size={36}
          dot={presence}
        />
      ) : null}
      <Titles
        title={other?.person.displayName ?? t("home.chat")}
        sub={[presenceWords(presence), custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null]
          .filter(Boolean)
          .join(" · ")}
      />
    </Header>
  )
}

/** Bot chat header: its state and where it runs, the threads drawer, New thread, and Stop while it works. */
export const BotHeader = ({
  view,
  onNewThread,
  onThreads = null,
  onBack: back,
  hideBack = false,
}: {
  view: ConversationView
  onNewThread: () => void
  /** A threads-mode Bot: opens its threads (Telegram's topics button). */
  onThreads?: (() => void) | null
  /** null, or `hideBack`: no Back (in a pane beside the chat list). */
  onBack?: (() => void) | null
  hideBack?: boolean
}) => {
  const onBack = hideBack ? null : back
  const c = useColors()
  const { store } = useSessionState()
  const actions = useActions()
  const b = view.members.bots[0]
  if (!b)
    return (
      <Header where={view.conversation.id} onBack={onBack}>
        {null}
      </Header>
    )
  const status = store.botStatus[b.bot.id] ?? b.status
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const machine = store.connectors.find((k) => k.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
  const stop = botChatStop(store, view)
  const stateColor = { working: c.accent, "needs-you": c.warn, off: c.muted, idle: c.ok }[status.state] ?? c.muted
  return (
    <Header where={view.conversation.id} onBack={onBack}>
      <MemberAvatar member={b.bot} name={b.bot.displayName} color="#4f46e5" bot size={36} dot={status.state} />
      <View
        style={s.titles}
        accessible
        accessibilityLabel={t("header.botLine", {
          made: mine ? t("header.madeByYou") : t("header.madeByOwner"),
          machine,
          project: b.bot.t3ProjectName,
        })}
      >
        <View style={s.line}>
          <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.ink }]}>
            {b.bot.displayName}
          </Text>
          <BotBadge />
        </View>
        <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[s.sub, { color: c.muted }]}>
          <Text style={[s.state, { color: stateColor }]}>{botStateWords(status.state, status.detail)}</Text>
          {` · ${machine}`}
        </Text>
      </View>
      {stop ? <StopButton onPress={() => void actions.stop(stop.botId, stop.turnId)} name={b.bot.displayName} /> : null}
      <HeaderButton label={t("header.newThread")} icon="plus" onPress={onNewThread} />
      {onThreads ? <HeaderButton label={t("header.threads")} icon="sidebar" onPress={onThreads} /> : null}
    </Header>
  )
}

/** A thread's name; tapping it opens the thread menu (Rename). */
export const ThreadHeader = ({
  rootId,
  title,
  stop,
  onNewThread,
  onRename,
  onThreads = null,
  onBack,
}: {
  rootId: string
  title: string
  stop: { botId: string; turnId: string } | null
  onNewThread: (() => void) | null
  onRename: (() => void) | null
  /** A Bot's thread: its threads drawer (Telegram's topics button). */
  onThreads?: (() => void) | null
  /** Where Back goes; null hides it. Default: the previous screen. */
  onBack?: (() => void) | null
}) => {
  const c = useColors()
  const actions = useActions()
  return (
    <Header where={`t:${rootId}`} {...(onBack !== undefined && { onBack })}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("header.threadMenu")}
        accessibilityHint={t("header.renameHint")}
        disabled={!onRename}
        onPress={onRename ?? undefined}
        style={[s.titles, s.line]}
      >
        <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.ink }]}>
          {title}
        </Text>
        {onRename ? <Icon name="chevronDown" size={16} color={c.muted} /> : null}
      </Pressable>
      {stop ? <StopButton onPress={() => void actions.stop(stop.botId, stop.turnId)} /> : null}
      {onNewThread ? <HeaderButton label={t("header.newThread")} icon="plus" onPress={onNewThread} /> : null}
      {onThreads ? <HeaderButton label={t("header.threads")} icon="sidebar" onPress={onThreads} /> : null}
    </Header>
  )
}

const HeaderButton = ({ label, icon, onPress }: { label: string; icon: "plus" | "sidebar"; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [s.small, pressed && { backgroundColor: c.hover }]}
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
      accessibilityLabel={name ? t("header.stopNamed", { name }) : t("header.stop")}
      disabled={busy}
      onPress={() => (setBusy(true), onPress())}
      style={({ pressed }) => [s.stop, { backgroundColor: c.dangerSoft }, (pressed || busy) && { opacity: 0.6 }]}
    >
      <View style={[s.stopSquare, { backgroundColor: c.danger }]} />
      <Text style={{ color: c.danger, fontWeight: "600", fontSize: 14 }}>{t("header.stop")}</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingBottom: 6 },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  bar: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 26,
    paddingStart: 8,
    paddingEnd: 8,
    paddingVertical: 6,
  },
  titles: { flex: 1, minWidth: 0, paddingStart: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, fontSize: 16, fontWeight: "600" },
  state: { fontSize: 12, fontWeight: "600" },
  sub: { fontSize: 12 },
  small: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  stop: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, borderRadius: 17, paddingHorizontal: 10 },
  stopSquare: { width: 10, height: 10, borderRadius: 2 },
})
