// One message as the web's `MessageRow` draws it (`apps/web/src/features/conversation/view.ts`), plus
// the Bot pieces from `features/bot/view.ts`: approval card, steps chip, steps list.
import { botDot, directory, sameId, segments, timeLabel, type Store, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { router } from "expo-router"
import { useState } from "react"
import { Linking, Pressable, StyleSheet, Text, View } from "react-native"
import { Avatar, BotBadge, Icon } from "../../components/ui.tsx"
import { type Colors, useColors } from "../../theme.ts"
import { threadHref, useActions } from "./hooks.ts"
import { approvalCard, repliesWords, stepsChipWords, stepsOf, type Pending } from "./logic.ts"

/** Text with @mentions and links. */
export const RichText = ({
  body,
  mentions,
  style,
}: {
  body: string
  mentions: ReadonlyArray<{ start: number; end: number }>
  style?: object
}) => {
  const c = useColors()
  return (
    <Text style={style}>
      {segments(body, mentions).map((s, i) =>
        s.kind === "link" ? (
          <Text
            key={i}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(s.text)}
            style={{ color: c.accent, textDecorationLine: "underline" }}
          >
            {s.text}
          </Text>
        ) : s.kind === "mention" ? (
          <Text key={i} style={{ color: c.mention, backgroundColor: c.accentSoft, fontWeight: "500" }}>
            {s.text}
          </Text>
        ) : (
          s.text
        ),
      )}
    </Text>
  )
}

export const MessageRow = ({
  store,
  m,
  grouped,
  inThread,
  onLongPress,
}: {
  store: Store
  m: Message
  grouped: boolean
  inThread: boolean
  onLongPress: (m: Message) => void
}) => {
  const c = useColors()
  const actions = useActions()
  const who = whoOf(directory(store), m.authorId)
  const bot = store.bots.find((b) => sameId(b.bot.id, m.authorId))
  const meId = store.me?.person.id
  const canAct = m.deletedAt === null && m.kind !== "approval"
  return (
    <Pressable
      // Not one element for screen readers: its reactions and reply chips are buttons of their own.
      accessible={false}
      onLongPress={canAct ? () => onLongPress(m) : undefined}
      delayLongPress={350}
      style={({ pressed }) => [
        s.row,
        grouped ? s.grouped : s.first,
        pressed && canAct && { backgroundColor: c.surface },
      ]}
    >
      <View style={s.gutter}>
        {grouped ? null : (
          <Avatar name={who.name} color={who.color} size={36} bot={who.bot} dot={bot ? botDot(store, bot) : null} />
        )}
      </View>
      <View style={s.main}>
        {grouped ? null : (
          <View style={s.head} accessible accessibilityLabel={`${who.name}, ${timeLabel(m.createdAt)}`}>
            <Text style={[s.name, { color: who.bot ? c.bot : c.ink }]}>{who.name}</Text>
            {who.bot ? <BotBadge /> : null}
            <Text style={[s.time, { color: c.muted }]}>{timeLabel(m.createdAt)}</Text>
          </View>
        )}
        <View
          accessible={m.kind !== "approval"}
          accessibilityHint={canAct ? "Long press for actions" : undefined}
          accessibilityActions={canAct ? [{ name: "longpress", label: "Message actions" }] : undefined}
          onAccessibilityAction={() => canAct && onLongPress(m)}
        >
          <Body store={store} m={m} />
        </View>
        {m.reactions.length > 0 ? (
          <View style={s.reactions}>
            {m.reactions.map((r) => {
              const mine = r.memberIds.some((id) => sameId(id, meId))
              return (
                <Pressable
                  key={r.emoji}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mine }}
                  accessibilityLabel={`${r.emoji} ${r.memberIds.length}`}
                  onPress={() => void actions.react(m.id, r.emoji, !mine)}
                  style={[
                    s.reaction,
                    mine
                      ? { borderColor: c.accent, backgroundColor: c.accentSoft }
                      : { borderColor: c.rule, backgroundColor: c.surface },
                  ]}
                >
                  <Text style={s.reactionText}>{r.emoji}</Text>
                  <Text style={[s.reactionText, { color: c.muted }]}>{r.memberIds.length}</Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}
        {m.kind === "bot-reply" ? (
          inThread ? (
            <StepsDetails store={store} m={m} />
          ) : (
            <StepsChip store={store} m={m} />
          )
        ) : null}
        {m.kind !== "bot-reply" && m.replyCount > 0 && !inThread ? (
          <LinkChip icon="thread" label={repliesWords(m.replyCount)} onPress={() => router.push(threadHref(m.id))} />
        ) : null}
        {m.alsoSentToRoom && !inThread ? <Text style={[s.small, { color: c.muted }]}>Replied in a thread</Text> : null}
      </View>
    </Pressable>
  )
}

const Body = ({ store, m }: { store: Store; m: Message }) => {
  const c = useColors()
  if (m.deletedAt !== null)
    return <Text style={[s.body, { color: c.muted, fontStyle: "italic" }]}>Message deleted</Text>
  if (m.kind === "approval" && m.ref) return <ApprovalCard store={store} m={m} />
  if (m.kind === "bot-reply" && m.body === "" && m.streaming) {
    return <Text style={[s.body, { color: c.muted }]}>Thinking ▍</Text>
  }
  return (
    <Text style={[s.body, { color: c.ink }]}>
      <RichText body={m.body} mentions={m.mentions} />
      {m.streaming ? <Text style={{ color: c.accent }}> ▍</Text> : null}
      {m.editedAt !== null ? <Text style={[s.small, { color: c.muted }]}> (edited)</Text> : null}
    </Text>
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
      <Text style={[s.chipText, { color: c.accent }]}>{label}</Text>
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
        <Text style={[s.chipText, { color: c.accent }]}>{`${steps.length} step${steps.length === 1 ? "" : "s"}`}</Text>
        {m.streaming ? <Text style={[s.chipText, { color: c.muted }]}>· working</Text> : null}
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
      accessibilityLabel={`Approval: ${card.title}, ${timeLabel(m.createdAt)}`}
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
          <DecideButton c={c} kind="primary" label="Allow once" disabled={busy} onPress={() => decide("allow-once")} />
          <DecideButton
            c={c}
            kind="secondary"
            label="Always allow"
            disabled={busy}
            onPress={() => decide("always-allow")}
          />
          <DecideButton c={c} kind="danger" label="Deny" disabled={busy} onPress={() => decide("deny")} />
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
    <View style={[s.row, s.grouped, { opacity: 0.7 }]}>
      <View style={s.gutter} />
      <View style={s.main}>
        <Text style={[s.body, { color: c.ink }]}>{p.body}</Text>
        {p.failed ? (
          <Text style={[s.small, { color: c.danger }]}>
            Not sent ·{" "}
            <Text accessibilityRole="button" onPress={() => actions.retry(p.clientId)} style={s.retry}>
              Retry
            </Text>
          </Text>
        ) : (
          <Text style={[s.small, { color: c.muted }]}>Sending…</Text>
        )}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, paddingHorizontal: 16 },
  first: { paddingTop: 10, paddingBottom: 2 },
  grouped: { paddingVertical: 2 },
  gutter: { width: 36 },
  main: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { fontSize: 15, fontWeight: "600" },
  time: { fontSize: 12 },
  body: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 12 },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  reaction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  reactionText: { fontSize: 13 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 4,
    marginLeft: -6,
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
  mono: { fontFamily: "monospace", fontSize: 12, overflow: "hidden" },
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
