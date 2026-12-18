// The Poll, To-do list, Location and Contact tabs: each builds one NewContent and hands it to the sheet.
import {
  addRow,
  contactOf,
  directory,
  parseCoords,
  pollOf,
  removeRow,
  type Row,
  rowId,
  sameId,
  type Store,
  todoOf,
  type Who,
} from "@nawah/client"
import { MAX_POLL_OPTIONS, MAX_TODO_ITEMS, type NewContent } from "@nawah/contracts"
import * as ExpoLocation from "expo-location"
import { type ReactNode, useState } from "react"
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import Animated, { LinearTransition, useAnimatedStyle, withTiming } from "react-native-reanimated"
import { toast } from "../../../components/toast.tsx"
import { Avatar, Icon } from "../../../components/ui.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"
import { tick } from "../motion.tsx"

type Send = (content: NewContent) => void

/** The app's own toggle (not Android's Switch): a pill with a sliding thumb. */
export const Toggle = (p: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) => {
  const c = useColors()
  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: withTiming(p.on ? (I18nManager.isRTL ? -18 : 18) : 0, { duration: 140 }) }],
  }))
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: p.on }}
      accessibilityLabel={p.label}
      onPress={() => {
        tick()
        p.onChange(!p.on)
      }}
      style={s.toggleRow}
    >
      <View style={s.flex}>
        <Text style={[s.rowText, { color: c.ink }]}>{p.label}</Text>
        {p.hint ? <Text style={[s.hint, { color: c.muted }]}>{p.hint}</Text> : null}
      </View>
      <View style={[s.track, { backgroundColor: p.on ? c.accent : c.ruleStrong }]}>
        <Animated.View style={[s.thumb, thumb]} />
      </View>
    </Pressable>
  )
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => {
  const c = useColors()
  return (
    <View style={s.section}>
      <Text style={[s.sectionTitle, { color: c.accent }]}>{title}</Text>
      <View style={[s.card, { backgroundColor: c.surface, borderColor: c.rule }]}>{children}</View>
    </View>
  )
}

const Input = (p: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  max: number
  autoFocus?: boolean
}) => {
  const c = useColors()
  return (
    <TextInput
      value={p.value}
      onChangeText={p.onChange}
      placeholder={p.placeholder}
      accessibilityLabel={p.placeholder}
      placeholderTextColor={c.muted}
      maxLength={p.max}
      autoFocus={p.autoFocus}
      style={[s.input, { color: c.ink }]}
    />
  )
}

/** Editable lines (poll options, to-do items): type to fill, × removes, "Add" adds while under the limit. */
const Rows = (p: {
  rows: ReadonlyArray<Row>
  set: (rows: ReadonlyArray<Row>) => void
  min: number
  max: number
  placeholder: string
  addLabel: string
  maxLength: number
}) => {
  const c = useColors()
  return (
    <>
      {p.rows.map((r, i) => (
        <Animated.View
          key={r.id}
          layout={LinearTransition.duration(160)}
          style={[s.line, i > 0 && { borderTopColor: c.rule, borderTopWidth: StyleSheet.hairlineWidth }]}
        >
          <TextInput
            value={r.text}
            onChangeText={(text) => p.set(p.rows.map((x) => (x.id === r.id ? { ...x, text } : x)))}
            placeholder={p.placeholder}
            accessibilityLabel={`${p.placeholder} ${i + 1}`}
            placeholderTextColor={c.muted}
            maxLength={p.maxLength}
            style={[s.input, s.flex, { color: c.ink }]}
          />
          {p.rows.length > p.min ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("attach.removeRow", { text: r.text || p.placeholder })}
              hitSlop={8}
              onPress={() => p.set(removeRow(p.rows, r.id, p.min))}
              style={s.remove}
            >
              <Icon name="close" size={16} color={c.muted} />
            </Pressable>
          ) : null}
        </Animated.View>
      ))}
      {p.rows.length < p.max ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => p.set(addRow(p.rows, p.max))}
          style={[s.line, { borderTopColor: c.rule, borderTopWidth: StyleSheet.hairlineWidth }]}
        >
          <Icon name="plus" size={18} color={c.accent} />
          <Text style={[s.rowText, { color: c.accent }]}>{p.addLabel}</Text>
        </Pressable>
      ) : (
        <Text style={[s.hint, s.pad, { color: c.muted }]}>{t("attach.maxRows", { count: p.max })}</Text>
      )}
    </>
  )
}

/** The form's own send button, at its foot. */
const Submit = ({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.submit,
        { backgroundColor: c.accent },
        (disabled || pressed) && { opacity: disabled ? 0.45 : 0.85 },
      ]}
    >
      <Text style={[s.submitText, { color: c.accentInk }]}>{label}</Text>
    </Pressable>
  )
}

