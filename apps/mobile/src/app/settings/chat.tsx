import { themeName } from "@nawah/client"
import { customTheme, encodeTheme, type NawahTheme, parseTheme, PRESETS } from "@nawah/ui/theme"
import * as Clipboard from "expo-clipboard"
import { LinearGradient } from "expo-linear-gradient"
import { Option } from "effect"
import { useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from "react-native"
import Animated, { useAnimatedStyle, withSpring, withTiming } from "react-native-reanimated"
import { tick } from "../../components/feel.ts"
import { Segmented } from "../../components/segmented.tsx"
import { toast } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { Group, Inset, Page, Row } from "../../features/settings/ui.tsx"
import { Doodles } from "../../components/wallpaper.tsx"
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

  const c = useColors()
  // The web's order (`apps/web/src/features/settings/theme.ts`): the big live chat, Themes, Light or dark, Custom.
  return (
    <Page>
      <View style={[s.card, s.previewCard, { backgroundColor: c.bg, borderColor: c.rule }]}>
        <MiniChat theme={theme} big />
      </View>

      <Group title={t("chat.themes")} bare>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("me.theme")} style={s.grid}>
          {PRESETS.map((p) => (
            <Preset key={p.name} theme={p} on={encodeTheme(p) === current} onPress={() => (tick(), choose(p))} />
          ))}
        </View>
      </Group>

      <Group title={t("chat.lightOrDark")} note={t("chat.lightDarkHint")} bare>
        <Segmented
          role="radiogroup"
          label={t("chat.lightOrDark")}
          value={mode}
          options={MODES.map(([m, label]) => ({ value: m, label: t(label) }))}
          onChange={setThemePref}
        />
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

/** One theme: its chat in miniature over its name; the chosen one wears the accent outline and a check. */
const Preset = ({ theme, on, onPress }: { theme: NawahTheme; on: boolean; onPress: () => void }) => {
  const c = useColors()
  const ring = useAnimatedStyle(
    () => ({
      opacity: withTiming(on ? 1 : 0, { duration: 160 }),
      transform: [{ scale: withSpring(on ? 1 : 0.96, { damping: 16, stiffness: 240 }) }],
    }),
    [on],
  )
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={themeName(theme.name)}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={({ pressed }) => [s.preset, pressed && { backgroundColor: c.hover }]}
    >
      <Animated.View pointerEvents="none" style={[s.ring, { borderColor: c.accent }, ring]} />
      <MiniChat theme={theme} />
      <View style={s.presetName}>
        {on ? <Icon name="check" size={12} color={c.accent} /> : null}
        <Text numberOfLines={1} style={[s.tiny, on ? { color: c.accent, fontWeight: "600" } : { color: c.ink }]}>
          {themeName(theme.name)}
        </Text>
      </View>
    </Pressable>
  )
}

/** The web's ThemePreview: the theme's wallpaper, a bubble from someone, one of mine. */
const MiniChat = ({ theme, big }: { theme: NawahTheme; big?: boolean }) => {
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  const { colors: c, bubble, wallpaper, pattern } = lookFor(theme, scheme)
  const text = big ? s.small : s.micro
  const mine = (
    <Text style={[text, { color: c.bubbleMeInk }]}>{big ? t("chat.previewAnswer") : t("chat.previewHello")}</Text>
  )
  return (
    <View style={[s.mini, big ? s.miniBig : { borderColor: c.rule }, { backgroundColor: c.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      {pattern ? <Doodles tile={pattern} size={big ? 288 : 144} /> : null}
      <View style={[s.bubble, s.other, { backgroundColor: c.surface2 }]}>
        <Text style={[text, { color: c.ink }]}>{big ? t("chat.previewAsk") : t("chat.previewHi")}</Text>
      </View>
      {bubble ? (
        <LinearGradient {...bubble} style={[s.bubble, s.me]}>
          {mine}
        </LinearGradient>
      ) : (
        <View style={[s.bubble, s.me, { backgroundColor: c.bubbleMe }]}>{mine}</View>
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
      // The pattern is kept as it is.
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
  small: { fontSize: 14, lineHeight: 19 },
  micro: { fontSize: 11, lineHeight: 15 },
  tiny: { fontSize: 12 },
  label: { fontSize: 14, fontWeight: "600" },
  card: { borderRadius: radius + 4, borderWidth: 1, boxShadow: "0 1px 2px rgba(0,0,0,0.05)" },
  previewCard: { padding: 6 },
  // grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2: three across a phone.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4, paddingBottom: 8 },
  preset: { flexGrow: 1, flexBasis: 104, maxWidth: "33%", gap: 6, borderRadius: radius, padding: 4 },
  presetName: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 },
  ring: { ...StyleSheet.absoluteFill, borderWidth: 2, borderRadius: radius },
  // h-24 rounded-xl border p-2.5 gap-1.5; big: h-48 rounded-lg p-4
  mini: {
    height: 96,
    borderRadius: radius + 4,
    borderWidth: 1,
    overflow: "hidden",
    padding: 10,
    gap: 6,
    justifyContent: "flex-end",
  },
  miniBig: { height: 192, borderRadius: radius, borderWidth: 0, padding: 16 },
  // max-w-[75%] rounded-xl px-2.5 py-1, the tail corner rounded-md
  bubble: { maxWidth: "75%", borderRadius: radius + 4, paddingHorizontal: 10, paddingVertical: 4 },
  other: { alignSelf: "flex-start", borderTopStartRadius: radius - 2 },
  me: { alignSelf: "flex-end", borderTopEndRadius: radius - 2 },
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
