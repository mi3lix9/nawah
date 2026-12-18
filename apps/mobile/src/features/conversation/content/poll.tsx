// A poll (vote, then bars with %, faces, Retract and Close) and a to-do checklist (mark, who marked it, "n of m").
import {
  canClose,
  canMark,
  canVote,
  checklistProgress,
  directory,
  nextVotes,
  pollPercents,
  type PollContent,
  type Store,
  type TodoContent,
  whoOf,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { LinearTransition } from "react-native-reanimated"
import { Avatar, Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import { useActions } from "../hooks.ts"
import { tap, tick } from "../motion.tsx"
import { fillOn, tint } from "./tint.ts"

/** Up to 3 overlapping faces. */
const Faces = ({ store, ids, ring }: { store: Store; ids: ReadonlyArray<string>; ring: string }) => {
  const dir = directory(store)
  return (
    <View style={s.faces}>
      {ids.slice(0, 3).map((id, i) => {
        const who = whoOf(dir, id)
        return (
          <View key={id} style={[s.face, { borderColor: ring, marginStart: i === 0 ? 0 : -6 }]}>
            <Avatar name={who.name} color={who.color} size={16} bot={who.bot} />
          </View>
        )
      })}
    </View>
  )
}

/** A round mark: radio for one answer, a rounded square for several; filled when on. */
const Mark = (p: { on: boolean; square: boolean; color: string; check: string; ring: string }) => (
  <View
    style={[
      s.mark,
      { borderRadius: p.square ? 5 : 999, borderColor: p.on ? p.color : p.ring },
      p.on && { backgroundColor: p.color },
    ]}
  >
    {p.on ? <Icon name="check" size={12} color={p.check} /> : null}
  </View>
)

export const PollView = ({
  store,
  m,
  poll,
  ink,
  mine,
}: {
  store: Store
  m: Message
  poll: PollContent
  ink: string
  mine: boolean
}) => {
  const c = useColors()
  const actions = useActions()
  const me = store.me?.person.id ?? ""
  const [draft, setDraft] = useState<ReadonlyArray<string>>([])
  const { fill: accent, on: onAccent } = fillOn(c, mine)
  const voted = poll.mine.length > 0
  const results = voted || poll.closed
  const percents = pollPercents(poll)
  const q = poll.poll
  const kind = poll.closed
    ? t("poll.final")
    : q.anonymous
      ? q.multiple
        ? t("poll.anonymousMultiple")
        : t("poll.anonymous")
      : q.multiple
        ? t("poll.publicMultiple")
        : t("poll.public")
  const pick = (optionId: string) => {
    if (!canVote(poll)) return
    tick()
    if (q.multiple) return setDraft((d) => (d.includes(optionId) ? d.filter((x) => x !== optionId) : [...d, optionId]))
    void actions.vote(m.id, nextVotes(poll, optionId as never))
  }
  return (
    <View accessibilityLabel={`${q.question}, ${kind}`} style={s.box}>
      <Text style={[s.title, { color: ink }]}>{q.question}</Text>
      <Text style={[s.kind, { color: ink }]}>{kind}</Text>
      <View accessibilityRole={q.multiple ? undefined : "radiogroup"} style={s.options}>
        {q.options.map((o, i) => {
          const tally = poll.tallies.find((x) => x.optionId === o.id)
          const mineOn = poll.mine.includes(o.id)
          if (results)
            return (
              <Animated.View
                key={o.id}
                layout={LinearTransition.duration(200)}
                accessible
                accessibilityLabel={t("poll.result", {
                  option: o.text,
                  percent: percents[i] ?? 0,
                  count: tally?.count ?? 0,
                })}
                style={s.result}
              >
                <View style={s.resultHead}>
                  <Text style={[s.percent, { color: ink }]}>{`${percents[i] ?? 0}%`}</Text>
                  <Text style={[s.option, { color: ink }]}>{o.text}</Text>
                  {mineOn ? <Icon name="check" size={14} color={accent} /> : null}
                  <View style={s.flex} />
                  {!q.anonymous && tally && tally.memberIds.length > 0 ? (
                    <Faces store={store} ids={tally.memberIds} ring={mine ? c.bubbleMe : c.surface2} />
                  ) : null}
                </View>
                <View style={[s.track, { backgroundColor: tint(accent, 0.15) }]}>
                  <View style={[s.bar, { width: `${Math.max(percents[i] ?? 0, 1)}%`, backgroundColor: accent }]} />
                </View>
              </Animated.View>
            )
          const on = draft.includes(o.id)
          return (
            <Pressable
              key={o.id}
              accessibilityRole={q.multiple ? "checkbox" : "radio"}
              accessibilityState={{ checked: on }}
              onPress={() => pick(o.id)}
              style={({ pressed }) => [
                s.pick,
                i < q.options.length - 1 && {
                  borderBottomColor: tint(ink, 0.12),
                  borderBottomWidth: StyleSheet.hairlineWidth,
                },
                pressed && { backgroundColor: tint(ink, 0.06) },
              ]}
            >
              <Mark on={on} square={q.multiple} color={accent} check={onAccent} ring={tint(ink, 0.4)} />
              <Text style={[s.option, s.flex, { color: ink }]}>{o.text}</Text>
            </Pressable>
          )
        })}
      </View>
      <Text style={[s.kind, { color: ink, textAlign: "center" }]}>{t("poll.votes", { count: poll.voters })}</Text>
      <View style={s.buttons}>
        {!results && q.multiple ? (
          <Button
            label={t("poll.vote")}
            color={accent}
            disabled={draft.length === 0}
            onPress={() => {
              tap()
              void actions.vote(m.id, draft).then((ok) => ok && setDraft([]))
            }}
          />
        ) : null}
        {voted && canVote(poll) ? (
          <Button label={t("poll.retract")} color={accent} onPress={() => void actions.vote(m.id, [])} />
        ) : null}
        {canClose(m, poll, me) ? (
          <Button label={t("poll.close")} color={accent} onPress={() => void actions.closePoll(m.id)} />
        ) : null}
      </View>
    </View>
  )
}

const Button = (p: { label: string; color: string; disabled?: boolean; onPress: () => void }) => (
  <Pressable
    accessibilityRole="button"
    disabled={p.disabled}
    onPress={p.onPress}
    style={({ pressed }) => [
      s.button,
      { backgroundColor: tint(p.color, pressed ? 0.2 : 0.12) },
      p.disabled && { opacity: 0.5 },
    ]}
  >
    <Text style={[s.buttonText, { color: p.color }]}>{p.label}</Text>
  </Pressable>
)

export const TodoView = ({
  store,
  m,
  todo,
  ink,
  mine,
}: {
  store: Store
  m: Message
  todo: TodoContent
  ink: string
  mine: boolean
}) => {
  const c = useColors()
  const actions = useActions()
  const me = store.me?.person.id ?? ""
  const dir = directory(store)
  const allowed = canMark(m, todo, me)
  const { done, total } = checklistProgress(todo)
  const { fill: accent, on: onAccent } = fillOn(c, mine)
  return (
    <View accessibilityLabel={todo.todo.title} style={s.box}>
      <Text style={[s.title, { color: ink }]}>{todo.todo.title}</Text>
      <Text style={[s.kind, { color: ink }]}>
        {t("checklist.progress", { done, total })}
        {todo.todo.othersCanMark ? "" : ` · ${t("checklist.authorOnly")}`}
      </Text>
      <View style={s.options}>
        {todo.todo.items.map((item, i) => {
          const mark = todo.done.find((d) => d.itemId === item.id)
          const by = mark ? whoOf(dir, mark.by) : null
          return (
            <Pressable
              key={item.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !!mark, disabled: !allowed }}
              disabled={!allowed}
              onPress={() => {
                tick()
                void actions.markTodo(m.id, item.id, !mark)
              }}
              style={({ pressed }) => [
                s.pick,
                i < todo.todo.items.length - 1 && {
                  borderBottomColor: tint(ink, 0.12),
                  borderBottomWidth: StyleSheet.hairlineWidth,
                },
                pressed && { backgroundColor: tint(ink, 0.06) },
              ]}
            >
              <Mark on={!!mark} square={false} color={accent} check={onAccent} ring={tint(ink, 0.4)} />
              <View style={s.flex}>
                <Text style={[s.option, { color: ink }, mark && { textDecorationLine: "line-through", opacity: 0.7 }]}>
                  {item.text}
                </Text>
                {by ? <Text style={[s.by, { color: ink }]}>{t("checklist.doneBy", { name: by.name })}</Text> : null}
              </View>
              {by ? <Avatar name={by.name} color={by.color} size={18} bot={by.bot} /> : null}
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  box: { width: 264, gap: 2 },
  title: { fontSize: 15, lineHeight: 22, fontWeight: "600" },
  kind: { fontSize: 13, lineHeight: 18, opacity: 0.7 },
  options: { marginTop: 6, marginBottom: 4 },
  pick: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingVertical: 8,
  },
  mark: { width: 20, height: 20, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  option: { fontSize: 15, lineHeight: 20 },
  by: { fontSize: 12, lineHeight: 16, opacity: 0.65 },
  result: { paddingVertical: 6, gap: 5 },
  resultHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  percent: { minWidth: 46, fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  track: { height: 4, borderRadius: 2, overflow: "hidden", marginStart: 54 },
  bar: { height: 4, borderRadius: 2 },
  faces: { flexDirection: "row" },
  face: { borderWidth: 1.5, borderRadius: 999 },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 6 },
  button: { height: 34, borderRadius: 17, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 14, fontWeight: "600" },
  flex: { flex: 1, minWidth: 0 },
})
