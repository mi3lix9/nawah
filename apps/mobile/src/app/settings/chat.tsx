import { themeName } from "@nawah/client"
import { customTheme, encodeTheme, type NawahTheme, parseTheme, PRESETS } from "@nawah/ui/theme"
import * as Clipboard from "expo-clipboard"
import { LinearGradient } from "expo-linear-gradient"
import { Option } from "effect"
import { useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View } from "react-native"
import Animated, { useAnimatedStyle, withSpring, withTiming } from "react-native-reanimated"
import { tick } from "../../components/feel.ts"
import { Segmented } from "../../components/segmented.tsx"
import { toast } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { Group, Inset, Page, Row } from "../../features/settings/ui.tsx"
import { lookFor } from "../../palette.ts"
import { t } from "../../i18n/index.ts"
import { radius, setTheme, setThemePref, useColors, useThemeSettings } from "../../theme.ts"

const MODES = [
  ["light", "me.light"],
  ["dark", "me.dark"],
  ["system", "me.system"],
] as const
const ROTATIONS = [0, 45, 90, 135, 180, 225, 270, 315] as const
const SWATCHES = [...new Set(PRESETS.map((p) => p.accent))]

/** "#a, #b" → ["#a", "#b"]; empty → []. */
const colorList = (s: string) =>
  s
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((x) => (x.startsWith("#") ? x : `#${x}`))