const blank = (n: number) => Array.from({ length: n }, () => ({ id: rowId(), text: "" }))

export const PollForm = ({ onSend }: { onSend: Send }) => {
  const [question, setQuestion] = useState("")
  const [options, setOptions] = useState<ReadonlyArray<Row>>(() => blank(2))
  const [multiple, setMultiple] = useState(false)
  const [anonymous, setAnonymous] = useState(true)
  const poll = pollOf({ question, options, multiple, anonymous })
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
      <Section title={t("poll.question")}>
        <Input value={question} onChange={setQuestion} placeholder={t("poll.askQuestion")} max={300} />
      </Section>
      <Section title={t("poll.options")}>
        <Rows
          rows={options}
          set={setOptions}
          min={2}
          max={MAX_POLL_OPTIONS}
          placeholder={t("poll.option")}
          addLabel={t("poll.addOption")}
          maxLength={100}
        />
      </Section>
      <Section title={t("poll.settings")}>
        <Toggle
          label={t("poll.anonymousToggle")}
          hint={t("poll.anonymousHint")}
          on={anonymous}
          onChange={setAnonymous}
        />
        <Toggle label={t("poll.multipleToggle")} on={multiple} onChange={setMultiple} />
      </Section>
      <Submit label={t("poll.create")} disabled={!poll} onPress={() => poll && onSend({ _tag: "poll", poll })} />
    </ScrollView>
  )
}

export const TodoForm = ({ onSend }: { onSend: Send }) => {
  const [title, setTitle] = useState("")
  const [items, setItems] = useState<ReadonlyArray<Row>>(() => blank(1))
  const [others, setOthers] = useState(true)
  const todo = todoOf({ title, items, othersCanMark: others })
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
      <Section title={t("checklist.title")}>
        <Input value={title} onChange={setTitle} placeholder={t("checklist.titlePlaceholder")} max={200} />
      </Section>
      <Section title={t("checklist.items")}>
        <Rows
          rows={items}
          set={setItems}
          min={1}
          max={MAX_TODO_ITEMS}
          placeholder={t("checklist.item")}
          addLabel={t("checklist.addItem")}
          maxLength={200}
        />
      </Section>
      <Section title={t("poll.settings")}>
        <Toggle label={t("checklist.othersToggle")} on={others} onChange={setOthers} />
      </Section>
      <Submit label={t("checklist.create")} disabled={!todo} onPress={() => todo && onSend({ _tag: "todo", todo })} />
    </ScrollView>
  )
}

export const LocationForm = ({ onSend }: { onSend: Send }) => {
  const c = useColors()
  const [busy, setBusy] = useState(false)
  const [where, setWhere] = useState("")
  const [title, setTitle] = useState("")
  const point = parseCoords(where)
  const name = title.trim() === "" ? null : title.trim().slice(0, 120)
  const current = async () => {
    setBusy(true)
    try {
      const perm = await ExpoLocation.requestForegroundPermissionsAsync()
      if (!perm.granted) return toast(t("attach.locationDenied"))
      const { coords } = await ExpoLocation.getCurrentPositionAsync({ accuracy: ExpoLocation.Accuracy.Balanced })
      // The street address is a bonus: without it the card shows the coordinates.
      const place = await ExpoLocation.reverseGeocodeAsync(coords).then(
        (r) => r[0],
        () => undefined,
      )
      const address = place?.formattedAddress ?? ([place?.street, place?.city].filter(Boolean).join(", ") || null)
      onSend({
        _tag: "location",
        location: {
          latitude: coords.latitude,
          longitude: coords.longitude,
          title: name,
          address: address?.slice(0, 200) || null,
        },
      })
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void current()}
        style={({ pressed }) => [
          s.bigRow,
          { backgroundColor: c.surface, borderColor: c.rule },
          (pressed || busy) && { opacity: 0.7 },
        ]}
      >
        <View style={[s.roundIcon, { backgroundColor: c.accent }]}>
          <Icon name="myLocation" size={20} color={c.accentInk} />
        </View>
        <View style={s.flex}>
          <Text style={[s.rowText, { color: c.ink, fontWeight: "600" }]}>{t("attach.sendCurrent")}</Text>
          <Text style={[s.hint, { color: c.muted }]}>{busy ? t("attach.locating") : t("attach.currentHint")}</Text>
        </View>
      </Pressable>
      <Section title={t("attach.placeTitle")}>
        <Input value={title} onChange={setTitle} placeholder={t("attach.placeTitlePlaceholder")} max={120} />
      </Section>
      <Section title={t("attach.manual")}>
        <Input value={where} onChange={setWhere} placeholder={t("attach.manualPlaceholder")} max={2000} />
      </Section>
      {where.trim() !== "" && !point ? (
        <Text style={[s.hint, s.pad, { color: c.danger }]}>{t("attach.badLocation")}</Text>
      ) : null}
      <Submit
        label={t("attach.sendLocation")}
        disabled={!point}
        onPress={() => point && onSend({ _tag: "location", location: { ...point, title: name, address: null } })}
      />
    </ScrollView>
  )
}

