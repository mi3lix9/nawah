// One message as the web's `MessageRow` draws it (`apps/web/src/features/conversation/view.ts`), plus
// the Bot pieces from `features/bot/view.ts`: approval and question card, working line, steps list.
import {
  type AnswerDraft,
  answersOf,
  botDot,
  directory,
  messageReceipt,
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
} from "@nawah/client"
import type { Message, Question } from "@nawah/contracts"
import { router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { LinearGradient } from "expo-linear-gradient"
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
import { approvalCard, bubbleSide, repliesLabel, replyQuote, stepsOf, type Pending, workingLine } from "./logic.ts"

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

/** `hex` at `alpha`, for tints drawn from the bubble's ink. */
const tint = (hex: string, alpha: number) =>
  /^#[0-9a-f]{6}$/i.test(hex)
    ? `${hex}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, "0")}`
    : `rgba(127,127,127,${alpha})`

/** My bubble: the theme's gradient when it has 2+ colors, else its solid color. Others': the surface. A card: no bubble. */
const Bubble = ({ side, ...view }: ViewProps & { side: "me" | "other" | "card" }) => {
  const look = useLook()
  if (side === "card") return <View {...view} />
  if (side === "me" && look.bubble) return <LinearGradient {...look.bubble} {...view} style={s.bubble} />
  const bg = side === "me" ? look.colors.bubbleMe : look.colors.surface2
  return <View {...view} style={[s.bubble, { backgroundColor: bg }]} />
}

export const MessageRow = ({
  store,
  m,
  grouped,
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
  const canAct = m.deletedAt === null && m.kind !== "approval"
  const selecting = selected !== null
  const canSelect = selecting && selectable(m)
  // Not selecting: a tap opens the menu; a long press selects it, or opens the menu if it can't be selected.
  const longPress = !canAct ? undefined : onSelect && selectable(m) ? () => onSelect(m) : () => onMenu(m)
  const tap = selecting ? (canSelect ? () => onSelect?.(m) : undefined) : canAct ? () => onMenu(m) : undefined
  if (m.kind === "bot-reply" && m.body === "" && m.streaming && m.deletedAt === null)
    return (
      <View style={[s.row, grouped ? s.grouped : s.first]}>
        {selecting ? <View style={s.check} /> : null}
        <View style={s.gutter} />
        <WorkingLine store={store} m={m} />
      </View>
    )
  // Reactions and the replies footer sit inside the bubble, so they take its ink.
  const ink = mine ? c.bubbleMeInk : c.ink
  const link = mine ? c.bubbleMeInk : c.accent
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
        {mine ? null : (
          <View style={s.gutter}>
            {grouped ? null : (
              <MemberAvatar
                member={memberOf(store.conversations[m.conversationId]?.members, m.authorId)}
                name={who.name}
                color={who.color}
                size={32}
                bot={who.bot}
                dot={bot ? botDot(store, bot) : null}
              />
            )}
          </View>
        )}
        <View style={[s.main, side === "card" ? s.mainCard : mine ? s.mainMine : s.mainOther]}>
          {grouped || mine ? null : (
            <View
              style={s.head}
              accessible
              accessibilityLabel={t("message.byAt", { name: who.name, time: timeLabel(m.createdAt) })}
            >
              <Text style={[s.name, { color: who.bot ? c.bot : c.ink }]}>{who.name}</Text>
              {who.bot ? <BotBadge /> : null}
              <Text style={[s.time, { color: c.muted }]}>{timeLabel(m.createdAt)}</Text>
            </View>
          )}
          <Bubble side={side}>
            <View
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
              {m.forwardedFrom && m.deletedAt === null ? (
                <Text numberOfLines={1} style={[s.forwarded, { color: mine ? c.bubbleMeInk : c.accent }]}>
                  {t("message.forwardedFrom", { name: whoOf(directory(store), m.forwardedFrom).name })}
                </Text>
              ) : null}
              {m.replyTo && m.deletedAt === null ? (
                <Quote store={store} m={m} side={side === "me" ? "me" : "other"} onPress={onQuote} />
              ) : null}
              <Body store={store} m={m} side={side === "me" ? "me" : "other"} />
            </View>
            {m.reactions.length > 0 ? (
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
                      <Text style={[s.reactionText, { color: ink }]}>{r.memberIds.length}</Text>
                    </Pressable>
                  )
                })}
              </View>
            ) : null}
            {mine ? (
              <Meta
                time={m.createdAt}
                checks={messageReceipt(store, m.conversationId, m)}
                faces={faces}
                room={store.conversations[m.conversationId]?.conversation.kind === "room"}
                store={store}
              />
            ) : null}
            {m.kind !== "bot-reply" && m.replyCount > 0 && !inThread ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(threadHref(m.id))}
                style={({ pressed }) => [
                  s.replies,
                  side === "card" && s.repliesCard,
                  { borderTopColor: tint(ink, 0.15) },
                  pressed && { backgroundColor: tint(ink, 0.08) },
                ]}
              >
                <Icon name="thread" size={16} color={link} />
                <Text numberOfLines={1} style={[s.chipText, { flexShrink: 1, color: link }]}>
                  {repliesLabel(m)}
                </Text>
                <View style={{ flex: 1 }} />
                <Icon name="chevronRight" size={16} color={link} />
              </Pressable>
            ) : null}
          </Bubble>
          {m.kind === "bot-reply" && inThread ? <StepsDetails store={store} m={m} /> : null}
          {m.alsoSentToRoom && !inThread ? (
            <Text style={[s.small, { color: c.muted }]}>{t("message.repliedInThread")}</Text>
          ) : null}
        </View>
      </View>
    </Pressable>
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

