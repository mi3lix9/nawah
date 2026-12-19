import { Host, Picker } from "@expo/ui"
import { DEFAULT_RUNTIME_MODE } from "@nawah/client"
import type { ModelSelection, ReplyIn, RuntimeMode } from "@nawah/contracts"
import { router, useLocalSearchParams } from "expo-router"
import { type ReactNode, useEffect, useState } from "react"
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { Button, Field } from "../../components/ui.tsx"
import { RunFields } from "../../features/bot/run-fields.tsx"
import { AccessTab, ActivityTab, type BotTab, BotTabs, RecipeTab } from "../../features/bot/access.tsx"
import { MemberAvatar, PhotoButtons } from "../../features/photo/photo.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** The web's "Bot settings" sheet (`features/group/sheets.ts`): name, reply in, permissions, model, Always allowed rules, delete. */
export default function BotSettings() {
  const { botId } = useLocalSearchParams<{ botId: string }>()
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const bot = store.bots.find((b) => b.bot.id === botId)?.bot
  const [name, setName] = useState(bot?.displayName ?? "")
  const [replyIn, setReplyIn] = useState<ReplyIn>(bot?.replyIn ?? "mention")
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>(bot?.runtimeMode ?? DEFAULT_RUNTIME_MODE)
  const [model, setModel] = useState<ModelSelection | null>(bot?.model ?? null)
  const [tab, setTab] = useState<BotTab>("general")
  const rules = store.rules[botId] ?? []

  const loadRules = () =>
    session
      .call("approvals.rules", { botId: botId as never })
      .then((r) => session.update((s) => ({ ...s, rules: { ...s.rules, [botId]: r } })), toastError)
  useEffect(() => void loadRules(), [botId]) // eslint-disable-line react-hooks/exhaustive-deps

  const reloadBots = () =>
    session.call("bots.list", {}).then((bots) => session.update((s) => ({ ...s, bots })), toastError)

  const save = () => {
    if (name.trim() === "") return
    void session
      .call("bots.update", {
        botId: botId as never,
        displayName: name.trim(),
        replyIn,
        runtimeMode,
        model,
      })
      .then(() => (toast(t("botSettings.saved")), reloadBots(), router.back()), toastError)
  }
  const remove = () =>
    Alert.alert(
      t("botSettings.deleteTitle", { name: bot?.displayName ?? t("botSettings.thisBot") }),
      t("botSettings.deleteBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("botSettings.delete"),
          style: "destructive",
          onPress: () =>
            void session
              .call("bots.delete", { botId: botId as never })
              .then(() => (toast(t("botSettings.deleted")), reloadBots(), router.back()), toastError),
        },
      ],
    )

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
        {t("title.botSettings")}
      </Text>
      <BotTabs botId={botId} value={tab} change={setTab} />
      {bot && tab === "recipe" ? <RecipeTab bot={bot} /> : null}
      {bot && tab === "access" ? <AccessTab bot={bot} /> : null}
      {bot && tab === "activity" ? <ActivityTab bot={bot} /> : null}
      {tab !== "general" && bot ? null : (
        <General>
          {bot ? (
            <View style={s.photo}>
              <MemberAvatar member={bot} name={bot.displayName} color="#4f46e5" bot size={96} />
              <PhotoButtons
                has={bot.photoUpdatedAt !== null}
                save={(photo) => session.call("bots.setPhoto", { botId: bot.id, photo })}
                onSaved={(next) =>
                  session.update((s) => ({
                    ...s,
                    bots: s.bots.map((b) => (b.bot.id === next.id ? { ...b, bot: next } : b)),
                  }))
                }
              />
            </View>
          ) : null}
          <Field label={t("new.name")} value={name} onChangeText={setName} maxLength={60} />
          <View style={s.field}>
            <Text style={[s.label, { color: c.ink }]}>{t("new.replyWhen")}</Text>
            <Host matchContents={{ vertical: true }}>
              <Picker
                selectedValue={replyIn}
                onValueChange={(v) => setReplyIn(v as ReplyIn)}
                accessibilityLabel={t("new.replyWhen")}
              >
                <Picker.Item label={t("new.replyMention")} value="mention" />
                <Picker.Item label={t("new.replyMentionOrReply")} value="mention-or-reply" />
              </Picker>
            </Host>
          </View>
          {bot ? (
            <RunFields
              connectorId={bot.connectorId}
              runtimeMode={runtimeMode}
              model={model}
              onMode={setRuntimeMode}
              onModel={setModel}
            />
          ) : null}
          <Button label={t("common.save")} onPress={save} disabled={name.trim() === ""} />

          <View accessibilityLabel={t("approval.alwaysAllowed")} style={s.section}>
            <Text style={[s.h3, { color: c.ink }]}>{t("approval.alwaysAllowed")}</Text>
            <Text style={[s.small, { color: c.muted }]}>{t("botSettings.alwaysHint")}</Text>
            {rules.length === 0 ? (
              <Text style={[s.body, { color: c.muted }]}>{t("botSettings.nothing")}</Text>
            ) : (
              rules.map((r, i) => (
                <View
                  key={r.id}
                  style={[s.rule, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule }]}
                >
                  <Text style={[s.mono, s.tool, { backgroundColor: c.surface2, color: c.ink }]}>{r.tool}</Text>
                  <Text numberOfLines={1} style={[s.mono, s.flex, { color: c.ink }]}>
                    {r.pattern ?? t("botSettings.any")}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("botSettings.removeRule", { tool: r.tool, pattern: r.pattern ?? "" })}
                    onPress={() =>
                      void session.call("approvals.removeRule", { ruleId: r.id }).then(() => loadRules(), toastError)
                    }
                    style={[s.remove, { backgroundColor: c.dangerSoft }]}
                  >
                    <Text style={{ color: c.danger, fontSize: 12, fontWeight: "600" }}>{t("common.remove")}</Text>
                  </Pressable>
                </View>
              ))
            )}
          </View>
          <Button label={t("botSettings.delete")} kind="danger" onPress={remove} />
        </General>
      )}
    </ScrollView>
  )
}

/** The General tab: the page's own fields, spaced like the page. */
const General = ({ children }: { children: ReactNode }) => <View style={s.page0}>{children}</View>

const s = StyleSheet.create({
  page0: { gap: 16 },
  page: { gap: 16, padding: 20, paddingBottom: 40 },
  title: { fontSize: 20, fontWeight: "700" },
  photo: { alignItems: "center", gap: 8 },
  field: { gap: 4 },
  label: { fontSize: 14, fontWeight: "500" },
  section: { gap: 6 },
  h3: { fontSize: 14, fontWeight: "600" },
  small: { fontSize: 12 },
  body: { fontSize: 14 },
  rule: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 },
  mono: { fontFamily: "monospace", fontSize: 12, writingDirection: "ltr" },
  tool: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: "hidden" },
  flex: { flex: 1 },
  remove: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
})