export const ContactForm = ({
  store,
  conversationId,
  onSend,
}: {
  store: Store
  conversationId: string
  onSend: Send
}) => {
  const c = useColors()
  const [query, setQuery] = useState("")
  const [name, setName] = useState("")
  const [reach, setReach] = useState("")
  const dir = directory(store)
  const meId = store.me?.person.id ?? null
  // People of this server I know of: this chat's members first, then everyone else in the directory.
  const view = store.conversations[conversationId]
  const here = new Set<string>(view?.members.people.map((p) => p.person.id) ?? [])
  const q = query.trim().toLowerCase()
  const people = [...dir.values()]
    .filter((w: Who) => !w.bot && !sameId(w.id, meId))
    .filter((w) => q === "" || w.name.toLowerCase().includes(q) || w.handle.toLowerCase().includes(q))
    .sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)) || a.name.localeCompare(b.name))
  const typed = contactOf(name, reach)
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
      <View style={[s.search, { backgroundColor: c.surface2 }]}>
        <Icon name="search" size={16} color={c.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t("attach.searchPeople")}
          accessibilityLabel={t("attach.searchPeople")}
          placeholderTextColor={c.muted}
          style={[s.input, s.flex, { color: c.ink }]}
        />
      </View>
      <View style={[s.card, { backgroundColor: c.surface, borderColor: c.rule }]}>
        {people.slice(0, 30).map((w, i) => (
          <Pressable
            key={w.id}
            accessibilityRole="button"
            onPress={() =>
              onSend({
                _tag: "contact",
                contact: { name: w.name.slice(0, 120), phone: null, email: null, memberId: w.id as never },
              })
            }
            style={({ pressed }) => [
              s.person,
              i > 0 && { borderTopColor: c.rule, borderTopWidth: StyleSheet.hairlineWidth },
              pressed && { backgroundColor: c.selected },
            ]}
          >
            <Avatar name={w.name} color={w.color} size={36} />
            <View style={s.flex}>
              <Text numberOfLines={1} style={[s.rowText, { color: c.ink }]}>
                {w.name}
              </Text>
              <Text numberOfLines={1} style={[s.hint, { color: c.muted }]}>{`@${w.handle}`}</Text>
            </View>
          </Pressable>
        ))}
        {people.length === 0 ? <Text style={[s.hint, s.pad, { color: c.muted }]}>{t("attach.noPeople")}</Text> : null}
      </View>
      <Section title={t("attach.typeContact")}>
        <Input value={name} onChange={setName} placeholder={t("attach.contactName")} max={120} />
        <View style={[s.divider, { backgroundColor: c.rule }]} />
        <Input value={reach} onChange={setReach} placeholder={t("attach.contactReach")} max={200} />
      </Section>
      <Submit
        label={t("attach.sendContact")}
        disabled={!typed}
        onPress={() => typed && onSend({ _tag: "contact", contact: typed })}
      />
    </ScrollView>
  )
}

const s = StyleSheet.create({
  form: { padding: 16, gap: 16, paddingBottom: 32 },
  section: { gap: 6 },
  sectionTitle: { fontSize: 13, fontWeight: "600", paddingHorizontal: 4 },
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  input: { minHeight: 44, paddingHorizontal: 12, fontSize: 15 },
  line: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingEnd: 8, paddingStart: 0 },
  remove: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  rowText: { fontSize: 15, lineHeight: 20 },
  hint: { fontSize: 13, lineHeight: 18 },
  pad: { paddingHorizontal: 12, paddingVertical: 10 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  track: { width: 40, height: 22, borderRadius: 11, padding: 2 },
  thumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: "#ffffff" },
  submit: { height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  submitText: { fontSize: 15, fontWeight: "600" },
  bigRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  roundIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  search: { flexDirection: "row", alignItems: "center", gap: 4, paddingStart: 12, borderRadius: 999, height: 40 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  divider: { height: StyleSheet.hairlineWidth, marginStart: 12 },
  flex: { flex: 1, minWidth: 0 },
})