/** Chat: Light/Dark/System, theme presets, a custom theme, and the theme JSON the web uses too. */
export default function ChatPage() {
  const { mode, theme } = useThemeSettings()
  // Bumped when a preset or a paste replaces the theme, so the custom fields start over from it.
  const [draftKey, setDraftKey] = useState(0)
  const choose = (next: NawahTheme) => (setTheme(next), setDraftKey((k) => k + 1))
  const current = encodeTheme(theme)

  const copy = async () => {
    await Clipboard.setStringAsync(current)
    toast(t("chat.themeCopied"))
  }
  const paste = async () => {
    const text = await Clipboard.getStringAsync().catch(() => "")
    Option.match(parseTheme(text), {
      onNone: () => toast(t("chat.notATheme")),
      onSome: (next) => (choose(next), toast(t("chat.themeApplied", { name: themeName(next.name) }))),
    })
  }

  return (
    <Page>
      <Group title={t("chat.mode")}>
        <Inset>
          <Segmented
            role="radiogroup"
            label={t("chat.mode")}
            value={mode}
            options={MODES.map(([m, label]) => ({ value: m, label: t(label) }))}
            onChange={setThemePref}
          />
        </Inset>
      </Group>

      <Group title={t("me.theme")}>
        {/* Telegram's chat themes: a row of live chats in miniature; the chosen one wears the ring. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="radiogroup"
          accessibilityLabel={t("me.theme")}
          contentContainerStyle={s.presets}
        >
          {PRESETS.map((p) => (
            <Preset key={p.name} theme={p} on={encodeTheme(p) === current} onPress={() => (tick(), choose(p))} />
          ))}
        </ScrollView>
      </Group>

      <Group title={t("mySettings.custom")}>
        <Custom key={draftKey} theme={theme} />
      </Group>

      <Group title={t("chat.share")} note={t("chat.shareNote")}>
        <Row icon="copy" label={t("mySettings.copyTheme")} chevron={false} onPress={() => void copy()} />
        <Row icon="file" label={t("mySettings.pasteTheme")} chevron={false} onPress={() => void paste()} />
      </Group>
    </Page>
  )
}

/** One preset: its chat in miniature and its name; the ring springs in when it's the one in use. */
const Preset = ({ theme, on, onPress }: { theme: NawahTheme; on: boolean; onPress: () => void }) => {
  const c = useColors()
  const ring = useAnimatedStyle(
    () => ({
      opacity: withTiming(on ? 1 : 0, { duration: 160 }),
      transform: [{ scale: withSpring(on ? 1 : 0.92, { damping: 16, stiffness: 240 }) }],
    }),
    [on],
  )
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={themeName(theme.name)}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={({ pressed }) => [s.preset, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      <View style={s.tile}>
        <Animated.View pointerEvents="none" style={[s.ring, { borderColor: c.accent }, ring]} />
        <MiniChat theme={theme} tall />
      </View>
      <Text numberOfLines={1} style={[s.tiny, { color: on ? c.accent : c.ink2, fontWeight: "600" }]}>
        {themeName(theme.name)}
      </Text>
    </Pressable>
  )
}

/** The chat in miniature: wallpaper, one incoming bubble and one of mine. */
const MiniChat = ({ theme, big, tall }: { theme: NawahTheme; big?: boolean; tall?: boolean }) => {
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  const { colors: c, bubble, wallpaper } = lookFor(theme, scheme)
  const line = big ? s.lineBig : s.line
  return (
    <View style={[s.mini, big && s.miniBig, tall && s.miniTall, { backgroundColor: c.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      <View style={[s.bubbleOther, big && s.bubbleBig, { backgroundColor: c.surface2 }]}>
        {big ? (
          <Text style={[s.small, { color: c.ink }]}>{t("chat.previewAsk")}</Text>
        ) : (
          <View style={[line, s.wOther, { backgroundColor: c.muted }]} />
        )}
      </View>
      {bubble ? (
        <LinearGradient {...bubble} style={[s.bubbleMe, big && s.bubbleBig]}>
          {big ? (
            <Text style={[s.small, { color: c.bubbleMeInk }]}>{t("chat.previewAnswer")}</Text>
          ) : (
            <View style={[line, s.wMe, { backgroundColor: c.bubbleMeInk }]} />
          )}
        </LinearGradient>
      ) : (
        <View style={[s.bubbleMe, big && s.bubbleBig, { backgroundColor: c.bubbleMe }]}>
          {big ? (
            <Text style={[s.small, { color: c.bubbleMeInk }]}>{t("chat.previewAnswer")}</Text>
          ) : (
            <View style={[line, s.wMe, { backgroundColor: c.bubbleMeInk }]} />
          )}
        </View>
      )}
    </View>
  )
}

/** Accent, bubble colors and wallpaper; each valid change applies at once. */
const Custom = ({ theme }: { theme: NawahTheme }) => {
  const c = useColors()
  const [accent, setAccent] = useState(theme.accent)
  const [bubble, setBubble] = useState((theme.bubble ?? []).join(", "))
  const [wall, setWall] = useState((theme.wallpaper?.colors ?? []).join(", "))
  const [rotation, setRotation] = useState<(typeof ROTATIONS)[number]>(theme.wallpaper?.rotation ?? 0)
  const [error, setError] = useState<string | null>(null)

  const apply = (next: { accent: string; bubble: string; wall: string; rotation: (typeof ROTATIONS)[number] }) => {
    setAccent(next.accent)
    setBubble(next.bubble)
    setWall(next.wall)
    setRotation(next.rotation)
    const [b, w] = [colorList(next.bubble), colorList(next.wall)]
    const candidate = {
      v: 2,
      name: "Custom",
      accent: next.accent.startsWith("#") ? next.accent : `#${next.accent}`,
      ...(b.length ? { bubble: b } : {}),
      // The pattern is kept as it is (drawn on the web; the phone shows the fill for now).
      ...(w.length
        ? {
            wallpaper: {
              colors: w,
              rotation: next.rotation,
              ...(theme.wallpaper?.pattern && { pattern: theme.wallpaper.pattern }),
              ...(theme.wallpaper?.intensity !== undefined && { intensity: theme.wallpaper.intensity }),
            },
          }
        : {}),
    }
    Option.match(parseTheme(JSON.stringify(candidate)), {
      onNone: () => setError(t("chat.badColors")),
      onSome: (next) => (setError(null), setTheme(customTheme(theme, next))),
    })
  }
  const all = { accent, bubble, wall, rotation }
  const field = [s.field, { borderColor: c.ruleStrong, backgroundColor: c.bg, color: c.ink }]

  return (
    <Inset>
      <MiniChat theme={theme} big />
      <Text style={[s.label, { color: c.ink }]}>{t("mySettings.accent")}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("mySettings.accent")} style={s.swatches}>
        {SWATCHES.map((hex) => (
          <Pressable
            key={hex}
            accessibilityRole="radio"
            accessibilityLabel={hex}
            accessibilityState={{ checked: accent === hex }}
            onPress={() => (tick(), apply({ ...all, accent: hex }))}
            style={[s.swatch, { backgroundColor: hex, borderColor: accent === hex ? c.ink : "transparent" }]}
          >
            {accent === hex ? <Icon name="check" size={14} color="#ffffff" /> : null}
          </Pressable>
        ))}
      </View>
      <TextInput
        accessibilityLabel={t("chat.accentHex")}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#2a77c5"
        placeholderTextColor={c.muted}
        value={accent}
        onChangeText={(v) => apply({ ...all, accent: v })}
        style={field}
      />
      <Text style={[s.label, { color: c.ink }]}>{t("chat.bubblesLabel")}</Text>
      <TextInput
        accessibilityLabel={t("chat.bubbleColors")}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#0369a1, #4f46e5"
        placeholderTextColor={c.muted}
        value={bubble}
        onChangeText={(v) => apply({ ...all, bubble: v })}
        style={field}
      />
      <Text style={[s.label, { color: c.ink }]}>{t("chat.wallpaperLabel")}</Text>
      <TextInput
        accessibilityLabel={t("chat.wallpaperColors")}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#e0f2fe, #e0e7ff"
        placeholderTextColor={c.muted}
        value={wall}
        onChangeText={(v) => apply({ ...all, wall: v })}
        style={field}
      />
      <View accessibilityRole="radiogroup" accessibilityLabel={t("chat.wallpaperAngle")} style={s.chips}>
        {ROTATIONS.map((r) => (
          <Pressable
            key={r}
            accessibilityRole="radio"
            accessibilityState={{ checked: rotation === r }}
            onPress={() => apply({ ...all, rotation: r })}
            style={[
              s.chip,
              { borderColor: rotation === r ? c.accent : c.rule },
              rotation === r && { backgroundColor: c.accentSoft },
            ]}
          >
            <Text style={[s.tiny, { color: c.ink }]}>{r}°</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={[s.tiny, { color: c.danger }]}>{error}</Text> : null}
    </Inset>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  small: { fontSize: 14 },
  tiny: { fontSize: 12 },
  label: { fontSize: 14, fontWeight: "500" },
  presets: { gap: 12, padding: 14 },
  preset: { width: 92, alignItems: "center", gap: 6 },
  tile: { padding: 4 },
  ring: { ...StyleSheet.absoluteFill, borderWidth: 2.5, borderRadius: 16 },
  miniTall: { width: 84, height: 120, borderRadius: 12, justifyContent: "flex-end", paddingBottom: 12 },
  mini: { height: 74, borderRadius: 10, overflow: "hidden", padding: 8, gap: 6, justifyContent: "center" },
  miniBig: { height: 120, padding: 14, gap: 8 },
  bubbleOther: { alignSelf: "flex-start", borderRadius: 9, paddingHorizontal: 7, paddingVertical: 6, width: "62%" },
  bubbleMe: { alignSelf: "flex-end", borderRadius: 9, paddingHorizontal: 7, paddingVertical: 6, width: "62%" },
  bubbleBig: { width: "auto", borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 },
  line: { height: 4, borderRadius: 2, opacity: 0.7 },
  lineBig: { height: 6, borderRadius: 3 },
  wOther: { width: "80%" },
  wMe: { width: "90%" },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  field: {
    height: 42,
    borderWidth: 1,
    borderRadius: radius,
    paddingHorizontal: 12,
    fontSize: 15,
    writingDirection: "ltr",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
})
