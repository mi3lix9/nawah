// The composer's emoji panel, WhatsApp-style: it takes the keyboard's place under the input, at its height.
import AsyncStorage from "@react-native-async-storage/async-storage"
import { insertAt, parseRecent, pushRecent, searchEmoji } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { BackHandler, FlatList, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { deleteBack, HEADER_H, panelRows, panelSections, type PanelRow, ROW_H, resultRows, rowLayout } from "./emoji.ts"
import type { useFormatting } from "./markdown-input.tsx"

const RECENT_KEY = "nawah.emoji.recent"
let recentCache: ReadonlyArray<string> = []
const recentLoaded = AsyncStorage.getItem(RECENT_KEY)
  .catch(() => null)
  .then((raw) => (recentCache = parseRecent(raw)))

const SHOW = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow"
const HIDE = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide"

/**
 * The panel's state. It opens once the keyboard has gone, and closes when the keyboard comes back, so the
 * input stays put. Typing in its search keeps it open (short, above the keyboard). Back closes it.
 */
export const useEmojiPanel = (
  text: string,
  setText: (v: string) => void,
  formatting: ReturnType<typeof useFormatting>,
) => {
  const [open, setOpen] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const [height, setHeight] = useState(300)
  const searching = useRef(false)
  const pending = useRef(false)
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    const show = Keyboard.addListener(SHOW, (e) => {
      clearTimeout(fallback.current)
      setKeyboard(true)
      if (searching.current) return
      setHeight(e.endCoordinates.height)
      setOpen(false)
    })
    const hide = Keyboard.addListener(HIDE, () => {
      setKeyboard(false)
      if (!pending.current) return
      pending.current = false
      setOpen(true)
    })
    return () => (show.remove(), hide.remove(), clearTimeout(fallback.current))
  }, [])
  useEffect(() => {
    if (!open) return
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (setOpen(false), true))
    return () => sub.remove()
  }, [open])

  const toggle = () => {
    clearTimeout(fallback.current)
    if (open) {
      const { start, end } = formatting.sel
      formatting.input.current?.focus()
      requestAnimationFrame(() => formatting.input.current?.setSelection(start, end))
      // No soft keyboard (a hardware one): close anyway.
      fallback.current = setTimeout(() => setOpen(false), 500)
    } else if (keyboard) {
      pending.current = true
      Keyboard.dismiss()
    } else setOpen(true)
  }
  const edit = (r: { text: string; sel: { start: number; end: number } }) => (setText(r.text), formatting.setSel(r.sel))
  return {
    open,
    /** The keyboard or the panel covers the gesture bar. */
    covered: open || keyboard,
    toggle,
    panel: {
      height,
      compact: keyboard,
      searching,
      onEmoji: (char: string) => edit(insertAt(text, formatting.sel, char)),
      onDelete: () => edit(deleteBack(text, formatting.sel)),
    },
  }
}

export const EmojiToggle = ({ open, onPress }: { open: boolean; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={open ? t("emoji.keyboard") : t("me.emoji")}
      hitSlop={6}
      onPress={onPress}
      style={s.toggle}
    >
      <Icon name={open ? "keyboard" : "emoji"} size={20} color={c.muted} />
    </Pressable>
  )
}

