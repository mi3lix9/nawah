import type { ReactNode } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { router, usePathname } from "expo-router"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { isFullOnPhone } from "../../layout/sheets.ts"
import { useSizeClass } from "../../layout/useSizeClass.ts"
import { useColors } from "../../theme.ts"

/** The web's Sheet: a title, a close button and a body. Shown as a native form sheet. */
export const Sheet = ({ title, children }: { title: string; children: ReactNode }) => {
  const c = useColors()
  const top = useSafeAreaInsets().top
  // Full screen on a phone: clear the status bar, as a form sheet does by itself.
  const full = useSizeClass() === "phone" && isFullOnPhone(usePathname())
  return (
    <View style={[s.sheet, { backgroundColor: c.bg }]}>
      <View style={[s.header, { borderBottomColor: c.rule }, full && { paddingTop: top + 14 }]}>
        <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          hitSlop={8}
          onPress={() => router.back()}
        >
          <Icon name="close" size={20} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  )
}

/** A choice of a few options as chips, for the web's <select>s. */
export const Chips = <T extends string>(p: {
  label: string
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (v: T) => void
}) => {
  const c = useColors()
  return (
    <View style={s.field}>
      <Text style={[s.label, { color: c.ink }]}>{p.label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={p.label} style={s.chips}>
        {p.options.map(([v, words]) => {
          const on = v === p.value
          return (
            <Pressable
              key={v}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => p.onChange(v)}
              style={[s.chip, { borderColor: on ? c.accent : c.ruleStrong, backgroundColor: on ? c.accentSoft : c.bg }]}
            >
              <Text style={{ color: on ? c.ink : c.ink2, fontWeight: on ? "600" : "400", fontSize: 14 }}>{words}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  sheet: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 18, fontWeight: "600" },
  body: { padding: 20, gap: 12 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "500" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
})
