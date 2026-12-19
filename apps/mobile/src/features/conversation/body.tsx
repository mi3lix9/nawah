// The message list and composer of a conversation or a thread. The Room screen renders
// `ConversationBody` too, under its own header.
import { myRunnerOf } from "@nawah/client"
import { BotChatRunner } from "../bot/access.tsx"
import {
  blockedPartner,
  shownName,
  approvalClosed,
  canDeleteAll,
  canIn,
  copyText,
  dayLabel,
  directory,
  latestReadFaces,
  messageReceipt,
  newMessagesLabel,
  oldestFirst,
  pendingApprovalsFor,
  readByLabel,
  receiptWords,
  sameId,
  selectable,
  type Store,
  tClient,
  timeLabel,
  toggleId,
  whoOf,
} from "@nawah/client"
import type { BotWithStatus, Message, MessageReceipt } from "@nawah/contracts"
import * as Clipboard from "expo-clipboard"
import { router, useFocusEffect } from "expo-router"
import { type ReactElement, type ReactNode, type Ref, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Animated, {
  FadeIn,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  ZoomIn,
} from "react-native-reanimated"
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  LayoutAnimation,
  Pressable,
  StyleSheet,
  Text,
  type TextInputInstance,
  useWindowDimensions,
  View,
  type ListViewToken,
  type ViewInstance,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { Wallpaper } from "../../components/wallpaper.tsx"
import { Sheet } from "../../components/sheet.tsx"
import { toast } from "../../components/toast.tsx"
import { Avatar, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { askUnblock } from "../privacy/ask.ts"
import { type Editing, Composer } from "./composer.tsx"
import { threadHref, useActions, useConversation, useThread } from "./hooks.ts"
import { forwardRequest, selectionStore, usePending, useSelection } from "./local.ts"
import {
  alsoSendLabel,
  listRows,
  liveSelection,
  placeholderFor,
  repliesWords,
  type Row,
  rowIndexOf,
  type Selection,
  typingIds,
  typingWords,
  dayAt,
  unseenBelow,
} from "./logic.ts"
import { GestureDetector } from "react-native-gesture-handler"
import {
  Appear,
  DatePill,
  EmptyChat,
  glass,
  ScrollDownButton,
  SwipeReply,
  tap,
  tick,
  TypingDots,
  useEndSwipe,
} from "./motion.tsx"
import { type Faces, MessageRow, PendingRow } from "./message.tsx"

const QUICK = ["👍", "❤️", "😂", "🎉", "👀"]

/**
 * Rows newest first, in an inverted list: the newest message stays in view as more arrive. It opens at the
 * bottom, or with the "N new messages" divider at the top of the screen when there is one.
 */
const MessageList = (p: {
  store: Store
  rows: ReadonlyArray<Row>
  inThread: boolean
  onMenu: (m: Message) => void
  onOlder?: () => void
  loadingOlder?: boolean
  top?: ReactElement | null
  /** The thread root, drawn in `top`: a quote of it scrolls to the top. */
  rootId?: string
  empty?: ReactNode
  /** The floating header's height: the list scrolls under it and keeps that much room at its top. */
  topInset?: number
  /** Swiping a message toward the start replies to it. */
  onReply?: (m: Message) => void
  /** Swiping the list toward the end (a Bot chat's threads drawer). */
  onSwipeEnd?: () => void
  faces?: (Faces & { messageId: string }) | null
  /** False while the conversation still loads or pages back to its first unread: the divider waits. */
  settled?: boolean
  selected: Selection
  /** Long press starts selection with a message; a tap while selecting toggles one. */
  onSelect: (m: Message) => void
  /** Whose typing shows as the last row: the conversation id, or a thread root id. */
  typing: string
}) => {
  const c = useColors()
  const data = [...p.rows].reverse()
  const list = useRef<FlatList<Row>>(null)
  // Where a scroll aims (1: the divider at the top, 0.5: a quoted message in the middle), for the retry.
  const aim = useRef(1)
  const unread = data.findIndex((r) => r.type === "new")
  const opened = useRef(false)
  const settled = p.settled ?? true
  useEffect(() => {
    if (opened.current || !settled) return
    opened.current = true
    if (unread >= 0) list.current?.scrollToIndex({ index: unread, viewPosition: 1, animated: false })
  }, [unread, settled])
  const [highlight, setHighlight] = useState<string | null>(null)
  useEffect(() => {
    if (!highlight) return
    const t = setTimeout(() => setHighlight(null), 1500)
    return () => clearTimeout(t)
  }, [highlight])
  /** Tapping a reply's quote: scroll to the quoted message when it is loaded, and flash it. */
  const onQuote = (id: string) => {
    const index = rowIndexOf(data, id)
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: (aim.current = 0.5) })
    else if (id === p.rootId) list.current?.scrollToEnd()
    else return
    setHighlight(id)
  }
  const extraData = useMemo(() => [highlight, p.selected], [highlight, p.selected])
  // Rows there when it opened don't animate; one that arrives later does (`Appear`).
  const seen = useRef<Set<string> | null>(null)
  if (seen.current === null && settled && data.length > 0) seen.current = new Set(data.map((r) => r.key))
  useEffect(() => void data.forEach((r) => seen.current?.add(r.key)))
  // Scrolled up: the scroll-to-bottom button; while scrolling: the day of the top rows.
  const [away, setAway] = useState(false)
  const [scrolling, setScrolling] = useState(false)
  const [seenRange, setSeenRange] = useState({ first: 0, last: 0 })
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const settle = () => {
    clearTimeout(idle.current)
    idle.current = setTimeout(() => setScrolling(false), 1200)
  }
  const onViewable = useRef(({ viewableItems }: { viewableItems: ReadonlyArray<ListViewToken> }) => {
    const at = viewableItems.map((v) => v.index ?? 0)
    if (at.length) setSeenRange({ first: Math.min(...at), last: Math.max(...at) })
  }).current
  const inset = p.topInset ?? 0
  const day = scrolling && away ? dayAt(data, seenRange.last) : null
  const swipe = useEndSwipe(p.onSwipeEnd)
  return (
    <GestureDetector gesture={swipe}>
      <View style={s.flex}>
        <FlatList
          ref={list}
          inverted
          extraData={extraData}
          onScroll={(e) => {
            const up = e.nativeEvent.contentOffset.y > 240
            if (up !== away) setAway(up)
          }}
          scrollEventThrottle={64}
          onScrollBeginDrag={() => (clearTimeout(idle.current), setScrolling(true))}
          onScrollEndDrag={settle}
          onMomentumScrollEnd={settle}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={VIEWABLE}
          onScrollToIndexFailed={(e) => {
            // Not measured yet: jump near it, then aim again once it's laid out.
            list.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: false })
            setTimeout(
              () => list.current?.scrollToIndex({ index: e.index, viewPosition: aim.current, animated: false }),
              50,
            )
          }}
          accessibilityLabel={t("body.messages")}
          data={data}
          keyExtractor={(r) => r.key}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onEndReached={p.onOlder}
          onEndReachedThreshold={0.5}
          contentContainerStyle={s.list}
          ListHeaderComponent={<TypingRow where={p.typing} />}
          ListFooterComponent={
            // The footer is one flipped cell, so its inside keeps reading order: the header's room goes first.
            <>
              <View style={{ height: inset }} />
              {p.loadingOlder ? <ActivityIndicator style={s.older} color={c.muted} /> : null}
              {p.top}
              {p.rows.length === 0 && p.empty ? p.empty : null}
            </>
          }
          renderItem={({ item: r, index }) => (
            <Appear fresh={seen.current !== null && !seen.current.has(r.key) && index < 2} mine={r.type === "pending"}>
              {r.type === "day" ? (
                <Divider label={r.label} />
              ) : r.type === "new" ? (
                <View accessibilityRole="text" style={s.newLine}>
                  <View style={[s.rule, s.newRule, { backgroundColor: c.accent }]} />
                  <Text style={[s.chip, s.newWords, { backgroundColor: c.accentSoft, color: c.accent }]}>
                    {newMessagesLabel(r.count)}
                  </Text>
                  <View style={[s.rule, s.newRule, { backgroundColor: c.accent }]} />
                </View>
              ) : r.type === "pending" ? (
                <PendingRow p={r.pending} />
              ) : (
                <SwipeReply
                  enabled={!!p.onReply && !p.selected && r.message.deletedAt === null && r.message.kind !== "approval"}
                  onReply={() => p.onReply?.(r.message)}
                >
                  <MessageRow
                    store={p.store}
                    m={r.message}
                    grouped={r.grouped}
                    last={r.last}
                    inThread={p.inThread}
                    onMenu={p.onMenu}
                    faces={p.faces?.messageId === r.message.id ? p.faces : null}
                    onQuote={onQuote}
                    highlight={highlight === r.message.id}
                    selected={p.selected ? p.selected.includes(r.message.id) : null}
                    onSelect={p.onSelect}
                  />
                </SwipeReply>
              )}
            </Appear>
          )}
        />
        {day ? <DatePill label={day} top={inset + 6} /> : null}
        {away ? (
          <ScrollDownButton
            count={unseenBelow(data, seenRange.first)}
            onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
          />
        ) : null}
      </View>
    </GestureDetector>
  )
}