export const EmojiPanel = (p: ReturnType<typeof useEmojiPanel>["panel"] & { bottom: number }) => {
  const c = useColors()
  const [recent, setRecent] = useState(recentCache)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState<string | null>(null)
  const list = useRef<FlatList<PanelRow>>(null)
  useEffect(() => void recentLoaded.then(setRecent), [])

  const sections = panelSections(recent)
  const { rows, offsets } = panelRows(sections)
  const found = query.trim() === "" ? null : resultRows(searchEmoji(query))
  const shown = found ?? rows
  const current = active ?? sections[0]?.id

  const pick = (char: string) => {
    p.onEmoji(char)
    recentCache = pushRecent(recentCache, char)
    void AsyncStorage.setItem(RECENT_KEY, JSON.stringify(recentCache)).catch(() => {})
    // The grid keeps its order while open; Recent catches up next time.
    if (recent.length === 0) setRecent(recentCache)
  }
  const onScroll = (y: number) => {
    const at = sections.findLast((x) => offsets[x.id]! <= y + 1)?.id ?? null
    if (at !== current) setActive(at)
  }

  return (
    <View
      style={[
        s.panel,
        { borderColor: c.rule, backgroundColor: c.surface },
        p.compact ? null : { height: p.height, paddingBottom: p.bottom },
      ]}
    >
      <View style={s.searchRow}>
        <View style={[s.search, { backgroundColor: c.bg, borderColor: c.rule }]}>
          <Icon name="search" size={15} color={c.muted} />
          <TextInput
            value={query}
            // The grid comes back at its top after a search.
            onChangeText={(q) => (setQuery(q), setActive(null))}
            placeholder={t("emoji.search")}
            accessibilityLabel={t("emoji.search")}
            placeholderTextColor={c.muted}
            onFocus={() => (p.searching.current = true)}
            onBlur={() => (p.searching.current = false)}
            style={[s.searchInput, { color: c.ink }]}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("emoji.backspace")}
          hitSlop={6}
          onPress={p.onDelete}
          style={s.key}
        >
          <Icon name="backspace" size={20} color={c.ink2} />
        </Pressable>
      </View>
      {found ? null : (
        <View accessibilityRole="tablist" style={[s.tabs, { borderColor: c.rule }]}>
          {sections.map((x) => (
            <Pressable
              key={x.id}
              accessibilityRole="tab"
              accessibilityLabel={x.label}
              accessibilityState={{ selected: x.id === current }}
              onPress={() => {
                setActive(x.id)
                list.current?.scrollToOffset({ offset: offsets[x.id]!, animated: false })
              }}
              style={[s.tab, x.id === current && { borderColor: c.accent }]}
            >
              {x.icon ? (
                <Text style={[s.tabIcon, x.id !== current && { opacity: 0.55 }]}>{x.icon}</Text>
              ) : (
                <Icon name="clock" size={18} color={x.id === current ? c.accent : c.muted} />
              )}
            </Pressable>
          ))}
        </View>
      )}
      {found?.length === 0 ? (
        <Text style={[s.none, { color: c.muted }]}>{t("emoji.none")}</Text>
      ) : (
        <FlatList
          ref={list}
          data={shown}
          keyExtractor={(r) => r.key}
          getItemLayout={(_, i) => rowLayout(shown, i)}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={14}
          onScroll={found ? undefined : (e) => onScroll(e.nativeEvent.contentOffset.y)}
          scrollEventThrottle={64}
          style={p.compact ? { height: ROW_H } : s.flex}
          renderItem={({ item }) =>
            item.kind === "header" ? (
              <Text style={[s.header, { color: c.muted }]}>{item.label}</Text>
            ) : (
              <View style={s.row}>
                {item.chars.map((ch, i) => (
                  <Pressable
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={ch}
                    onPress={() => pick(ch)}
                    style={({ pressed }) => [s.cell, pressed && { backgroundColor: c.hover }]}
                  >
                    <Text style={s.emoji}>{ch}</Text>
                  </Pressable>
                ))}
              </View>
            )
          }
        />
      )}
    </View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  toggle: { width: 30, height: 36, alignItems: "center", justifyContent: "center" },
  panel: { marginTop: 8, marginHorizontal: -12, borderTopWidth: StyleSheet.hairlineWidth },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingTop: 8 },
  search: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  key: { width: 40, height: 36, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, marginTop: 4 },
  tab: {
    flex: 1,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderColor: "transparent",
  },
  tabIcon: { fontSize: 20 },
  header: { height: HEADER_H, paddingHorizontal: 14, paddingTop: 10, fontSize: 12, fontWeight: "600" },
  row: { flexDirection: "row", height: ROW_H, paddingHorizontal: 4 },
  cell: { width: "12.5%", height: ROW_H, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 28, lineHeight: 34 },
  none: { padding: 24, textAlign: "center", fontSize: 14 },
})
