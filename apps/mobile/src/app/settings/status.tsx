import { type ClearAfter, clearAfterWords, customStatus, timeLabel } from "@nawah/client"
import { dotLabel } from "@nawah/ui/names"
import { useState } from "react"
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { tick } from "../../components/feel.ts"
import { toast, toastError } from "../../components/toast.tsx"
import { StatusDot } from "../../components/ui.tsx"
import { Group, Inset, Page } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"

const EMOJI = ["🗓️", "🍽️", "🤒", "🌴", "🎧", "🚀"]

/** Status: presence, Do not disturb, and a custom status that clears itself. */
export default function StatusPage() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const [form, setForm] = useState({ emoji: "", text: "", clearAfter: "never" as ClearAfter })
  const me = store.me
  if (!me) return <Page>{null}</Page>
  const status = store.presence[me.person.id] ?? me.status
  const presence = status.dnd ? "dnd" : status.presence
  const setStatus = (a: { emoji: string; text: string; clearAfter: ClearAfter; dnd: boolean; clear: boolean }) =>
    session.call("me.setStatus", { custom: customStatus(a, Date.now()), dnd: a.dnd }).then((saved) => {
      session.update((s) => (s.me ? { ...s, me: { ...s.me, status: saved } } : s))
      setForm({ emoji: "", text: "", clearAfter: "never" })
      toast(t("me.statusUpdated"))
    }, toastError)
  const field = [s.field, { borderColor: c.ruleStrong, backgroundColor: c.bg, color: c.ink }]

  return (
    <Page>
      <Group title={t("status.now")}>
        <Inset>
          <View style={s.statusTop}>
            <View style={[s.chip, { backgroundColor: c.surface2 }]}>
              <StatusDot dot={presence} />
              <Text style={[s.small, { color: c.ink }]}>
                {status.dnd ? t("presence.dnd") : t("me.automatic", { presence: dotLabel(status.presence) })}
              </Text>
            </View>
            <View style={s.dnd}>
              <Text style={[s.small, { color: c.ink }]}>{t("presence.dnd")}</Text>
              <Switch
                accessibilityLabel={t("presence.dnd")}
                value={status.dnd}
                trackColor={{ true: c.accent, false: c.ruleStrong }}
                ios_backgroundColor={c.ruleStrong}
                onValueChange={(dnd) => (
                  tick(),
                  setStatus({
                    emoji: status.custom?.emoji ?? "",
                    text: status.custom?.text ?? "",
                    clearAfter: "never",
                    dnd,
                    clear: !status.custom,
                  })
                )}
              />
            </View>
          </View>
          {status.custom ? (
            <View style={[s.current, { backgroundColor: c.surface }]}>
              <Text style={[s.small, { color: c.ink }]}>
                {`${status.custom.emoji ?? ""} ${status.custom.text ?? ""}`.trim()}
              </Text>
              {status.custom.until ? (
                <Text style={[s.tiny, { color: c.muted }]}>
                  {t("me.clearsAt", { time: timeLabel(status.custom.until) })}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                style={s.clear}
                onPress={() => setStatus({ emoji: "", text: "", clearAfter: "never", dnd: status.dnd, clear: true })}
              >
                <Text style={[s.tiny, { color: c.ink2 }]}>{t("me.clear")}</Text>
              </Pressable>
            </View>
          ) : null}
        </Inset>
      </Group>

      <Group title={t("status.custom")}>
        <Inset>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("me.emoji")} style={s.emojis}>
            {EMOJI.map((e) => (
              <Pressable
                key={e}
                accessibilityRole="button"
                accessibilityLabel={t("me.emojiNamed", { emoji: e })}
                accessibilityState={{ selected: form.emoji === e }}
                onPress={() => setForm({ ...form, emoji: form.emoji === e ? "" : e })}
                style={[s.emoji, form.emoji === e && { backgroundColor: c.selected }]}
              >
                <Text style={s.emojiText}>{e}</Text>
              </Pressable>
            ))}
          </View>
          <View style={s.row}>
            <TextInput
              accessibilityLabel={t("me.statusEmoji")}
              placeholder="🙂"
              maxLength={4}
              value={form.emoji}
              onChangeText={(emoji) => setForm({ ...form, emoji })}
              placeholderTextColor={c.muted}
              style={[field, s.emojiField]}
            />
            <TextInput
              accessibilityLabel={t("me.statusText")}
              placeholder={t("me.statusPlaceholder")}
              maxLength={100}
              value={form.text}
              onChangeText={(text) => setForm({ ...form, text })}
              placeholderTextColor={c.muted}
              style={[field, s.flex]}
            />
          </View>
          <Text style={[s.small, { color: c.ink2 }]}>{t("me.clearAfter")}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("me.clearAfter")} style={s.chips}>
            {clearAfterWords().map(([k, w]) => (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityState={{ checked: form.clearAfter === k }}
                onPress={() => setForm({ ...form, clearAfter: k })}
                style={[
                  s.choice,
                  { borderColor: form.clearAfter === k ? c.accent : c.rule },
                  form.clearAfter === k && { backgroundColor: c.accentSoft },
                ]}
              >
                <Text style={[s.small, { color: c.ink, fontWeight: form.clearAfter === k ? "600" : "400" }]}>{w}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={form.emoji === "" && form.text === ""}
            onPress={() => setStatus({ ...form, dnd: status.dnd, clear: false })}
            style={[s.primary, { backgroundColor: c.ink }, form.emoji === "" && form.text === "" && { opacity: 0.5 }]}
          >
            <Text style={[s.primaryText, { color: c.bg }]}>{t("me.setStatus")}</Text>
          </Pressable>
        </Inset>
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  small: { fontSize: 14 },
  tiny: { fontSize: 12 },
  statusTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  dnd: { marginStart: "auto", flexDirection: "row", alignItems: "center", gap: 8 },
  current: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  clear: { marginStart: "auto", paddingHorizontal: 8, paddingVertical: 4 },
  emojis: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  emoji: { width: 36, height: 36, borderRadius: radius, alignItems: "center", justifyContent: "center" },
  emojiText: { fontSize: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  field: { height: 40, borderWidth: 1, borderRadius: radius, paddingHorizontal: 12, fontSize: 15 },
  emojiField: { width: 64, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  choice: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  primary: { height: 40, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 4 },
  primaryText: { fontSize: 14, fontWeight: "600" },
})