const VIEWABLE = { itemVisiblePercentThreshold: 10 }

/** A labelled rule across the list: the day, or "2 replies" under a thread's root (web `DayDivider`). */
const Divider = ({ label }: { label: string }) => {
  const c = useColors()
  return (
    <View accessibilityRole="text" style={s.day}>
      <View style={[s.rule, { backgroundColor: c.rule }]} />
      {/* Opaque: the chip stays readable on any wallpaper. */}
      <Text style={[s.chip, { borderColor: c.rule, backgroundColor: c.bg, color: c.muted }]}>{label}</Text>
      <View style={[s.rule, { backgroundColor: c.rule }]} />
    </View>
  )
}

/**
 * Tap on a message: on my main-flow messages first who has it ("Read 14:02", "Delivered", "N read",
 * tap for the list), then quick reactions, reply in thread, edit and delete my own.
 */
const ActionsSheet = (p: {
  m: Message | null
  inThread: boolean
  onClose: () => void
  onEdit: (m: Message) => void
  onReply: (m: Message) => void
  onSelect: (m: Message) => void
}) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const actions = useActions()
  const m = p.m
  const mine = m !== null && sameId(m.authorId, store.me?.person.id)
  const act = (f: () => void) => () => (p.onClose(), f())
  const width = useWindowDimensions().width
  const withReceipts = m !== null && messageReceipt(store, m.conversationId, m) !== null
  const [receipts, setReceipts] = useState<ReadonlyArray<MessageReceipt> | null>(null)
  const [readers, setReaders] = useState(false)
  useEffect(() => {
    setReceipts(null)
    setReaders(false)
    if (!m || !withReceipts) return
    let live = true
    session.call("messages.receipts", { messageId: m.id as never }).then(
      (list) => live && setReceipts(list),
      () => live && setReceipts([]),
    )
    return () => void (live = false)
  }, [session, m?.id, withReceipts])
  if (m && readers && receipts) {
    const dir = directory(store)
    return (
      <Sheet open onClose={p.onClose}>
        <View accessibilityLabel={tClient("receipt.readBy")} style={[s.sheet, { width }]}>
          <Pressable accessibilityRole="button" onPress={() => setReaders(false)} style={s.item}>
            <Icon name="back" size={20} color={c.ink} />
            <Text style={[s.itemText, { color: c.ink, fontWeight: "600" }]}>{readByLabel(store, m, receipts)}</Text>
          </Pressable>
          {receipts.map((r) => {
            const who = whoOf(dir, r.memberId)
            return (
              <View key={r.memberId} style={s.reader} accessible>
                <Avatar name={who.name} color={who.color} size={32} bot={who.bot} />
                <Text numberOfLines={1} style={[s.itemText, s.flex, { color: c.ink }]}>
                  {who.name}
                </Text>
                <Text style={{ color: c.muted, fontSize: 14 }}>{receiptWords(r)}</Text>
              </View>
            )
          })}
        </View>
      </Sheet>
    )
  }
  // Room permissions: deleting others' messages, reacting, starting a Thread, replying.
  const conv = m?.conversationId ?? ""
  const mod = m !== null && canIn(store, conv, "ManageMessages")
  const reactOk = m !== null && canIn(store, conv, "React")
  const threadOk = m !== null && canIn(store, conv, m.replyCount > 0 ? "SendInThreads" : "CreateThreads")
  const replyOk = m !== null && canIn(store, conv, p.inThread ? "SendInThreads" : "SendMessages")
  return (
    <Sheet open={m !== null} onClose={p.onClose}>
      <View accessibilityLabel={t("body.actions")} style={[s.sheet, { width }]}>
        {withReceipts ? (
          <SheetItem
            icon="check"
            label={m ? readByLabel(store, m, receipts) : ""}
            onPress={() => receipts && receipts.length > 0 && setReaders(true)}
          />
        ) : null}
        {reactOk ? (
          <Animated.View entering={m ? ZoomIn.duration(180) : undefined} style={s.quick}>
            {QUICK.map((e) => (
              <Pressable
                key={e}
                accessibilityRole="button"
                accessibilityLabel={t("body.react", { emoji: e })}
                onPress={act(() => m && void actions.react(m.id, e, true))}
                style={({ pressed }) => [s.quickButton, { backgroundColor: pressed ? c.hover : c.surface }]}
              >
                <Text style={s.quickEmoji}>{e}</Text>
              </Pressable>
            ))}
          </Animated.View>
        ) : null}
        {replyOk ? <SheetItem icon="reply" label={t("body.reply")} onPress={act(() => m && p.onReply(m))} /> : null}
        {p.inThread || !threadOk ? null : (
          <SheetItem
            icon="thread"
            label={t("body.replyInThread")}
            onPress={act(() => m && router.push(threadHref(m.id)))}
          />
        )}
        {m && selectable(m) ? (
          <>
            <SheetItem icon="forward" label={t("body.forward")} onPress={act(() => openForward([m.id]))} />
            <SheetItem icon="select" label={t("body.select")} onPress={act(() => p.onSelect(m))} />
          </>
        ) : null}
        {mine && m.kind === "text" ? (
          <SheetItem icon="edit" label={t("body.edit")} onPress={act(() => p.onEdit(m))} />
        ) : null}
        {mine || mod ? (
          <SheetItem icon="trash" label={t("body.delete")} danger onPress={act(() => void actions.remove(m.id))} />
        ) : null}
      </View>
    </Sheet>
  )
}

