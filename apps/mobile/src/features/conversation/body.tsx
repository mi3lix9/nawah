// The message list and composer of a conversation or a thread. The Room screen renders
// `ConversationBody` too, under its own header.
import { pendingApprovalsFor, sameId, type Store } from "@nawah/client"
import type { BotWithStatus, Message } from "@nawah/contracts"
import { LinearGradient } from "expo-linear-gradient"
import { router } from "expo-router"
import { useHeaderHeight } from "expo-router/react-navigation"
import { type ReactElement, type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { Sheet } from "../../components/sheet.tsx"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors, useLook } from "../../theme.ts"
import { type Editing, Composer } from "./composer.tsx"
import { threadHref, useActions, useConversation, useThread } from "./hooks.ts"
import { usePending } from "./local.ts"
import {
  alsoSendLabel,
  approvalClosed,
  listRows,
  placeholderFor,
  repliesWords,
  type Row,
  rowIndexOf,
  typingWords,
} from "./logic.ts"
import { MessageRow, PendingRow } from "./message.tsx"

const QUICK = ["👍", "❤️", "😂", "🎉", "👀"]

/** Rows newest first, in an inverted list: the newest message stays in view as more arrive. */
const MessageList = (p: {
  store: Store
  rows: ReadonlyArray<Row>
  inThread: boolean
  onLongPress: (m: Message) => void
  onOlder?: () => void
  loadingOlder?: boolean
  top?: ReactElement | null
  /** The thread root, drawn in `top`: a quote of it scrolls to the top. */
  rootId?: string
  empty?: string
}) => {
  const c = useColors()
  const data = [...p.rows].reverse()
  const list = useRef<FlatList<Row>>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  useEffect(() => {
    if (!highlight) return
    const t = setTimeout(() => setHighlight(null), 1500)
    return () => clearTimeout(t)
  }, [highlight])
  /** Tapping a reply's quote: scroll to the quoted message when it is loaded, and flash it. */
  const onQuote = (id: string) => {
    const index = rowIndexOf(data, id)
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.5 })
    else if (id === p.rootId) list.current?.scrollToEnd()
    else return
    setHighlight(id)
  }
  return (
    <FlatList
      ref={list}
      inverted
      extraData={highlight}
      onScrollToIndexFailed={(e) => {
        // Not measured yet: jump near it, then try again once it renders.
        list.current?.scrollToOffset({ offset: e.averageItemLength * e.index })
        setTimeout(() => list.current?.scrollToIndex({ index: e.index, viewPosition: 0.5 }), 100)
      }}
      accessibilityLabel={t("body.messages")}
      data={data}
      keyExtractor={(r) => r.key}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      onEndReached={p.onOlder}
      onEndReachedThreshold={0.5}
      contentContainerStyle={s.list}
      ListFooterComponent={
        <>
          {p.loadingOlder ? <ActivityIndicator style={s.older} color={c.muted} /> : null}
          {p.top}
          {p.rows.length === 0 && p.empty ? <Text style={[s.empty, { color: c.muted }]}>{p.empty}</Text> : null}
        </>
      }
      renderItem={({ item: r }) =>
        r.type === "day" ? (
          <Divider label={r.label} />
        ) : r.type === "new" ? (
          <View accessibilityRole="text" style={s.newLine}>
            <View style={[s.rule, { backgroundColor: c.danger }]} />
            <Text style={[s.newWords, { color: c.danger }]}>{t("body.newMessages")}</Text>
          </View>
        ) : r.type === "pending" ? (
          <PendingRow p={r.pending} />
        ) : (
          <MessageRow
            store={p.store}
            m={r.message}
            grouped={r.grouped}
            inThread={p.inThread}
            onLongPress={p.onLongPress}
            onQuote={onQuote}
            highlight={highlight === r.message.id}
          />
        )
      }
    />
  )
}

const Divider = ({ label }: { label: string }) => {
  const c = useColors()
  return (
    <View accessibilityRole="text" style={s.day}>
      <View style={[s.rule, { backgroundColor: c.rule }]} />
      <Text style={[s.dayLabel, { color: c.muted, borderColor: c.rule }]}>{label}</Text>
      <View style={[s.rule, { backgroundColor: c.rule }]} />
    </View>
  )
}

/** Long press on a message: quick reactions, reply in thread, edit and delete my own. */
const ActionsSheet = (p: {
  m: Message | null
  inThread: boolean
  onClose: () => void
  onEdit: (m: Message) => void
  onReply: (m: Message) => void
}) => {
  const c = useColors()
  const { store } = useSessionState()
  const actions = useActions()
  const m = p.m
  const mine = m !== null && sameId(m.authorId, store.me?.person.id)
  const act = (f: () => void) => () => (p.onClose(), f())
  const width = useWindowDimensions().width
  return (
    <Sheet open={m !== null} onClose={p.onClose}>
      <View accessibilityLabel={t("body.actions")} style={[s.sheet, { width }]}>
        <View style={s.quick}>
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
        </View>
        <SheetItem icon="reply" label={t("body.reply")} onPress={act(() => m && p.onReply(m))} />
        {p.inThread ? null : (
          <SheetItem
            icon="thread"
            label={t("body.replyInThread")}
            onPress={act(() => m && router.push(threadHref(m.id)))}
          />
        )}
        {mine && m.kind === "text" ? (
          <SheetItem icon="edit" label={t("body.edit")} onPress={act(() => p.onEdit(m))} />
        ) : null}
        {mine ? (
          <SheetItem icon="trash" label={t("body.delete")} danger onPress={act(() => void actions.remove(m.id))} />
        ) : null}
      </View>
    </Sheet>
  )
}

