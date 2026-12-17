// Permissions and model, for New Bot and Bot settings: the web's `BotRunFields`.
import { Host, Picker } from "@expo/ui"
import { modelKey, noAutoProvider, projectDefaultMayLackAuto, RUNTIME_MODES } from "@nawah/client"
import type { ModelSelection, RuntimeMode } from "@nawah/contracts"
import { useEffect } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toastError } from "../../components/toast.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"

export const RunFields = (p: {
  connectorId: string
  runtimeMode: RuntimeMode
  model: ModelSelection | null
  onMode: (m: RuntimeMode) => void
  onModel: (m: ModelSelection | null) => void
}) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const models = store.models[p.connectorId]
  useEffect(() => {
    if (p.connectorId === "" || models) return
    session
      .call("connectors.models", { connectorId: p.connectorId as never })
      .then((list) => session.update((s) => ({ ...s, models: { ...s.models, [p.connectorId]: list } })), toastError)
  }, [session, p.connectorId, models])
  const picked = models?.find((x) => modelKey(x.selection) === modelKey(p.model))
  const noAuto = noAutoProvider(p.runtimeMode, picked)
  const maybeNoAuto = projectDefaultMayLackAuto(p.runtimeMode, p.model, models ?? [])
  return (
    <>
      <View style={s.field}>
        <Text style={[s.label, { color: c.ink }]}>{t("permissions.title")}</Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t("permissions.title")}
          style={[s.segments, { backgroundColor: c.surface2 }]}
        >
          {RUNTIME_MODES.map((mode) => {
            const on = mode === p.runtimeMode
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => p.onMode(mode)}
                style={[s.segment, on && { backgroundColor: c.bg }]}
              >
                <Text style={{ fontSize: 14, color: on ? c.ink : c.ink2, fontWeight: on ? "600" : "400" }}>
                  {t(`permissions.${mode}`)}
                </Text>
              </Pressable>
            )
          })}
        </View>
        <Text style={[s.hint, { color: c.muted }]}>{t(`permissions.${p.runtimeMode}.hint`)}</Text>
        {noAuto ? (
          <Text accessibilityRole="alert" style={[s.note, { backgroundColor: c.warnSoft, color: c.ink }]}>
            {t("permissions.noAuto", { provider: noAuto })}
          </Text>
        ) : maybeNoAuto ? (
          <Text accessibilityRole="alert" style={[s.note, { backgroundColor: c.warnSoft, color: c.ink }]}>
            {t("permissions.noAutoDefault")}
          </Text>
        ) : null}
      </View>
      <View style={s.field}>
        <Text style={[s.label, { color: c.ink }]}>{t("model.title")}</Text>
        <Host matchContents={{ vertical: true }}>
          <Picker
            selectedValue={modelKey(p.model)}
            onValueChange={(v) => p.onModel(models?.find((x) => modelKey(x.selection) === v)?.selection ?? null)}
            accessibilityLabel={t("model.title")}
          >
            <Picker.Item label={t("model.projectDefault")} value="" />
            {(models ?? []).map((x) => (
              <Picker.Item
                key={modelKey(x.selection)}
                label={`${x.label} · ${x.provider}`}
                value={modelKey(x.selection)}
              />
            ))}
          </Picker>
        </Host>
      </View>
    </>
  )
}

const s = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "500" },
  segments: { flexDirection: "row", flexWrap: "wrap", gap: 4, borderRadius: radius + 4, padding: 4 },
  segment: { flexBasis: "48%", flexGrow: 1, alignItems: "center", borderRadius: radius, paddingVertical: 8 },
  hint: { fontSize: 12 },
  note: { borderRadius: radius, padding: 10, fontSize: 12, overflow: "hidden" },
})