const SheetItem = (p: {
  icon: "check" | "reply" | "thread" | "edit" | "trash" | "forward" | "select"
  label: string
  danger?: boolean
  onPress: () => void
}) => {
  const c = useColors()
  const color = p.danger ? c.danger : c.ink
  return (
    <Pressable
      accessibilityRole="menuitem"
      onPress={p.onPress}
      style={({ pressed }) => [s.item, pressed && { backgroundColor: c.hover }]}
    >
      <Icon name={p.icon} size={20} color={color} />
      <Text style={[s.itemText, { color }]}>{p.label}</Text>
    </Pressable>
  )
}

/** Opens the forward picker for these messages (oldest first). */
const openForward = (ids: ReadonlyArray<string>) => {
  forwardRequest.ids = ids
  router.push("/forward")
}

/**
 * Message selection in one flow (`where`: a conversation id, or `t:<rootId>`), Telegram's: Android back and leaving
 * the screen end it; the list slides its check column in and out.
 */
const useSelect = (where: string, messages: ReadonlyArray<Message> | null) => {
  const selected = useSelection(where)
  const set = (next: Selection) => {
    if ((next === null) !== (selected === null)) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)
    selectionStore.set(where, next)
  }
  useEffect(() => () => void selectionStore.end(where), [where])
  // A selected message deleted live (or no longer selectable) drops out; none left ends selection.
  const live = selected && messages ? liveSelection(selected, messages) : selected
  useEffect(() => {
    if (live?.length !== selected?.length) selectionStore.set(where, live)
  }, [live, selected, where])
  const active = selected !== null
  useFocusEffect(
    useCallback(() => {
      if (!active) return
      const sub = BackHandler.addEventListener("hardwareBackPress", () => (selectionStore.end(where), true))
      return () => sub.remove()
    }, [active, where]),
  )
  return {
    selected: live,
    /** Starts selection with `m`, or toggles it while selecting. */
    pick: (m: Message) => (selected ? tick() : tap(), set(selected ? toggleId(selected, m.id) : [m.id])),
  }
}

