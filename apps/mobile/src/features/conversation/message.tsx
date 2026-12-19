// One message as the web's `MessageRow` draws it (`apps/web/src/features/conversation/view.ts`), plus
// the Bot pieces from `features/bot/view.ts`: approval and question card, working line, steps list.
import { RUNNER_SETUP_REF } from "@nawah/client"
import { RequestNotice, RunnerSetupNotice } from "../bot/access.tsx"
import {
  isFromBlocked,
  type AnswerDraft,
  answersOf,
  botDot,
  directory,
  messageReceipt,
  messageText,
  parseMarkdown,
  pickAnswer,
  type ReceiptState,
  sameId,
  selectable,
  tClient,
  timeLabel,
  type Store,
  typeAnswer,
  whoOf,
  groupMentionHandles,
  rolesOf,
  groupMentionNames,
} from "@nawah/client"
import type { Message, Question } from "@nawah/contracts"
import { router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { LinearGradient } from "expo-linear-gradient"
import { nameInk } from "@nawah/ui/theme"
import Svg, { Path } from "react-native-svg"
import { Animated, Pressable, StyleSheet, Text, TextInput, View, type ViewProps } from "react-native"
import { Avatar, BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { memberOf } from "../photo/logic.ts"
import { MemberAvatar } from "../photo/photo.tsx"
import { type Colors, useColors, useLook } from "../../theme.ts"
import { threadHref, useActions } from "./hooks.ts"
import { Markdown, type Tone } from "./markdown.tsx"
import { mentionHandles } from "./marks.ts"
import { PageCard } from "./page.tsx"
import { pendingSummary } from "./content/summary.ts"
import { tint } from "./content/tint.ts"
import { ContentView } from "./content/view.tsx"
import {
  approvalCard,
  bubbleSide,
  findMessage,
  oneLine,
  repliesWords,
  replyQuote,
  stepsOf,
  type Pending,
  workingLine,
} from "./logic.ts"

/** Room readers of my latest read message: up to 3 faces and "+N" (`latestReadFaces`). */
export type Faces = { readonly memberIds: ReadonlyArray<string>; readonly more: number }

/** My bubble draws on the theme's bubble color(s); everyone else's on the surface. */
const useTone = (side: "me" | "other"): Tone => {
  const c = useColors()
  return side === "me"
    ? {
        ink: c.bubbleMeInk,
        muted: c.bubbleMeInk,
        link: c.bubbleMeInk,
        codeBg: "rgba(0,0,0,0.18)",
        rule: c.bubbleMeInk,
        mention: c.bubbleMeInk,
        mentionBg: "rgba(255,255,255,0.22)",
      }
    : {
        ink: c.ink,
        muted: c.muted,
        link: c.accent,
        codeBg: c.surface2,
        rule: c.ruleStrong,
        mention: c.mention,
        mentionBg: c.accentSoft,
      }
}

/** Mine at the end in the theme's bubble color(s), others' on the surface; the last of a run gets a tail corner
 *  (web `Bubble`: rounded-xl, the tail corner 5 px). A card: no bubble. */
const Bubble = ({ side, tail, ...view }: ViewProps & { side: "me" | "other" | "card"; tail: boolean }) => {
  const look = useLook()
  if (side === "card") return <View {...view} />
  const style = [s.bubble, tail && (side === "me" ? s.tailMe : s.tailOther)]
  if (side === "me" && look.bubble) return <LinearGradient {...look.bubble} {...view} style={style} />
  const bg = side === "me" ? look.colors.bubbleMe : look.colors.surface2
  return <View {...view} style={[style, { backgroundColor: bg }]} />
}

type RowProps = Parameters<typeof MessageRowBody>[0]

/** A message from someone I blocked folds (web BlockedRow, Telegram): one quiet line and Show. */
export const MessageRow = (p: RowProps) => {
  const c = useColors()
  const [shown, setShown] = useState(false)
  if (!isFromBlocked(p.store, p.m) || shown) return <MessageRowBody {...p} />
  return (
    <View style={s.blockedRow}>
      <View style={[s.blockedPill, { backgroundColor: c.bg }]}>
        <Icon name="ban" size={13} color={c.muted} />
        <Text style={[s.blockedText, { color: c.muted }]}>{t("blocked.message")}</Text>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setShown(true)}>
          <Text style={[s.blockedText, s.blockedShow, { color: c.accent }]}>{t("blocked.show")}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const MessageRowBody = ({
  store,
  m,
  grouped,
  last = true,
  inThread,
  onMenu,
  faces = null,
  onQuote,
  highlight = false,
  selected = null,
  onSelect,
}: {
  store: Store
  m: Message
  grouped: boolean
  /** The last of a run from one sender: it gets the avatar and the bubble's tail. */
  last?: boolean
  inThread: boolean
  /** A tap: the reactions row and actions sheet. */
  onMenu: (m: Message) => void
  faces?: Faces | null
  /** Tapping a reply's quote: show the quoted message. */
  onQuote?: (id: string) => void
  highlight?: boolean
  /** While selecting messages: whether this one is selected; null when not selecting. */
  selected?: boolean | null
  /** A long press starts selection with this message (Telegram Android); a tap while selecting toggles it. */
  onSelect?: (m: Message) => void
}) => {
  const c = useColors()
  const actions = useActions()
  const who = whoOf(directory(store), m.authorId)
  const bot = store.bots.find((b) => sameId(b.bot.id, m.authorId))
  const meId = store.me?.person.id ?? null
  const side = bubbleSide(m, meId)
  const mine = side === "me"
  const room = store.conversations[m.conversationId]?.conversation.kind === "room"
  // Names and avatars only where there are several others: a Room (and its threads), never a 1:1 or Bot chat.
  const named = room && !mine
  const bubbled = side !== "card" && m.deletedAt === null
  const canAct = m.deletedAt === null && m.kind !== "approval"
  const selecting = selected !== null
  const canSelect = selecting && selectable(m)
  // Not selecting: a tap opens the menu; a long press selects it, or opens the menu if it can't be selected.
  const longPress = !canAct ? undefined : onSelect && selectable(m) ? () => onSelect(m) : () => onMenu(m)
  const tap = selecting ? (canSelect ? () => onSelect?.(m) : undefined) : canAct ? () => onMenu(m) : undefined
  const gutter = named ? (
    <View style={s.gutter}>
      {last ? (
        <MemberAvatar
          member={memberOf(store.conversations[m.conversationId]?.members, m.authorId)}
          name={who.name}
          color={who.color}
          size={32}
          bot={who.bot}
          dot={bot ? botDot(store, bot) : null}
        />
      ) : null}
    </View>
  ) : null
  // Someone asked to use a Bot, or must set it up on their computer: compact system rows.
  if (m.kind === "bot-request") return <RequestNotice m={m} />
  if (m.kind === "system" && m.ref === RUNNER_SETUP_REF) return <RunnerSetupNotice m={m} />
  if (m.kind === "bot-reply" && m.body === "" && m.streaming && m.deletedAt === null)
    return (
      <View style={[s.row, grouped ? s.grouped : s.first]}>
        {selecting ? <View style={s.check} /> : null}
        {gutter}
        <WorkingLine store={store} m={m} />
      </View>
    )
  // Reactions and the replies footer sit inside the bubble, so they take its ink.
  const ink = mine ? c.bubbleMeInk : c.ink
  const meta = (
    <Meta
      time={m.createdAt}
      edited={m.editedAt !== null}
      ink={ink}
      {...(mine && {
        checks: inThread ? null : messageReceipt(store, m.conversationId, m),
        faces,
        room: room && !inThread,
        store,
      })}
    />
  )
  const reactions =
    m.reactions.length > 0 ? (
      <View style={s.reactions}>
        {m.reactions.map((r) => {
          const reacted = r.memberIds.some((id) => sameId(id, meId))
          return (
            <Pressable
              key={r.emoji}
              accessibilityRole="button"
              accessibilityState={{ selected: reacted }}
              accessibilityLabel={`${r.emoji} ${r.memberIds.length}`}
              onPress={() => void actions.react(m.id, r.emoji, !reacted)}
              style={[
                s.reaction,
                { backgroundColor: tint(ink, reacted ? 0.22 : 0.1) },
                reacted && { borderColor: ink },
              ]}
            >
              <Text style={s.reactionText}>{r.emoji}</Text>
              <Text style={[s.reactionText, s.tabular, { color: ink }]}>{r.memberIds.length}</Text>
            </Pressable>
          )
        })}
      </View>
    ) : null
  const replies =
    m.kind !== "bot-reply" && m.replyCount > 0 && !inThread ? (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(threadHref(m.id))}
        style={({ pressed }) => [
          s.replies,
          !bubbled && [s.repliesCard, { backgroundColor: c.surface2 }],
          { borderTopColor: tint(ink, 0.15) },
          pressed && { backgroundColor: tint(ink, 0.08) },
        ]}
      >
        {/* The words in the bubble's ink, the accent on the icon only (web `Replies`). */}
        <Icon name="thread" size={16} color={mine ? ink : c.accent} />
        <Text style={[s.chipText, { color: ink }]}>{repliesWords(m.replyCount)}</Text>
        {m.threadTitle ? (
          <Text numberOfLines={1} style={[s.chipText, s.threadTitle, { color: mine ? ink : c.ink2 }]}>
            {`· ${m.threadTitle}`}
          </Text>
        ) : null}
        <View style={s.flex} />
        <Icon name="chevronRight" size={16} color={ink} />
      </Pressable>
    ) : null
  return (
    <Pressable
      // Not one element for screen readers: its reactions and reply chips are buttons of their own. While
      // selecting, the row is one checkbox and what's inside it doesn't take taps.
      accessible={canSelect}
      accessibilityRole={canSelect ? "checkbox" : undefined}
      accessibilityState={canSelect ? { checked: selected } : undefined}
      accessibilityLabel={canSelect ? `${who.name}, ${timeLabel(m.createdAt)}` : undefined}
      accessibilityHint={canSelect ? t("select.hint") : undefined}
      onPress={tap}
      // While selecting a long press taps: the press that started selection must not also toggle on release.
      onLongPress={selecting ? tap : longPress}
      delayLongPress={350}
      style={[s.row, grouped ? s.grouped : s.first, (highlight || selected) && { backgroundColor: c.accentSoft }]}
    >
      {selecting ? <Check on={selected} shown={canSelect} /> : null}
      <View pointerEvents={selecting ? "none" : "auto"} style={[s.content, mine && s.rowMine]}>
        {/* Telegram: the avatar sits beside the run's last bubble, at its bottom. */}
        {gutter}
        <View style={[s.main, side === "card" ? s.mainCard : mine ? s.mainMine : s.mainOther]}>
          {/* Only rows with no bubble (cards, deleted) keep the name and time above. */}
          {grouped || bubbled || (mine && m.deletedAt === null) ? null : (
            <View
              style={s.head}
              accessible
              accessibilityLabel={t("message.byAt", { name: who.name, time: timeLabel(m.createdAt) })}
            >
              {named ? <Text style={[s.name, { color: who.bot ? c.bot : c.ink }]}>{who.name}</Text> : null}
              {named && who.bot ? <BotBadge /> : null}
              <Text style={[s.time, { color: c.muted }]}>{timeLabel(m.createdAt)}</Text>
            </View>
          )}
          {m.deletedAt !== null ? (
            <Text style={[s.deleted, { borderColor: c.rule, color: c.muted }]}>{tClient("message.deleted")}</Text>
          ) : (
            <Bubble side={side} tail={last}>
              <View
                style={s.inside}
                accessible={m.kind !== "approval"}
                accessibilityHint={canAct ? t("message.hint") : undefined}
                accessibilityActions={
                  canAct
                    ? [
                        { name: "activate", label: t("body.actions") },
                        ...(onSelect && selectable(m) ? [{ name: "longpress", label: t("body.select") }] : []),
                      ]
                    : undefined
                }
                onAccessibilityAction={(e) =>
                  canAct && (e.nativeEvent.actionName === "longpress" ? longPress?.() : onMenu(m))
                }
              >
                {named && !grouped && bubbled ? <SenderLine store={store} m={m} /> : null}
                {m.forwardedFrom ? (
                  <Text numberOfLines={1} style={[s.forwarded, { color: ink }]}>
                    {t("message.forwardedFrom", { name: whoOf(directory(store), m.forwardedFrom).name })}
                  </Text>
                ) : null}
                {m.alsoSentToRoom && m.threadRootId && !inThread ? (
                  <ThreadQuote store={store} rootId={m.threadRootId} />
                ) : null}
                {m.replyTo ? <Quote store={store} m={m} ink={ink} onPress={onQuote} /> : null}
                {!bubbled ? (
                  <Body store={store} m={m} side="other" />
                ) : reactions || m.content ? (
                  <>
                    <Body store={store} m={m} side={side === "me" ? "me" : "other"} />
                    <View style={s.metaRow}>
                      {reactions}
                      {meta}
                    </View>
                  </>
                ) : (
                  // The time sits on the text's last line when it fits, else under it (the web's flex-wrap).
                  <View style={s.metaRow}>
                    <View style={s.text}>
                      <Body store={store} m={m} side={side === "me" ? "me" : "other"} />
                    </View>
                    {meta}
                  </View>
                )}
              </View>
              {replies}
            </Bubble>
          )}
          {/* In a thread, or in a "single" Bot chat's main flow: the turn's steps, folded under the reply. */}
          {m.kind === "bot-reply" && (inThread || m.botTurnId !== null) ? <StepsDetails store={store} m={m} /> : null}
        </View>
      </View>
    </Pressable>
  )
}

/** The first line inside the first bubble of a run in a Room: the sender in their own color, and a role tag. */
const SenderLine = ({ store, m }: { store: Store; m: Message }) => {
  const look = useLook()
  const c = look.colors
  const who = whoOf(directory(store), m.authorId)
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  const role = groupId ? store.groups[groupId]?.members.find((r) => sameId(r.memberId, m.authorId))?.role : undefined
  return (
    <View style={s.sender}>
      <Text
        numberOfLines={1}
        style={[s.senderName, { color: who.bot ? c.bot : (nameInk(who.color, look.scheme) ?? c.ink) }]}
      >
        {who.name}
      </Text>
      {who.bot ? (
        <View style={s.end}>
          <BotBadge />
        </View>
      ) : role && role !== "member" ? (
        <Text style={[s.role, { color: c.muted }]}>{tClient(`role.${role}`)}</Text>
      ) : null}
    </View>
  )
}

/** Telegram's round check at a row's start while selecting; an empty slot for a message that can't be selected. */
const Check = ({ on, shown }: { on: boolean; shown: boolean }) => {
  const c = useColors()
  const scale = useRef(new Animated.Value(on ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(scale, { toValue: on ? 1 : 0, duration: 120, useNativeDriver: true }).start()
  }, [on, scale])
  if (!shown) return <View style={s.check} />
  return (
    <View style={[s.check, s.checkRing, { borderColor: on ? c.accent : c.ruleStrong }]}>
      <Animated.View style={[s.checkFill, { backgroundColor: c.accent, transform: [{ scale }] }]}>
        <Icon name="check" size={14} color={c.accentInk} />
      </Animated.View>
    </View>
  )
}

const checkWords = {
  pending: "receipt.sending",
  sent: "receipt.sent",
  delivered: "receipt.delivered",
  read: "receipt.read",
} as const

/** Receipt glyphs, the web's: one check (sent), two (delivered, read), a clock (not sent yet). */
const GLYPHS = {
  sent: ["M5 12.5l4 4L19 6.5"],
  delivered: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  read: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  pending: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
} as const

const Glyph = ({ state, color }: { state: keyof typeof GLYPHS; color: string }) => (
  <Svg
    width={16}
    height={16}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {GLYPHS[state].map((d) => (
      <Path key={d} d={d} />
    ))}
  </Svg>
)

/**
 * The bubble's bottom-end corner (web `Meta`): the edited mark and the time; on mine, room readers' faces and the
 * checks too. Every box has a fixed size, so a receipt arriving never moves the bubble.
 */
const Meta = (p: {
  time: number | null
  ink: string
  edited?: boolean
  /** Mine only (else no checks box): the receipt, or null for an empty box. */
  checks?: ReceiptState | "pending" | null
  faces?: Faces | null
  /** In a room every bubble of mine keeps room for the faces, so they arrive without widening it. */
  room?: boolean
  store?: Store
}) => {
  const c = useColors()
  const dir = p.faces && p.store ? directory(p.store) : null
  return (
    <View
      style={s.meta}
      accessible
      accessibilityLabel={[
        p.edited ? t("message.edited") : null,
        p.time !== null ? timeLabel(p.time) : null,
        p.checks ? tClient(checkWords[p.checks]) : null,
        p.faces ? tClient("receipt.readCount", { count: p.faces.memberIds.length + p.faces.more }) : null,
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {p.room ? (
        <View style={s.faces}>
          {(dir ? (p.faces?.memberIds ?? []) : []).map((id, i) => {
            const who = whoOf(dir!, id)
            return (
              <View key={id} style={[s.face, { borderColor: c.bubbleMe, marginStart: i === 0 ? 0 : -6 }]}>
                <Avatar name={who.name} color={who.color} size={14} bot={who.bot} />
              </View>
            )
          })}
          {p.faces && p.faces.more > 0 ? <Text style={[s.more, { color: p.ink }]}>{`+${p.faces.more}`}</Text> : null}
        </View>
      ) : null}
      {p.edited ? <Text style={[s.metaText, { color: p.ink, opacity: 0.7 }]}>{t("message.edited")}</Text> : null}
      {p.time !== null ? (
        <Text style={[s.metaText, s.tabular, { color: p.ink, opacity: 0.75 }]}>{timeLabel(p.time)}</Text>
      ) : null}
      {p.checks === undefined ? null : (
        <View style={[s.checks, p.checks !== "read" && { opacity: 0.6 }]}>
          {p.checks ? <Glyph state={p.checks} color={p.checks === "read" ? c.read : p.ink} /> : null}
        </View>
      )}
    </View>
  )
}

/** The Group names a room's message may mention (none in a Chat), for `parseMarkdown`. */
const bodyNames = (store: Store, m: { readonly conversationId: string }): ReadonlyArray<string> => {
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  return groupId ? groupMentionNames(rolesOf(store, groupId)) : []
}

/** Handles to highlight: people and Bots the server resolved, then @everyone, @room and the Group's roles. */
const bodyMentions = (store: Store, m: Message): ReadonlySet<string> => {
  const people = mentionHandles(m.body, m.mentions)
  const groupId = store.conversations[m.conversationId]?.conversation.groupId
  if (!groupId || !m.body.includes("@")) return people
  return new Set([...people, ...groupMentionHandles(m.body, rolesOf(store, groupId))])
}

const Body = ({ store, m, side }: { store: Store; m: Message; side: "me" | "other" }) => {
  const c = useColors()
  const tone = useTone(side)
  if (m.kind === "approval" && m.ref) return <ApprovalCard store={store} m={m} />
  if (m.kind === "bot-html") return <PageCard m={m} />
  return (
    <>
      {m.content ? <ContentView store={store} m={m} ink={tone.ink} mine={side === "me"} /> : null}
      {m.body !== "" || !m.content ? (
        <Markdown blocks={parseMarkdown(m.body, bodyNames(store, m))} tone={tone} handles={bodyMentions(store, m)} />
      ) : null}
      {m.streaming ? <Text style={[s.small, { color: side === "me" ? tone.ink : c.accent }]}>▍</Text> : null}
    </>
  )
}

/** Above a reply's body: the quoted message's author and one line of it, in the bubble's own ink (web `Quote`). */
const Quote = (p: { store: Store; m: Message; ink: string; onPress?: (id: string) => void }) => {
  const replyTo = p.m.replyTo!
  const q = replyQuote(p.store, replyTo)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("message.quote", { name: q.name, text: q.text })}
      onPress={() => p.onPress?.(replyTo.id)}
      style={({ pressed }) => [s.quote, { backgroundColor: tint(p.ink, pressed ? 0.16 : 0.1) }]}
    >
      <View style={[s.quoteBar, { backgroundColor: p.ink }]} />
      <Text numberOfLines={1} style={[s.quoteName, { color: p.ink }]}>
        {q.name}
      </Text>
      <Text numberOfLines={1} style={[s.quoteText, { color: p.ink }, q.deleted && { fontStyle: "italic" }]}>
        {q.text}
      </Text>
    </Pressable>
  )
}

/** On a thread reply also sent to the room: its thread's root, stacked like a deck; it opens the thread. */
const ThreadQuote = ({ store, rootId }: { store: Store; rootId: string }) => {
  const c = useColors()
  const root = findMessage(store, rootId)
  const who = root ? whoOf(directory(store), root.authorId).name : null
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(threadHref(rootId))}
      style={({ pressed }) => [
        s.threadQuote,
        { borderColor: c.bot, backgroundColor: tint(c.bot, pressed ? 0.24 : 0.16) },
      ]}
    >
      <View style={s.threadQuoteHead}>
        <Icon name="thread" size={14} color={c.ink} />
        <Text numberOfLines={1} style={[s.quoteName, s.flex, { color: c.ink }]}>
          {who ? `${t("message.thread")} · ${who}` : t("message.thread")}
        </Text>
        {root && root.replyCount > 0 ? (
          <Text style={[s.threadQuoteCount, { color: c.ink }]}>{repliesWords(root.replyCount)}</Text>
        ) : null}
        <Icon name="chevronRight" size={14} color={c.ink} />
      </View>
      {root ? (
        <Text
          numberOfLines={1}
          style={[s.quoteText, { color: c.ink }, root.deletedAt !== null && { fontStyle: "italic" }]}
        >
          {root.deletedAt !== null ? tClient("message.deleted") : (root.threadTitle ?? oneLine(messageText(root)))}
        </Text>
      ) : null}
      <View style={[s.deck, { backgroundColor: tint(c.bot, 0.12) }]} />
    </Pressable>
  )
}

