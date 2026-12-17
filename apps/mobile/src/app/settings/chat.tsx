import { encodeTheme, type NawahTheme, parseTheme, PRESETS } from "@nawah/ui/theme"
import * as Clipboard from "expo-clipboard"
import { LinearGradient } from "expo-linear-gradient"
import { Option } from "effect"
import { useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from "react-native"
import { toast } from "../../components/toast.tsx"
import { Icon } from "../../components/ui.tsx"
import { Group, Inset, Page, Row } from "../../features/settings/ui.tsx"
import { lookFor } from "../../palette.ts"
import { radius, setTheme, setThemePref, useColors, useThemeSettings } from "../../theme.ts"

const MODES = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["system", "System"],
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
  const c = useColors()
  const { mode, theme } = useThemeSettings()
  // Bumped when a preset or a paste replaces the theme, so the custom fields start over from it.
  const [draftKey, setDraftKey] = useState(0)
  const choose = (t: NawahTheme) => (setTheme(t), setDraftKey((k) => k + 1))
  const current = encodeTheme(theme)

  const copy = async () => {
    await Clipboard.setStringAsync(current)
    toast("Theme JSON copied")
  }
  const paste = async () => {
    const text = await Clipboard.getStringAsync().catch(() => "")
    Option.match(parseTheme(text), {
      onNone: () => toast("That isn't a Nawah theme."),
      onSome: (t) => (choose(t), toast(`Theme “${t.name}” applied`)),
    })
  }

  return (
    <Page>
      <Group title="Mode">
        <Inset>
          <View accessibilityRole="radiogroup" accessibilityLabel="Mode" style={s.row}>
            {MODES.map(([m, label]) => (
              <Pressable
                key={m}
                accessibilityRole="radio"
                accessibilityState={{ checked: mode === m }}
                onPress={() => setThemePref(m)}
                style={[
                  s.mode,
                  { borderColor: mode === m ? c.accent : c.rule },
                  mode === m && { backgroundColor: c.accentSoft },
                ]}
              >
                <Text style={[s.small, { color: c.ink, fontWeight: mode === m ? "600" : "400" }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </Inset>
      </Group>

      <Group title="Theme">
        <Inset>
          <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={s.grid}>
            {PRESETS.map((p) => {
              const on = encodeTheme(p) === current
              return (
                <Pressable
                  key={p.name}
                  accessibilityRole="radio"
                  accessibilityLabel={p.name}
                  accessibilityState={{ checked: on }}
                  onPress={() => choose(p)}
                  style={s.preset}
                >
                  <View style={[s.frame, { borderColor: on ? c.accent : c.rule }]}>
                    <MiniChat theme={p} />
                  </View>
                  <Text numberOfLines={1} style={[s.tiny, { color: on ? c.accent : c.ink2, fontWeight: "600" }]}>
                    {p.name}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </Inset>
      </Group>

      <Group title="Custom">
        <Custom key={draftKey} theme={theme} />
      </Group>

      <Group title="Share" note="The same JSON works on the web: copy it there, paste it here.">
        <Row icon="copy" label="Copy theme JSON" chevron={false} onPress={() => void copy()} />
        <Row icon="file" label="Paste theme JSON" chevron={false} onPress={() => void paste()} />
      </Group>
    </Page>
  )
}

/** The chat in miniature: wallpaper, one incoming bubble and one of mine. */
const MiniChat = ({ theme, big }: { theme: NawahTheme; big?: boolean }) => {
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  const { colors: c, bubble, wallpaper } = lookFor(theme, scheme)
  const line = big ? s.lineBig : s.line
  return (
    <View style={[s.mini, big && s.miniBig, { backgroundColor: c.bg }]}>
      {wallpaper ? <LinearGradient {...wallpaper} style={StyleSheet.absoluteFill} /> : null}
      <View style={[s.bubbleOther, big && s.bubbleBig, { backgroundColor: c.surface2 }]}>
        {big ? (
          <Text style={[s.small, { color: c.ink }]}>Lunch at 1?</Text>
        ) : (
          <View style={[line, s.wOther, { backgroundColor: c.muted }]} />
        )}
      </View>
      {bubble ? (
        <LinearGradient {...bubble} style={[s.bubbleMe, big && s.bubbleBig]}>
          {big ? (
            <Text style={[s.small, { color: c.bubbleMeInk }]}>Sounds good 👍</Text>
          ) : (
            <View style={[line, s.wMe, { backgroundColor: c.bubbleMeInk }]} />
          )}
        </LinearGradient>
      ) : (
        <View style={[s.bubbleMe, big && s.bubbleBig, { backgroundColor: c.bubbleMe }]}>
          {big ? (
            <Text style={[s.small, { color: c.bubbleMeInk }]}>Sounds good 👍</Text>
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
      v: 1,
      name: "Custom",
      accent: next.accent.startsWith("#") ? next.accent : `#${next.accent}`,
      ...(b.length ? { bubble: b } : {}),
      ...(w.length ? { wallpaper: { colors: w, rotation: next.rotation } } : {}),
    }
    Option.match(parseTheme(JSON.stringify(candidate)), {
      onNone: () => setError("Use colors like #0f766e: 1 accent, up to 4 bubble and 4 wallpaper colors."),
      onSome: (t) => (setError(null), setTheme(t)),
    })
  }
  const all = { accent, bubble, wall, rotation }
  const field = [s.field, { borderColor: c.ruleStrong, backgroundColor: c.bg, color: c.ink }]

  return (
    <Inset>
      <MiniChat theme={theme} big />
      <Text style={[s.label, { color: c.ink }]}>Accent</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Accent" style={s.swatches}>
        {SWATCHES.map((hex) => (
          <Pressable
            key={hex}
            accessibilityRole="radio"
            accessibilityLabel={hex}
            accessibilityState={{ checked: accent === hex }}
            onPress={() => apply({ ...all, accent: hex })}
            style={[s.swatch, { backgroundColor: hex, borderColor: accent === hex ? c.ink : "transparent" }]}
          >
            {accent === hex ? <Icon name="check" size={14} color="#ffffff" /> : null}
          </Pressable>
        ))}
      </View>
      <TextInput
        accessibilityLabel="Accent hex"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#0f766e"
        placeholderTextColor={c.muted}
        value={accent}
        onChangeText={(v) => apply({ ...all, accent: v })}
        style={field}
      />
      <Text style={[s.label, { color: c.ink }]}>My bubbles (1–4 colors; empty: the accent)</Text>
      <TextInput
        accessibilityLabel="Bubble colors"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#0369a1, #4f46e5"
        placeholderTextColor={c.muted}
        value={bubble}
        onChangeText={(v) => apply({ ...all, bubble: v })}
        style={field}
      />
      <Text style={[s.label, { color: c.ink }]}>Wallpaper (1–4 colors; empty: none)</Text>
      <TextInput
        accessibilityLabel="Wallpaper colors"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="#e0f2fe, #e0e7ff"
        placeholderTextColor={c.muted}
        value={wall}
        onChangeText={(v) => apply({ ...all, wall: v })}
        style={field}
      />
      <View accessibilityRole="radiogroup" accessibilityLabel="Wallpaper angle" style={s.chips}>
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
  mode: { flex: 1, alignItems: "center", borderWidth: 1, borderRadius: radius, paddingVertical: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  preset: { width: "30%", flexGrow: 1, alignItems: "center", gap: 4 },
  frame: { alignSelf: "stretch", borderWidth: 2, borderRadius: 14, padding: 2 },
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
  field: { height: 42, borderWidth: 1, borderRadius: radius, paddingHorizontal: 12, fontSize: 15 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
})