/** Takes the composer's place while selecting: Copy, Forward, and Delete when I may delete them all. */
const SelectionBar = ({ where, messages }: { where: string; messages: ReadonlyArray<Message> }) => {
  const c = useColors()
  const { store } = useSessionState()
  const actions = useActions()
  const bottom = useSafeAreaInsets().bottom
  const end = () => selectionStore.end(where)
  const copy = () => {
    const dir = directory(store)
    void Clipboard.setStringAsync(copyText(messages, (id) => whoOf(dir, id).name, timeLabel)).then(() =>
      toast(t("common.copied")),
    )
    end()
  }
  // Stops at the first failure (the error toasts) and keeps the selection; ends it once all are gone.
  const remove = () =>
    Alert.alert(t("select.deleteTitle", { count: messages.length }), undefined, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("select.delete"),
        style: "destructive",
        onPress: async () => {
          for (const m of messages) if (!(await actions.remove(m.id))) return
          end()
        },
      },
    ])
  const button = (icon: "copy" | "forward" | "trash", label: string, onPress: () => void, danger = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [s.barButton, pressed && { backgroundColor: c.hover }]}
    >
      <Icon name={icon} size={22} color={danger ? c.danger : c.ink} />
      <Text style={[s.barText, { color: danger ? c.danger : c.ink2 }]}>{label}</Text>
    </Pressable>
  )
  return (
    <View
      accessibilityLabel={t("select.count", { count: messages.length })}
      style={[s.bar, glass(c, 0.95), { marginBottom: bottom + 8 }]}
    >
      {button("copy", t("select.copy"), copy)}
      {button("forward", t("body.forward"), () => openForward(oldestFirst(messages).map((m) => m.id)))}
      {canDeleteAll(store, messages) ? button("trash", t("select.delete"), remove, true) : null}
    </View>
  )
}