/** A pulsing accent dot: the Bot is at work. */
const Dot = () => {
  const c = useColors()
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [opacity])
  return <Animated.View style={[s.dot, { backgroundColor: c.accent, opacity }]} />
}

/** Zen: while a Bot works, one quiet line; with a to-do list, "2 of 5 · the running item", tap for the checklist. */
const WorkingLine = ({ store, m }: { store: Store; m: Message }) => {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const w = workingLine(store, m)
  if (w.todos.length === 0)
    return (
      <View accessibilityRole="text" accessibilityLiveRegion="polite" style={s.working}>
        <Dot />
        <Text numberOfLines={1} style={[s.workingText, { color: c.muted }]}>
          {w.words}
        </Text>
      </View>
    )
  return (
    <View style={s.mainCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${w.progress} ${w.words}`}
        onPress={() => setOpen(!open)}
        style={s.working}
      >
        <Dot />
        <Text style={[s.workingText, { color: c.ink2, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>
          {w.progress}
        </Text>
        <Text numberOfLines={1} style={[s.workingText, { flexShrink: 1, color: c.muted }]}>
          {w.words}
        </Text>
        <Icon name={open ? "chevronUp" : "chevronDown"} size={14} color={c.muted} />
      </Pressable>
      {open ? (
        <View accessibilityLabel={t("todo.list")} style={[s.todos, { borderColor: c.rule }]}>
          {w.todos.map((i, n) => (
            <View key={n} style={s.todo}>
              <View
                style={[
                  s.todoMark,
                  i.status === "completed"
                    ? { borderColor: c.ok, backgroundColor: c.ok }
                    : { borderColor: i.status === "running" ? c.accent : c.ruleStrong },
                ]}
              >
                {i.status === "completed" ? <Icon name="check" size={11} color={c.bg} /> : null}
                {i.status === "running" ? <Dot /> : null}
              </View>
              <Text
                style={[
                  s.workingText,
                  { flex: 1 },
                  i.status === "completed"
                    ? { color: c.muted, textDecorationLine: "line-through" }
                    : i.status === "running"
                      ? { color: c.accent, fontWeight: "500" }
                      : { color: c.ink2 },
                ]}
              >
                {i.text}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const stepIcon = (body: string) =>
  /^ran|^run/i.test(body) ? "terminal" : /^read/i.test(body) ? "file" : /^search/i.test(body) ? "search" : "wrench"

/** In a thread, under a Bot reply: its turn's steps, folded. */
const StepsDetails = ({ store, m }: { store: Store; m: Message }) => {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const steps = stepsOf(store, m)
  // While the to-do line shows where the Bot is, a second "working" line would repeat it.
  if (steps.length === 0 || (m.streaming && (store.todos[m.id]?.length ?? 0) > 0)) return null
  return (
    <View style={[s.steps, { borderColor: c.rule }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={s.stepsHead}
      >
        <Icon name="wrench" size={14} color={c.accent} />
        <Text style={[s.chipText, { color: c.accent }]}>{t("message.steps", { count: steps.length })}</Text>
        {m.streaming ? <Text style={[s.chipText, { color: c.muted }]}>{t("message.working")}</Text> : null}
      </Pressable>
      {open
        ? steps.map((x) => (
            <View key={x.id} style={s.step}>
              <Icon name={stepIcon(x.body)} size={15} color={c.muted} />
              <Text style={[s.stepText, { color: c.ink2 }]}>{x.body}</Text>
            </View>
          ))
        : null}
    </View>
  )
}

/** The approval card. The Bot owner decides; everyone else sees who they wait for. */
const ApprovalCard = ({ store, m }: { store: Store; m: Message }) => {
  const c = useColors()
  const actions = useActions()
  const [busy, setBusy] = useState(false)
  const card = approvalCard(store, m)
  const [draft, setDraft] = useState<AnswerDraft>({})
  const approvalId = card.action?.kind === "decide" || card.action?.kind === "answer" ? card.action.approvalId : null
  const answers = card.questions ? answersOf(card.questions, draft) : null
  const send = () => {
    if (!approvalId || !answers) return
    setBusy(true)
    void actions.answer(approvalId, answers).finally(() => setBusy(false))
  }
  const decide = (d: "allow-once" | "always-allow" | "deny") => {
    if (!approvalId) return
    setBusy(true)
    void actions.decide(approvalId, d).finally(() => setBusy(false))
  }
  return (
    <View
      accessibilityLabel={t("message.approval", { title: card.title, time: timeLabel(m.createdAt) })}
      style={[
        s.card,
        card.pending
          ? { borderColor: c.warn, backgroundColor: c.warnSoft }
          : { borderColor: c.rule, backgroundColor: c.surface },
      ]}
    >
      <View style={s.cardHead}>
        <Icon name="shield" size={15} color={card.pending ? c.warn : c.muted} />
        <Text style={[s.small, { color: c.muted, fontWeight: "500" }]}>{card.headline}</Text>
      </View>
      <Text style={[s.cardTitle, { color: c.ink }]}>{card.title}</Text>
      {card.questions
        ? card.questions.map((q) => (
            <QuestionField
              key={q.id}
              q={q}
              d={draft[q.id]}
              editable={card.action?.kind === "answer" && !busy}
              onChange={(next) => setDraft((x) => ({ ...x, [q.id]: next }))}
            />
          ))
        : null}
      {card.tool ? (
        <Text style={[s.mono, s.tool, { backgroundColor: c.surface2, color: c.ink }]}>{card.tool}</Text>
      ) : null}
      {card.detail ? (
        <Text style={[s.mono, s.detail, { backgroundColor: c.bg, color: c.ink2 }]}>{card.detail}</Text>
      ) : null}
      {card.action?.kind === "decide" ? (
        <View style={s.decide}>
          <DecideButton
            c={c}
            kind="primary"
            label={t("approval.allowOnce")}
            disabled={busy}
            onPress={() => decide("allow-once")}
          />
          <DecideButton
            c={c}
            kind="secondary"
            label={t("approval.alwaysAllow")}
            disabled={busy}
            onPress={() => decide("always-allow")}
          />
          <DecideButton c={c} kind="danger" label={t("approval.deny")} disabled={busy} onPress={() => decide("deny")} />
        </View>
      ) : card.action?.kind === "answer" ? (
        <View style={[s.decide, s.rowMine]}>
          <DecideButton
            c={c}
            kind="primary"
            icon="send"
            label={t("question.submit")}
            disabled={busy || answers === null}
            onPress={send}
          />
        </View>
      ) : card.action?.kind === "waiting" ? (
        <Text accessibilityRole="text" style={[s.waiting, { color: c.ink2 }]}>
          {card.action.words}
        </Text>
      ) : null}
    </View>
  )
}

/** One question: its options as radio or checkbox rows, and free text when allowed. Read-only for others. */
const QuestionField = (p: {
  q: Question
  d: AnswerDraft[string]
  editable: boolean
  onChange: (d: NonNullable<AnswerDraft[string]>) => void
}) => {
  const c = useColors()
  const { q } = p
  return (
    <View accessibilityLabel={q.question} style={s.question}>
      <Text style={[s.qHeader, { color: c.muted }]}>{q.header}</Text>
      <Text style={[s.body, { color: c.ink, fontWeight: "500" }]}>{q.question}</Text>
      <View accessibilityRole={q.multiSelect ? undefined : "radiogroup"} style={s.options}>
        {q.options.map((o) => {
          const value = o.value ?? o.label
          const on = p.d?.picked.includes(value) ?? false
          return (
            <Pressable
              key={value}
              accessibilityRole={q.multiSelect ? "checkbox" : "radio"}
              accessibilityState={{ checked: on, disabled: !p.editable }}
              disabled={!p.editable}
              onPress={() => p.onChange(pickAnswer(q, p.d, value))}
              style={({ pressed }) => [
                s.option,
                on ? { borderColor: c.accent, backgroundColor: c.accentSoft } : { borderColor: c.rule },
                pressed && { opacity: 0.7 },
              ]}
            >
              <View
                style={[
                  s.optionMark,
                  q.multiSelect ? { borderRadius: 4 } : { borderRadius: 999 },
                  on ? { borderColor: c.accent, backgroundColor: c.accent } : { borderColor: c.ruleStrong },
                ]}
              >
                {on ? <Icon name="check" size={11} color={c.accentInk} /> : null}
              </View>
              <View style={s.flex}>
                <Text style={[s.body, { color: c.ink, fontWeight: "500" }]}>{o.label}</Text>
                {o.description ? <Text style={[s.small, { color: c.muted }]}>{o.description}</Text> : null}
              </View>
            </Pressable>
          )
        })}
        {q.allowCustomAnswer && p.editable ? (
          <TextInput
            accessibilityLabel={t("question.custom")}
            placeholder={t("question.custom")}
            placeholderTextColor={c.muted}
            value={p.d?.custom ?? ""}
            onChangeText={(text) => p.onChange(typeAnswer(q, p.d, text))}
            style={[s.custom, { borderColor: c.rule, color: c.ink, backgroundColor: c.bg }]}
          />
        ) : null}
      </View>
    </View>
  )
}

const DecideButton = (p: {
  c: Colors
  kind: "primary" | "secondary" | "danger"
  icon?: "send"
  label: string
  disabled: boolean
  onPress: () => void
}) => (
  <Pressable
    accessibilityRole="button"
    disabled={p.disabled}
    onPress={p.onPress}
    style={({ pressed }) => [
      s.decideButton,
      p.kind === "primary"
        ? { backgroundColor: p.c.accent }
        : p.kind === "danger"
          ? { backgroundColor: p.c.dangerSoft }
          : { borderWidth: 1, borderColor: p.c.ruleStrong, backgroundColor: p.c.bg },
      (pressed || p.disabled) && { opacity: 0.6 },
    ]}
  >
    {p.kind === "primary" ? <Icon name={p.icon ?? "check"} size={16} color={p.c.accentInk} /> : null}
    {p.kind === "danger" ? <Icon name="close" size={16} color={p.c.danger} /> : null}
    <Text
      style={[
        s.decideText,
        { color: p.kind === "primary" ? p.c.accentInk : p.kind === "danger" ? p.c.danger : p.c.ink },
      ]}
    >
      {p.label}
    </Text>
  </Pressable>
)

export const PendingRow = ({ p }: { p: Pending }) => {
  const c = useColors()
  const actions = useActions()
  return (
    <View style={[s.row, s.grouped, s.rowMine, { opacity: 0.7 }]}>
      <View style={[s.main, s.mainMine]}>
        <Bubble side="me" tail={false}>
          <View style={s.inside}>
            {p.files?.length || p.content ? (
              <View style={s.attaching}>
                <Text style={[s.body, { color: c.bubbleMeInk }]}>{pendingSummary(p)}</Text>
                {p.progress !== undefined && !p.failed ? (
                  <View
                    accessibilityRole="progressbar"
                    accessibilityValue={{ min: 0, max: 100, now: Math.round(p.progress * 100) }}
                    style={[s.progress, { backgroundColor: tint(c.bubbleMeInk, 0.15) }]}
                  >
                    <View style={[s.progressFill, { width: `${p.progress * 100}%`, backgroundColor: c.bubbleMeInk }]} />
                  </View>
                ) : null}
              </View>
            ) : null}
            {p.body !== "" ? <Text style={[s.body, { color: c.bubbleMeInk }]}>{p.body}</Text> : null}
            {p.failed ? null : <Meta time={null} ink={c.bubbleMeInk} checks="pending" />}
          </View>
        </Bubble>
        {p.failed ? (
          <Text style={[s.small, { color: c.danger }]}>
            {t("message.notSent")}
            <Text accessibilityRole="button" onPress={() => actions.retry(p.clientId)} style={s.retry}>
              {t("message.retry")}
            </Text>
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  blockedRow: { alignItems: "center", paddingHorizontal: 16, paddingVertical: 4 },
  blockedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    opacity: 0.92,
  },
  blockedText: { fontSize: 12 },
  blockedShow: { fontWeight: "600" },
  // Web `MessageRow`: px-4 gap-2; a run's first row pt-2.5 pb-0.5, the rest py-0.5.
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 },
  content: { flex: 1, flexDirection: "row", gap: 8 },
  check: { width: 22, height: 22 },
  checkRing: { borderWidth: 1.5, borderRadius: 11, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  checkFill: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  forwarded: { marginBottom: -4, fontSize: 13, lineHeight: 20, opacity: 0.8 },
  rowMine: { justifyContent: "flex-end" },
  first: { paddingTop: 10, paddingBottom: 2 },
  grouped: { paddingVertical: 2 },
  gutter: { width: 32, alignSelf: "flex-end" },
  main: { minWidth: 0 },
  mainCard: { flex: 1 },
  mainOther: { maxWidth: "85%", alignItems: "flex-start" },
  mainMine: { maxWidth: "85%", alignItems: "flex-end" },
  // Web `Bubble`: rounded-xl px-3 py-1.5 gap-1.5, 15 px text at leading-relaxed; the tail corner 5 px.
  bubble: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, gap: 6, maxWidth: "100%" },
  tailMe: { borderBottomEndRadius: 5 },
  tailOther: { borderBottomStartRadius: 5 },
  inside: { gap: 6 },
  sender: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: -4, minWidth: 0 },
  senderName: { flexShrink: 1, fontSize: 13, lineHeight: 20, fontWeight: "600" },
  end: { marginStart: "auto" },
  role: { marginStart: "auto", paddingStart: 8, fontSize: 12 },
  head: { flexDirection: "row", alignItems: "baseline", gap: 8, paddingHorizontal: 4, paddingBottom: 2 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: 8, rowGap: 2 },
  text: { maxWidth: "100%", flexShrink: 1, minWidth: 0 },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    height: 16,
    marginBottom: -2,
    marginStart: "auto",
    alignSelf: "flex-end",
  },
  metaText: { fontSize: 11, lineHeight: 16 },
  tabular: { fontVariant: ["tabular-nums"] },
  faces: { width: 48, height: 16, flexDirection: "row", alignItems: "center", justifyContent: "flex-end" },
  face: { borderWidth: 1, borderRadius: 999 },
  more: { marginStart: 2, fontSize: 10, opacity: 0.8 },
  checks: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 13, fontWeight: "600" },
  time: { fontSize: 12 },
  deleted: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontSize: 14,
    fontStyle: "italic",
    overflow: "hidden",
  },
  body: { fontSize: 15, lineHeight: 24 },
  small: { fontSize: 12 },
  quote: { borderRadius: 6, paddingStart: 12, paddingEnd: 8, paddingVertical: 4 },
  quoteBar: { position: "absolute", top: 4, bottom: 4, start: 4, width: 3, borderRadius: 999 },
  quoteName: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  quoteText: { fontSize: 13, lineHeight: 18, opacity: 0.8 },
  threadQuote: { borderStartWidth: 3, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 8 },
  threadQuoteHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  threadQuoteCount: { fontSize: 12, fontWeight: "500", opacity: 0.8 },
  deck: {
    position: "absolute",
    start: 6,
    end: 6,
    bottom: -4,
    height: 4,
    borderBottomStartRadius: 6,
    borderBottomEndRadius: 6,
  },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingVertical: 2 },
  reaction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  reactionText: { fontSize: 14, lineHeight: 20 },
  // Web `Replies`: -mx-3 -mb-1.5 mt-0.5 min-w-48 px-3 py-2 border-t, rounded-b-xl.
  replies: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 192,
    marginTop: 2,
    marginHorizontal: -12,
    marginBottom: -6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomStartRadius: 12,
    borderBottomEndRadius: 12,
  },
  repliesCard: { marginHorizontal: 0, marginBottom: 0, marginTop: 4, borderTopWidth: 0, borderRadius: 12 },
  threadTitle: { flexShrink: 1, maxWidth: 256, fontWeight: "400", opacity: 0.75 },
  chipText: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  steps: { marginTop: 4, borderWidth: 1, borderRadius: 12 },
  stepsHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 4 },
  step: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 16, paddingVertical: 6 },
  stepText: { flex: 1, fontSize: 14 },
  card: { marginTop: 4, borderWidth: 1, borderRadius: 16, padding: 14 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { marginTop: 6, fontSize: 15, fontWeight: "600" },
  mono: { fontFamily: "monospace", fontSize: 12, overflow: "hidden", writingDirection: "ltr" },
  tool: { alignSelf: "flex-start", marginTop: 8, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  detail: { marginTop: 4, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  decide: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  decideButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 38,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  decideText: { fontSize: 14, fontWeight: "600" },
  waiting: { marginTop: 12, fontSize: 14 },
  flex: { flex: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  working: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, paddingVertical: 4 },
  workingText: { fontSize: 14 },
  todos: { marginStart: 6, marginTop: 4, gap: 6, borderStartWidth: 1, paddingStart: 12 },
  todo: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  todoMark: {
    width: 16,
    height: 16,
    marginTop: 2,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  question: { marginTop: 12, gap: 2 },
  qHeader: { fontSize: 11, fontWeight: "600", letterSpacing: 0.5, textTransform: "uppercase" },
  options: { marginTop: 8, gap: 6 },
  option: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  optionMark: { width: 18, height: 18, marginTop: 2, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  custom: { height: 42, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 15 },
  retry: { fontWeight: "600", textDecorationLine: "underline" },
  attaching: { minWidth: 200, gap: 6 },
  progress: { height: 3, borderRadius: 2, overflow: "hidden" },
  progressFill: { height: 3 },
})
