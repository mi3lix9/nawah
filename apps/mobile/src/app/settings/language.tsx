import type { LocalePref } from "@nawah/ui/i18n"
import { useEffect, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { Group, Inset, Page } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { loadLocalePref, setLocalePref } from "../../locale.ts"
import { radius, useColors } from "../../theme.ts"

/** Language: saved on this phone; a new choice restarts the app in that language and direction. */
export default function LanguagePage() {
  const c = useColors()
  const [language, setLanguage] = useState<LocalePref>("system")
  useEffect(() => void loadLocalePref().then(setLanguage), [])
  const options: ReadonlyArray<readonly [LocalePref, string]> = [
    ["system", t("me.system")],
    // Each language in its own words, so anyone can find theirs.
    ["en", "English"],
    ["ar", "العربية"],
  ]
  return (
    <Page>
      <Group>
        <Inset>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("me.language")} style={s.row}>
            {options.map(([v, label]) => (
              <Pressable
                key={v}
                accessibilityRole="radio"
                accessibilityState={{ checked: language === v }}
                onPress={() => v !== language && (setLanguage(v), void setLocalePref(v))}
                style={[
                  s.choice,
                  { borderColor: language === v ? c.accent : c.rule },
                  language === v && { backgroundColor: c.accentSoft },
                ]}
              >
                <Text style={[s.small, { color: c.ink, fontWeight: language === v ? "600" : "400" }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </Inset>
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: radius, borderWidth: 1 },
  small: { fontSize: 14 },
})