/**
 * Who is writing, as the last row of the messages: their photos beside a bubble of three bouncing dots (web
 * `TypingRow`). `where`: the conversationId for its main flow, or a thread root id for that thread.
 */
const TypingRow = ({ where }: { where: string }) => {
  const c = useColors()
  const { store } = useSessionState()
  const ids = typingIds(store, where)
  if (ids.length === 0) return null
  const dir = directory(store)
  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      accessibilityLiveRegion="polite"
      accessibilityLabel={typingWords(store, where)}
      style={s.typing}
    >
      <View style={s.typingFaces}>
        {ids.slice(0, 3).map((id, i) => {
          const who = whoOf(dir, id)
          return (
            <View key={id} style={i > 0 && s.typingFace}>
              <Avatar name={who.name} color={who.color} size={32} bot={who.bot} />
            </View>
          )
        })}
      </View>
      <View style={[s.typingBubble, { backgroundColor: c.surface2 }]}>
        <TypingDots color={c.muted} />
      </View>
    </Animated.View>
  )
}

/**
 * Keeps the composer above the keyboard, frame by frame with it (no jump), on iOS and Android alike. Only the part of
 * the keyboard that covers this view counts, so it works in a pane that doesn't reach the window's bottom too.
 */
const KeyboardFrame = ({ children }: { children: ReactNode }) => {
  const keyboard = useAnimatedKeyboard()
  const below = useSharedValue(0)
  const box = useRef<ViewInstance>(null)
  const height = useWindowDimensions().height
  const style = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, keyboard.height.value - below.value) }))
  return (
    <Animated.View
      ref={box}
      onLayout={() => box.current?.measureInWindow((_x, y, _w, h) => (below.value = Math.max(0, height - y - h)))}
      style={[s.flex, style]}
    >
      {children}
    </Animated.View>
  )
}

/** The header and what hangs under it, floating over the top of the list; reports its height for the list's room. */
const Floating = ({ children, onHeight }: { children: ReactNode; onHeight: (h: number) => void }) => (
  <View pointerEvents="box-none" style={s.floating} onLayout={(e) => onHeight(e.nativeEvent.layout.height)}>
    {children}
  </View>
)