/**
 * The bottom-right corner of my bubble: room readers' faces, the time and the checks. The checks slot keeps
 * its width whatever it shows, so a receipt arriving never moves the bubble.
 */
const Meta = (p: {
  time: number
  checks: ReceiptState | "pending" | null
  faces?: Faces | null
  /** In a room every bubble of mine keeps room for the faces, so they arrive without widening it. */
  room?: boolean
  store?: Store
}) => {
  const c = useColors()
  const ink = c.bubbleMeInk
  const dir = p.faces && p.store ? directory(p.store) : null
  return (
    <View
      style={s.meta}
      accessible
      accessibilityLabel={[
        timeLabel(p.time),
        p.checks ? tClient(checkWords[p.checks]) : null,
        p.faces ? tClient("receipt.readCount", { count: p.faces.memberIds.length + p.faces.more }) : null,
      ]
        .filter(Boolean)
        .join(", ")}
    >
      {p.room || (p.faces && dir) ? (
        <View style={[s.faces, p.room && s.facesSlot]}>
          {(dir ? (p.faces?.memberIds ?? []) : []).map((id, i) => {
            const who = whoOf(dir!, id)
            return (
              <View key={id} style={[s.face, { borderColor: c.bubbleMe, marginStart: i === 0 ? 0 : -5 }]}>
                <Avatar name={who.name} color={who.color} size={14} bot={who.bot} />
              </View>
            )
          })}
          {p.faces && p.faces.more > 0 ? (
            <Text style={[s.metaText, { color: ink, opacity: 0.8 }]}>{`+${p.faces.more}`}</Text>
          ) : null}
        </View>
      ) : null}
      <Text style={[s.metaText, { color: ink, opacity: 0.8 }]}>{timeLabel(p.time)}</Text>
      <View style={s.checks}>
        {p.checks === "pending" ? (
          <Icon name="clock" size={12} color={ink} />
        ) : p.checks ? (
          <Text
            style={[
              s.checkText,
              p.checks === "read" ? { color: c.read } : { color: ink, opacity: 0.7 },
              p.checks !== "sent" && s.double,
            ]}
          >
            {p.checks === "sent" ? "✓" : "✓✓"}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const Body = ({ store, m, side }: { store: Store; m: Message; side: "me" | "other" }) => {
  const c = useColors()
  const tone = useTone(side)
  if (m.deletedAt !== null)
    return <Text style={[s.body, { color: tone.muted, fontStyle: "italic" }]}>{tClient("message.deleted")}</Text>
  if (m.kind === "approval" && m.ref) return <ApprovalCard store={store} m={m} />
  if (m.kind === "bot-html") return <PageCard m={m} />
  return (
    <>
      <Markdown blocks={parseMarkdown(m.body)} tone={tone} handles={mentionHandles(m.body, m.mentions)} />
      {m.streaming || m.editedAt !== null ? (
        <Text style={[s.small, { color: tone.muted, opacity: 0.8 }]}>
          {m.streaming ? <Text style={{ color: side === "me" ? tone.ink : c.accent }}>▍</Text> : null}
          {m.editedAt !== null ? t("message.edited") : null}
        </Text>
      ) : null}
    </>
  )
}

/** Above a reply's body: the quoted message's author and one line of it. */
const Quote = (p: { store: Store; m: Message; side: "me" | "other"; onPress?: (id: string) => void }) => {
  const tone = useTone(p.side)
  const replyTo = p.m.replyTo!
  const q = replyQuote(p.store, replyTo)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("message.quote", { name: q.name, text: q.text })}
      onPress={() => p.onPress?.(replyTo.id)}
      style={[s.quote, { borderColor: tone.rule, backgroundColor: tone.codeBg }]}
    >
      <Text numberOfLines={1} style={[s.quoteName, { color: tone.ink }]}>
        {q.name}
      </Text>
      <Text numberOfLines={1} style={[s.quoteText, { color: tone.muted }, q.deleted && { fontStyle: "italic" }]}>
        {q.text}
      </Text>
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
        <Bubble side="me">
          <Text style={[s.body, { color: c.bubbleMeInk }]}>{p.body}</Text>
          <Meta time={Date.now()} checks="pending" />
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
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  content: { flex: 1, flexDirection: "row", gap: 8 },
  check: { width: 22, height: 22 },
  checkRing: { borderWidth: 1.5, borderRadius: 11, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  checkFill: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  forwarded: { fontSize: 13, fontWeight: "500", marginBottom: 2, opacity: 0.9 },
  rowMine: { justifyContent: "flex-end" },
  first: { paddingTop: 10, paddingBottom: 2 },
  grouped: { paddingVertical: 2 },
  gutter: { width: 32, justifyContent: "flex-start" },
  main: { minWidth: 0, gap: 2 },
  mainCard: { flex: 1 },
  mainOther: { maxWidth: "80%", alignItems: "flex-start" },
  mainMine: { maxWidth: "80%", alignItems: "flex-end" },
  bubble: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7, maxWidth: "100%" },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  meta: { flexDirection: "row", alignItems: "center", alignSelf: "flex-end", gap: 4, height: 16, marginTop: 1 },
  metaText: { fontSize: 11 },
  faces: { flexDirection: "row", alignItems: "center", gap: 2, marginEnd: 2 },
  facesSlot: { width: 52, justifyContent: "flex-end" },
  face: { borderWidth: 1.5, borderRadius: 999 },
  checks: { width: 16, alignItems: "flex-end" },
  checkText: { fontSize: 12, fontWeight: "700" },
  double: { letterSpacing: -5 },
  name: { fontSize: 15, fontWeight: "600" },
  time: { fontSize: 12 },
  body: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 12 },
  quote: {
    borderStartWidth: 3,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 2,
    marginBottom: 4,
  },
  quoteName: { fontSize: 13, fontWeight: "600" },
  quoteText: { fontSize: 13 },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6, marginBottom: 2 },
  reaction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  reactionText: { fontSize: 14 },
  replies: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 200,
    marginTop: 6,
    marginHorizontal: -12,
    marginBottom: -7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomStartRadius: 18,
    borderBottomEndRadius: 18,
  },
  repliesCard: { marginHorizontal: 0, marginBottom: 0 },
  chipText: { fontSize: 14, fontWeight: "500" },
  steps: { marginTop: 4, borderWidth: 1, borderRadius: 12 },
  stepsHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6 },
  step: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingVertical: 5 },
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
})
