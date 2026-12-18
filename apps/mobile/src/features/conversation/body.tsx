// The message list and composer of a conversation or a thread. The Room screen renders
// `ConversationBody` too, under its own header.
import {
  approvalClosed,
  canDeleteAll,
  copyText,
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
import { LinearGradient } from "expo-linear-gradient"
import * as Clipboard from "expo-clipboard"
import { router, useFocusEffect } from "expo-router"
import { useHeaderHeight } from "expo-router/react-navigation"
import { type ReactElement, type ReactNode, type Ref, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { Sheet } from "../../components/sheet.tsx"
import { toast } from "../../components/toast.tsx"
import { Avatar, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors, useLook } from "../../theme.ts"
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
  typingWords,
} from "./logic.ts"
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
  empty?: string
  faces?: (Faces & { messageId: string }) | null
  /** False while the conversation still loads or pages back to its first unread: the divider waits. */
  settled?: boolean
  selected: Selection
  /** Long press starts selection with a message; a tap while selecting toggles one. */
  onSelect: (m: Message) => void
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
  return (
    <FlatList
      ref={list}
      inverted
      extraData={extraData}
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
            <Text style={[s.newWords, { color: c.danger }]}>{newMessagesLabel(r.count)}</Text>
            <View style={[s.rule, { backgroundColor: c.danger }]} />
          </View>
        ) : r.type === "pending" ? (
          <PendingRow p={r.pending} />
        ) : (
          <MessageRow
            store={p.store}
            m={r.message}
            grouped={r.grouped}
            inThread={p.inThread}
            onMenu={p.onMenu}
            faces={p.faces?.messageId === r.message.id ? p.faces : null}
            onQuote={onQuote}
            highlight={highlight === r.message.id}
            selected={p.selected ? p.selected.includes(r.message.id) : null}
            onSelect={p.onSelect}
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
        {m && selectable(m) ? (
          <>
            <SheetItem icon="forward" label={t("body.forward")} onPress={act(() => openForward([m.id]))} />
            <SheetItem icon="select" label={t("body.select")} onPress={act(() => p.onSelect(m))} />
          </>
        ) : null}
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
    pick: (m: Message) => set(selected ? toggleId(selected, m.id) : [m.id]),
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
      style={[s.bar, { paddingBottom: bottom + 6, borderColor: c.rule, backgroundColor: c.bg }]}
    >
      {button("copy", t("select.copy"), copy)}
      {button("forward", t("body.forward"), () => openForward(oldestFirst(messages).map((m) => m.id)))}
      {canDeleteAll(store, messages) ? button("trash", t("select.delete"), remove, true) : null}
    </View>
  )
}

/** `where`: the conversationId for its main flow, or a thread root id for that thread. */
const TypingLine = ({ where }: { where: string }) => {
  const c = useColors()
  const { store } = useSessionState()
  return (
    <Text accessibilityLiveRegion="polite" style={[s.typing, { color: c.muted }]}>
      {typingWords(store, where)}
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

/**
 * A conversation's messages, typing line and composer. Takes the conversation id; the screen draws the header.
 * `composer: false` hides the composer (a Bot's threads list, until New thread).
 */
export const ConversationBody = ({
  conversationId,
  inputRef,
  composer = true,
}: {
  conversationId: string
  inputRef?: Ref<TextInputInstance>
  composer?: boolean
}) => {
  const { store } = useSessionState()
  const conv = useConversation(conversationId)
  const pending = usePending(conversationId, null)
  const [menu, setMenu] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const select = useSelect(conversationId, conv.list ?? null)
  if (conv.missing) return <NotFound />
  if (!conv.view || !conv.list) return <Loading />
  const shown = conv.list.filter((m) => !approvalClosed(store, m))
  const rows = listRows(shown, pending, {
    readSeq: conv.readSeq,
    until: conv.until,
    meId: store.me?.person.id ?? null,
    now: Date.now(),
  })
  const bot = conv.view.conversation.kind === "bot-chat" ? conv.view.members.bots[0] : undefined
  const faces = latestReadFaces(store, conversationId)
  return (
    <KeyboardFrame>
      <Wallpaper>
        {bot ? <NeedsYouStrip bot={bot} /> : null}
        <MessageList
          store={store}
          rows={rows}
          inThread={false}
          onMenu={setMenu}
          onOlder={conv.loadOlder}
          loadingOlder={conv.loadingOlder}
          faces={faces}
          settled={conv.settled}
          empty={t("body.empty")}
          selected={select.selected}
          onSelect={select.pick}
        />
        {select.selected ? (
          <SelectionBar where={conversationId} messages={shown.filter((m) => select.selected!.includes(m.id))} />
        ) : composer ? (
          <>
            <TypingLine where={conversationId} />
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
        ) : null}
        <ActionsSheet
          m={menu}
          inThread={false}
          onClose={() => setMenu(null)}
          onEdit={(m) => setEditing({ messageId: m.id, body: m.body })}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
          onSelect={select.pick}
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
  const select = useSelect(`t:${rootId}`, thread.root && thread.replies ? [thread.root, ...thread.replies] : null)
  if (thread.missing) return <NotFound />
  if (!thread.root || !thread.replies) return <Loading />
  const root = thread.root
  const talk = thread.replies.filter((m) => m.kind !== "bot-step" && !approvalClosed(store, m))
  const kind = store.conversations[root.conversationId]?.conversation.kind
  const isTask = root.kind === "bot-reply"
  // A Bot's thread is the conversation: no "Reply in thread".
  const bot = kind === "bot-chat" ? store.conversations[root.conversationId]?.members.bots[0] : undefined
  const rows = listRows(talk, pending, { readSeq: null, meId: store.me?.person.id ?? null, now: Date.now() })
  return (
    <KeyboardFrame>
      <Wallpaper>
        <MessageList
          store={store}
          rows={rows}
          inThread
          onMenu={setMenu}
          rootId={rootId}
          selected={select.selected}
          onSelect={select.pick}
          top={
            <View style={s.root}>
              <MessageRow
                store={store}
                m={root}
                grouped={false}
                inThread
                onMenu={setMenu}
                selected={select.selected ? select.selected.includes(root.id) : null}
                onSelect={select.pick}
              />
              <View style={s.day}>
                <View style={[s.rule, { backgroundColor: c.rule }]} />
                <Text style={{ color: c.muted, fontSize: 12 }}>{repliesWords(talk.length)}</Text>
                <View style={[s.rule, { backgroundColor: c.rule }]} />
              </View>
            </View>
          }
        />
        {select.selected ? (
          <SelectionBar
            where={`t:${rootId}`}
            messages={[root, ...talk].filter((m) => select.selected!.includes(m.id))}
          />
        ) : (
          <>
            <TypingLine where={rootId} />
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
  root: { paddingTop: 4 },
  bar: {
    flexDirection: "row",
    justifyContent: "space-around",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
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