/** In a Chat with someone I blocked, the composer gives way to this (web BlockedBar, Telegram). */
const BlockedBar = ({ personId, name }: { personId: string; name: string }) => {
  const c = useColors()
  const session = useSession()
  return (
    <View style={[bar.box, { backgroundColor: c.bg, borderColor: c.rule }]}>
      <Text style={[bar.text, { color: c.muted }]}>{t("blocked.you")}</Text>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => askUnblock(session, personId, name)}>
        <Text style={[bar.text, bar.action, { color: c.accent }]}>{t("blocked.unblock")}</Text>
      </Pressable>
    </View>
  )
}

const bar = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    margin: 8,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  text: { fontSize: 14 },
  action: { fontWeight: "600" },
})
export const NotFound = () => {
  const c = useColors()
  return (
    <View style={[s.center, { backgroundColor: c.bg }]}>
      <Text accessibilityRole="header" style={[s.h2, { color: c.ink }]}>
        {t("body.notFound")}
      </Text>
      <Text style={{ color: c.muted, fontSize: 14 }}>{t("body.notFoundSub")}</Text>
      <Pressable accessibilityRole="link" onPress={() => router.dismissTo("/")}>
        <Text style={{ color: c.accent, fontSize: 14, fontWeight: "600" }}>{t("common.backToChats")}</Text>
      </Pressable>
    </View>
  )
}

export const Loading = () => {
  const c = useColors()
  return (
    <View style={[s.center, { backgroundColor: c.bg }]}>
      <Text accessibilityRole="text" style={{ color: c.muted, fontSize: 14 }}>
        {t("common.loading")}
      </Text>
    </View>
  )
}