const SheetItem = (p: {
  icon: "reply" | "thread" | "edit" | "trash"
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

const TypingLine = ({ conversationId }: { conversationId: string }) => {
  const c = useColors()
  const { store } = useSessionState()
  return (
    <Text accessibilityLiveRegion="polite" style={[s.typing, { color: c.muted }]}>
      {typingWords(store, conversationId)}
    </Text>
  )
}

/** Keeps the composer above the keyboard. The header is above this view, so its height is the offset. */
const KeyboardFrame = ({ children }: { children: ReactElement | ReactElement[] }) => {
  const header = useHeaderHeight()
  return (
    <KeyboardAvoidingView
      style={s.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={header}
    >
      {children}
    </KeyboardAvoidingView>
  )
}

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
  if (!sameId(bot.bot.ownerId, store.me?.person.id)) return null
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

/** The theme's wallpaper behind a conversation, else the page color. */
const Wallpaper = ({ children }: { children: ReactNode }) => {
  const { colors, wallpaper } = useLook()
  return (
    <View style={[s.flex, { backgroundColor: colors.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      {children}
    </View>
  )
}

/** A conversation's messages, typing line and composer. Takes the conversation id; the screen draws the header. */
export const ConversationBody = ({
  conversationId,
  inputRef,
}: {
  conversationId: string
  inputRef?: Ref<TextInputInstance>
}) => {
  const { store } = useSessionState()
  const conv = useConversation(conversationId)
  const pending = usePending(conversationId, null)
  const [menu, setMenu] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  if (conv.missing) return <NotFound />
  if (!conv.view || !conv.list) return <Loading />
  const shown = conv.list.filter((m) => !approvalClosed(store, m))
  const rows = listRows(shown, pending, {
    readSeq: conv.readSeq,
    meId: store.me?.person.id ?? null,
    now: Date.now(),
  })
  const bot = conv.view.conversation.kind === "bot-chat" ? conv.view.members.bots[0] : undefined
  return (
    <KeyboardFrame>
      <Wallpaper>
        {bot ? <NeedsYouStrip bot={bot} /> : null}
        <MessageList
          store={store}
          rows={rows}
          inThread={false}
          onLongPress={setMenu}
          onOlder={conv.loadOlder}
          loadingOlder={conv.loadingOlder}
          empty={t("body.empty")}
        />
        <TypingLine conversationId={conversationId} />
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
        <ActionsSheet
          m={menu}
          inThread={false}
          onClose={() => setMenu(null)}
          onEdit={(m) => setEditing({ messageId: m.id, body: m.body })}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
        />
      </Wallpaper>
    </KeyboardFrame>
  )
}

/** A thread: its root, a replies divider, the replies and a composer with "Also send to …". */
export const ThreadBody = ({ rootId }: { rootId: string }) => {
  const c = useColors()
  const { store } = useSessionState()
  const thread = useThread(rootId)
  const conversationId = thread.root?.conversationId
  const pending = usePending(conversationId, rootId)
  const [menu, setMenu] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  if (thread.missing) return <NotFound />
  if (!thread.root || !thread.replies) return <Loading />
  const root = thread.root
  const talk = thread.replies.filter((m) => m.kind !== "bot-step" && !approvalClosed(store, m))
  const kind = store.conversations[root.conversationId]?.conversation.kind
  const isTask = root.kind === "bot-reply"
  const rows = listRows(talk, pending, { readSeq: null, meId: store.me?.person.id ?? null, now: Date.now() })
  return (
    <KeyboardFrame>
      <Wallpaper>
        <MessageList
          store={store}
          rows={rows}
          inThread
          onLongPress={setMenu}
          rootId={rootId}
          top={
            <View style={s.root}>
              <MessageRow store={store} m={root} grouped={false} inThread onLongPress={setMenu} />
              <View style={s.day}>
                <View style={[s.rule, { backgroundColor: c.rule }]} />
                <Text style={{ color: c.muted, fontSize: 12 }}>{repliesWords(talk.length)}</Text>
                <View style={[s.rule, { backgroundColor: c.rule }]} />
              </View>
            </View>
          }
        />
        <TypingLine conversationId={root.conversationId} />
        <Composer
          conversationId={root.conversationId}
          threadRootId={rootId}
          placeholder={isTask ? t("body.taskPlaceholder") : t("body.replyPlaceholder")}
          alsoSendLabel={alsoSendLabel(kind)}
          editing={editing}
          onEditDone={() => setEditing(null)}
          replyTo={replyTo}
          onReplyDone={() => setReplyTo(null)}
        />
        <ActionsSheet
          m={menu}
          inThread
          onClose={() => setMenu(null)}
          onEdit={(m) => setEditing({ messageId: m.id, body: m.body })}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
        />
      </Wallpaper>
    </KeyboardFrame>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingTop: 8, paddingBottom: 16 },
  older: { paddingVertical: 12 },
  empty: { paddingHorizontal: 24, paddingVertical: 64, textAlign: "center", fontSize: 14 },
  day: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  dayLabel: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 2,
    fontSize: 12,
    fontWeight: "500",
  },
  newLine: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
  newWords: { fontSize: 12, fontWeight: "600" },
  typing: { height: 20, paddingHorizontal: 20, fontSize: 12 },
  sheet: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 24, gap: 2 },
  quick: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 8, paddingBottom: 12 },
  quickButton: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  quickEmoji: { fontSize: 26 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 12, paddingHorizontal: 16, height: 52 },
  itemText: { fontSize: 16 },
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
  root: { paddingTop: 4 },
})
