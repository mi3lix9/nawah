// Screen headers, as the web's phone layout draws them: back, avatar, title, a second line.
import { botStateFor } from "@nawah/client"
import {
  botStateWords,
  customOf,
  type GroupView,
  presenceOf,
  presenceWords,
  shownName,
  statusWords,
  sameId,
  type ConversationView,
} from "@nawah/client"
import type { BotWithStatus } from "@nawah/contracts"
import type { Room } from "@nawah/contracts"
import { router } from "expo-router"
import { type ReactNode, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, View, type ViewInstance } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSessionState } from "../../bridge/provider.tsx"
import { BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { GroupAvatar, MemberAvatar } from "../photo/photo.tsx"
import { groupTitles } from "../group/logic.ts"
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
  onThreads = null,
}: {
  where: string
  children: ReactNode
  onBack?: (() => void) | null
  /** A Bot's threads drawer: a round capsule of its own after the bar (web `DrawerButton`). */
  onThreads?: (() => void) | null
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
      style={[s.header, { paddingTop: (atTop ? inset : 0) + 8 }]}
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
              <Icon name="back" size={20} color={c.ink} />
            </Pressable>
          ) : null}
          <View style={[s.bar, glass(c)]}>{children}</View>
          {onThreads ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("header.threads")}
              hitSlop={6}
              onPress={onThreads}
              style={({ pressed }) => [s.circle, glass(c), pressed && { opacity: 0.7 }]}
            >
              <Icon name="sidebar" size={20} color={c.ink} />
            </Pressable>
          ) : null}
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
      {/* The title opens their profile (web: the header's ChatTitle). */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("person.title")}
        disabled={!other}
        onPress={() => other && router.push(`/person/${other.person.id}`)}
        style={[s.titles, s.line, s.titleButton]}
      >
        {other ? (
          <MemberAvatar
            member={other.person}
            name={other.person.displayName}
            color={other.person.avatarColor}
            size={40}
            dot={presence}
          />
        ) : null}
        <Titles
          title={other ? shownName(other.person) : t("home.chat")}
          sub={[
            other ? statusWords(store, other, Date.now()) : presenceWords(presence),
            custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      </Pressable>
    </Header>
  )
}

/**
 * A room's header on a phone, the web's: the room (its icon in a round tile, its name, "Group · topic"), and Members.
 * A one-room Group shows the Group instead. The title opens the Group menu.
 */
export const RoomHeader = ({ view, room }: { view: GroupView; room: Room }) => {
  const c = useColors()
  const single = view.rooms.length === 1
  const titles = groupTitles(view, room)
  const members = useSessionState().store.conversations[room.conversationId]?.members
  // Web `MembersButton`: people and Bots.
  const people = (members?.people.length ?? 0) + (members?.bots.length ?? 0)
  return (
    <Header where={room.conversationId}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("group.menu")}
        onPress={() => router.push(`/g/${view.group.id}/menu`)}
        style={[s.titles, s.line, s.titleButton]}
      >
        {single ? (
          <GroupAvatar group={view.group} size={40} />
        ) : (
          <View style={[s.roomTile, { backgroundColor: c.surface2 }]}>
            {room.icon ? <Text style={s.roomIcon}>{room.icon}</Text> : <Icon name="hash" size={20} color={c.muted} />}
          </View>
        )}
        <Titles
          title={single ? titles.title : room.name}
          sub={single ? titles.sub : [view.group.name, room.topic].filter(Boolean).join(" · ")}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("group.members", { count: people })}
        onPress={() => router.push(`/g/${view.group.id}/settings`)}
        style={({ pressed }) => [s.members, pressed && { backgroundColor: c.hover }]}
      >
        <Icon name="users" size={20} color={c.ink2} />
        <Text style={[s.count, { color: c.ink2 }]}>{people}</Text>
      </Pressable>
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
  const status = botStateFor(store, b.bot.id) ?? b.status
  const mine = sameId(b.bot.ownerId, store.me?.person.id)
  const machine = store.connectors.find((k) => k.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
  const stop = botChatStop(store, view)
  return (
    <Header where={view.conversation.id} onBack={onBack} onThreads={onThreads}>
      <MemberAvatar member={b.bot} name={b.bot.displayName} color="#4f46e5" bot size={40} dot={status.state} />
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
          {botStateWords(status.state, status.detail)}
        </Text>
      </View>
      {stop ? <StopButton onPress={() => void actions.stop(stop.botId, stop.turnId)} name={b.bot.displayName} /> : null}
      <HeaderButton label={t("header.newThread")} icon="plus" onPress={onNewThread} />
    </Header>
  )
}

/** A thread's name; tapping it opens the thread menu (Rename). */
export const ThreadHeader = ({
  rootId,
  title,
  stop,
  bot,
  onRename,
  onThreads = null,
  onBack,
}: {
  rootId: string
  title: string
  stop: { botId: string; turnId: string } | null
  /** A Bot's thread: its photo and state beside the thread's name (web `ThreadHeader`). */
  bot?: BotWithStatus | undefined
  onRename: (() => void) | null
  /** A Bot's thread: its threads drawer (Telegram's topics button). */
  onThreads?: (() => void) | null
  /** Where Back goes; null hides it. Default: the previous screen. */
  onBack?: (() => void) | null
}) => {
  const c = useColors()
  const { store } = useSessionState()
  const actions = useActions()
  const status = bot ? (botStateFor(store, bot.bot.id) ?? bot.status) : null
  return (
    <Header where={`t:${rootId}`} onThreads={onThreads} {...(onBack !== undefined && { onBack })}>
      {bot && status ? (
        <MemberAvatar member={bot.bot} name={bot.bot.displayName} color="#4f46e5" bot size={40} dot={status.state} />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("header.threadMenu")}
        accessibilityHint={t("header.renameHint")}
        disabled={!onRename}
        onPress={onRename ?? undefined}
        style={s.titles}
      >
        <Text accessibilityRole="header" numberOfLines={1} style={[s.title, bot && s.botThread, { color: c.ink }]}>
          {title}
        </Text>
        {status ? (
          <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[s.sub, { color: c.muted }]}>
            {botStateWords(status.state, status.detail)}
          </Text>
        ) : null}
      </Pressable>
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
      hitSlop={4}
      style={({ pressed }) => [s.small, pressed && { backgroundColor: c.hover }]}
    >
      <Icon name={icon} size={18} color={c.ink2} />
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
  // Web `.glass-top` (8 px 12 px, gap-2), `.glass-pill` (min-h-12, p-1, round), Back a 48 px circle.
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  circle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  bar: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 24,
    padding: 4,
    paddingEnd: 8,
  },
  titles: { flex: 1, minWidth: 0, paddingStart: 4 },
  titleButton: { gap: 8, paddingStart: 0 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: "600" },
  botThread: { fontSize: 15 },
  state: { fontSize: 12, fontWeight: "600" },
  sub: { fontSize: 12 },
  small: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  members: { flexDirection: "row", alignItems: "center", gap: 4, height: 36, borderRadius: 18, paddingHorizontal: 8 },
  count: { fontSize: 14 },
  roomTile: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  roomIcon: { fontSize: 20 },
  stop: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, borderRadius: 17, paddingHorizontal: 10 },
  stopSquare: { width: 10, height: 10, borderRadius: 2 },
})