/** "Atlas needs your OK": stays until every pending approval is decided. Owner only. Review opens its thread. */
export const NeedsYouStrip = ({ bot }: { bot: BotWithStatus }) => {
  const c = useColors()
  const { store } = useSessionState()
  // The owner, or someone running it on their own computer: their turns' approvals are theirs.
  if (!sameId(bot.bot.ownerId, store.me?.person.id) && !myRunnerOf(store, bot.bot.id)) return null
  const pending = pendingApprovalsFor(store, bot.bot.id)
  const first = pending[0]
  if (!first) return null
  const card = Object.values(store.messages)
    .concat(Object.values(store.threads))
    .flat()
    .find((m) => m.kind === "approval" && m.ref === first.id)
  return (
    <View
      accessibilityLabel={t("body.needsYou", { name: bot.bot.displayName })}
      style={[s.strip, { backgroundColor: c.warnSoft, borderColor: c.rule }]}
    >
      <Icon name="hand" size={22} color={c.warn} />
      <View style={s.flex}>
        <Text style={[s.stripTitle, { color: c.ink }]}>
          {pending.length > 1
            ? t("body.needsOkCount", { name: bot.bot.displayName, count: pending.length })
            : t("body.needsOk", { name: bot.bot.displayName })}
        </Text>
        <Text numberOfLines={1} style={{ color: c.ink2, fontSize: 12 }}>
          {first.summary}
        </Text>
      </View>
      {card?.threadRootId ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(threadHref(card.threadRootId!))}
          style={[s.review, { backgroundColor: c.warn }]}
        >
          <Text style={{ color: c.warnInk, fontWeight: "600", fontSize: 14 }}>{t("body.review")}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/**
 * A conversation's messages, typing line and composer over the wallpaper. Takes the conversation id. `header` floats
 * over the list's top (a screen may also draw its header above this instead). `composer: false` puts `footer` in the
 * composer's place (a Bot's threads chat, until New thread).
 */
export const ConversationBody = ({
  conversationId,
  inputRef,
  header = null,
  composer = true,
  footer = null,
  onSwipeEnd,
}: {
  conversationId: string
  inputRef?: Ref<TextInputInstance>
  header?: ReactNode
  composer?: boolean
  footer?: ReactNode
  onSwipeEnd?: () => void
}) => {
  const { store } = useSessionState()
  const conv = useConversation(conversationId)
  const pending = usePending(conversationId, null)
  const [headH, setHeadH] = useState(0)
  const [menu, setMenuState] = useState<Message | null>(null)
  const setMenu = (m: Message | null) => (m && tick(), setMenuState(m))
  const [editing, setEditing] = useState<Editing | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const select = useSelect(conversationId, conv.list ?? null)
  if (conv.missing) return <NotFound />
  if (!conv.view || !conv.list)
    return (
      <Wallpaper>
        {header}
        <Loading />
      </Wallpaper>
    )
  const shown = conv.list.filter((m) => !approvalClosed(store, m))
  const rows = listRows(shown, pending, {
    readSeq: conv.readSeq,
    until: conv.until,
    meId: store.me?.person.id ?? null,
    now: Date.now(),
  })
  const bot = conv.view.conversation.kind === "bot-chat" ? conv.view.members.bots[0] : undefined
  const blockedWith = blockedPartner(store, conv.view.conversation.kind, conv.view.members.people)
  const faces = latestReadFaces(store, conversationId)
  return (
    <KeyboardFrame>
      <Wallpaper>
        <MessageList
          store={store}
          rows={rows}
          inThread={false}
          onMenu={setMenu}
          onOlder={conv.loadOlder}
          loadingOlder={conv.loadingOlder}
          faces={faces}
          settled={conv.settled}
          typing={conversationId}
          empty={
            bot ? (
              <EmptyChat bot words={t("body.botEmpty", { name: bot.bot.displayName })} />
            ) : (
              <EmptyChat words={t("body.sayHi")} />
            )
          }
          topInset={headH}
          onSwipeEnd={onSwipeEnd}
          onReply={composer ? (m) => (setEditing(null), setReplyTo(m)) : undefined}
          selected={select.selected}
          onSelect={select.pick}
        />
        {select.selected ? (
          <SelectionBar where={conversationId} messages={shown.filter((m) => select.selected!.includes(m.id))} />
        ) : !composer ? (
          footer
        ) : blockedWith ? (
          <BlockedBar personId={blockedWith.person.id} name={shownName(blockedWith.person)} />
        ) : (
          <>
            <Composer
              conversationId={conversationId}
              threadRootId={null}
              placeholder={placeholderFor(store, conv.view)}
              alsoSendLabel={null}
              editing={editing}
              onEditDone={() => setEditing(null)}
              replyTo={replyTo}
              onReplyDone={() => setReplyTo(null)}
              inputRef={inputRef}
            />
          </>
        )}
        <ActionsSheet
          m={menu}
          inThread={false}
          onClose={() => setMenu(null)}
          onEdit={(m) => setEditing({ messageId: m.id, body: m.body })}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
          onSelect={select.pick}
        />
        {header || bot ? (
          <Floating onHeight={setHeadH}>
            {header}
            {bot ? <NeedsYouStrip bot={bot} /> : null}
            {bot ? <BotChatRunner bot={bot.bot} /> : null}
          </Floating>
        ) : null}
      </Wallpaper>
    </KeyboardFrame>
  )
}

/** A thread: its root, a replies divider, the replies and a composer with "Also send to …". */
export const ThreadBody = ({
  rootId,
  header = null,
  onSwipeEnd,
}: {
  rootId: string
  /** Floats over the list's top, as in `ConversationBody`. */
  header?: ReactNode
  onSwipeEnd?: () => void
}) => {
  const { store } = useSessionState()
  const thread = useThread(rootId)
  const conversationId = thread.root?.conversationId
  const pending = usePending(conversationId, rootId)
  const [headH, setHeadH] = useState(0)
  const [menu, setMenuState] = useState<Message | null>(null)
  const setMenu = (m: Message | null) => (m && tick(), setMenuState(m))
  const [editing, setEditing] = useState<Editing | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const select = useSelect(`t:${rootId}`, thread.root && thread.replies ? [thread.root, ...thread.replies] : null)
  if (thread.missing) return <NotFound />
  if (!thread.root || !thread.replies)
    return (
      <Wallpaper>
        {header}
        <Loading />
      </Wallpaper>
    )
  const root = thread.root
  const talk = thread.replies.filter((m) => m.kind !== "bot-step" && !approvalClosed(store, m))
  const kind = store.conversations[root.conversationId]?.conversation.kind
  const isTask = root.kind === "bot-reply"
  // A Bot's thread is the conversation itself: no "Reply in thread", its own placeholder.
  const bot = kind === "bot-chat" ? store.conversations[root.conversationId]?.members.bots[0] : undefined
  // A Bot's thread reads as one chat (web `full`): the root is its first message. Else the root, then "N replies".
  const now = Date.now()
  const meId = store.me?.person.id ?? null
  const rows = bot
    ? listRows([root, ...talk], pending, { readSeq: null, meId, now })
    : listRows(talk, pending, { readSeq: null, meId, now, after: root })
  // A room's thread is the web's thread panel, on the page; a Bot's thread is its chat, on the wallpaper.
  const Back = bot ? Wallpaper : Page
  return (
    <KeyboardFrame>
      <Back>
        <MessageList
          store={store}
          rows={rows}
          inThread
          onMenu={setMenu}
          rootId={rootId}
          topInset={headH}
          onSwipeEnd={onSwipeEnd}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
          selected={select.selected}
          onSelect={select.pick}
          typing={rootId}
          top={
            bot ? null : (
              <View>
                <Divider label={dayLabel(root.createdAt, now)} />
                <MessageRow
                  store={store}
                  m={root}
                  grouped={false}
                  inThread
                  onMenu={setMenu}
                  selected={select.selected ? select.selected.includes(root.id) : null}
                  onSelect={select.pick}
                />
                <Divider label={repliesWords(talk.length)} />
              </View>
            )
          }
        />
        {select.selected ? (
          <SelectionBar
            where={`t:${rootId}`}
            messages={[root, ...talk].filter((m) => select.selected!.includes(m.id))}
          />
        ) : (
          <>
            <Composer
              conversationId={root.conversationId}
              threadRootId={rootId}
              placeholder={
                bot
                  ? t("placeholder.botThread", { name: bot.bot.displayName })
                  : isTask
                    ? t("body.taskPlaceholder")
                    : t("body.replyPlaceholder")
              }
              alsoSendLabel={alsoSendLabel(kind)}
              editing={editing}
              onEditDone={() => setEditing(null)}
              replyTo={replyTo}
              onReplyDone={() => setReplyTo(null)}
            />
          </>
        )}
        <ActionsSheet
          m={menu}
          inThread
          onClose={() => setMenu(null)}
          onEdit={(m) => setEditing({ messageId: m.id, body: m.body })}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
          onSelect={select.pick}
        />
        {header ? <Floating onHeight={setHeadH}>{header}</Floating> : null}
      </Back>
    </KeyboardFrame>
  )
}

const Page = ({ children }: { children: ReactNode }) => (
  <View style={[s.flex, { backgroundColor: useColors().bg }]}>{children}</View>
)

const s = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingTop: 8, paddingBottom: 16 },
  older: { paddingVertical: 12 },
  empty: { paddingHorizontal: 24, paddingVertical: 64, textAlign: "center", fontSize: 14 },
  day: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rule: { flex: 1, height: 1 },
  // Web: rounded-md border px-3 py-0.5 text-xs font-medium.
  chip: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 2,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  newLine: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  newRule: { height: 1, opacity: 0.4 },
  newWords: { fontWeight: "600" },
  typing: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 2,
  },
  typingFaces: { flexDirection: "row" },
  typingFace: { marginStart: -12 },
  typingBubble: {
    height: 36,
    justifyContent: "center",
    borderRadius: 12,
    borderBottomStartRadius: 5,
    paddingHorizontal: 14,
  },
  floating: { position: "absolute", top: 0, start: 0, end: 0, zIndex: 1, elevation: 1 },
  sheet: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 24, gap: 2 },
  quick: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 8, paddingBottom: 12 },
  quickButton: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  quickEmoji: { fontSize: 26 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 12, paddingHorizontal: 16, height: 52 },
  itemText: { fontSize: 16 },
  reader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, height: 52 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  h2: { fontSize: 18, fontWeight: "600" },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stripTitle: { fontSize: 14, fontWeight: "600" },
  review: { height: 34, borderRadius: 10, paddingHorizontal: 14, justifyContent: "center" },
  bar: {
    flexDirection: "row",
    justifyContent: "space-around",
    borderRadius: 24,
    marginHorizontal: 10,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  barButton: {
    alignItems: "center",
    gap: 2,
    minWidth: 72,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  barText: { fontSize: 12, fontWeight: "500" },
})
