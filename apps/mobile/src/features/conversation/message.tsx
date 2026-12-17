// One message as the web's `MessageRow` draws it (`apps/web/src/features/conversation/view.ts`), plus
// the Bot pieces from `features/bot/view.ts`: approval card, steps chip, steps list.
import {
  botDot,
  directory,
  messageReceipt,
  parseMarkdown,
  type ReceiptState,
  sameId,
  tClient,
  timeLabel,
  type Store,
  whoOf,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { router } from "expo-router"
import { useState } from "react"
import { LinearGradient } from "expo-linear-gradient"
import { Pressable, StyleSheet, Text, View, type ViewProps } from "react-native"
import { Avatar, BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { memberOf } from "../photo/logic.ts"
import { MemberAvatar } from "../photo/photo.tsx"
import { type Colors, useColors, useLook } from "../../theme.ts"
import { threadHref, useActions } from "./hooks.ts"
import { Markdown, type Tone } from "./markdown.tsx"
import { mentionHandles } from "./marks.ts"
import { approvalCard, bubbleSide, repliesLabel, replyQuote, stepsChipWords, stepsOf, type Pending } from "./logic.ts"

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
  onLongPress,
  faces = null,
  onQuote,
  highlight = false,
}: {
  store: Store
  m: Message
  grouped: boolean
  inThread: boolean
  onLongPress: (m: Message) => void
  faces?: Faces | null
  /** Tapping a reply's quote: show the quoted message. */
  onQuote?: (id: string) => void
  highlight?: boolean
}) => {
  const c = useColors()
  const actions = useActions()
  const who = whoOf(directory(store), m.authorId)
  const bot = store.bots.find((b) => sameId(b.bot.id, m.authorId))
  const meId = store.me?.person.id ?? null
  const side = bubbleSide(m, meId)
  const mine = side === "me"
  const canAct = m.deletedAt === null && m.kind !== "approval"
  // Reactions and the replies footer sit inside the bubble, so they take its ink.
  const ink = mine ? c.bubbleMeInk : c.ink
  const link = mine ? c.bubbleMeInk : c.accent
  return (
    <Pressable
      // Not one element for screen readers: its reactions and reply chips are buttons of their own.
      accessible={false}
      onLongPress={canAct ? () => onLongPress(m) : undefined}
      delayLongPress={350}
      style={[s.row, grouped ? s.grouped : s.first, mine && s.rowMine, highlight && { backgroundColor: c.accentSoft }]}
    >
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
            accessibilityActions={canAct ? [{ name: "longpress", label: t("body.actions") }] : undefined}
            onAccessibilityAction={() => canAct && onLongPress(m)}
          >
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
        {m.kind === "bot-reply" ? (
          inThread ? (
            <StepsDetails store={store} m={m} />
          ) : (
            <StepsChip store={store} m={m} />
          )
        ) : null}
        {m.alsoSentToRoom && !inThread ? (
          <Text style={[s.small, { color: c.muted }]}>{t("message.repliedInThread")}</Text>
        ) : null}
      </View>
    </Pressable>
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
  if (m.kind === "bot-reply" && m.body === "" && m.streaming) {
    return <Text style={[s.body, { color: tone.muted }]}>{t("message.thinking")}</Text>
  }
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

const LinkChip = ({ icon, label, onPress }: { icon: "thread" | "wrench"; label: string; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.chip, pressed && { backgroundColor: c.accentSoft }]}
    >
      <Icon name={icon} size={14} color={c.accent} />
      <Text numberOfLines={1} style={[s.chipText, { flexShrink: 1, color: c.accent }]}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Under a Bot reply: "Task · 3 steps" opens its thread. */
const StepsChip = ({ store, m }: { store: Store; m: Message }) => {
  const words = stepsChipWords(store, m)
  return words ? <LinkChip icon="wrench" label={words} onPress={() => router.push(threadHref(m.id))} /> : null
}

const stepIcon = (body: string) =>
  /^ran|^run/i.test(body) ? "terminal" : /^read/i.test(body) ? "file" : /^search/i.test(body) ? "search" : "wrench"

/** In a thread, under a Bot reply: its turn's steps, folded. */
const StepsDetails = ({ store, m }: { store: Store; m: Message }) => {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const steps = stepsOf(store, m)
  if (steps.length === 0) return null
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
  const approvalId = card.action?.kind === "decide" ? card.action.approvalId : null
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
      ) : card.action?.kind === "waiting" ? (
        <Text accessibilityRole="text" style={[s.waiting, { color: c.ink2 }]}>
          {card.action.words}
        </Text>
      ) : null}
    </View>
  )
}

const DecideButton = (p: {
  c: Colors
  kind: "primary" | "secondary" | "danger"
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
    {p.kind === "primary" ? <Icon name="check" size={16} color={p.c.accentInk} /> : null}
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
  row: { flexDirection: "row", gap: 8, paddingHorizontal: 12 },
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
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 4,
    marginStart: -6,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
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
  retry: { fontWeight: "600", textDecorationLine: "underline" },
})
