import { botDot } from "@nawah/client"
import { router, useLocalSearchParams } from "expo-router"
import { StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Button } from "../../../components/ui.tsx"
import { MemberAvatar } from "../../../features/photo/photo.tsx"
import { Sheet } from "../../../features/group/sheet.tsx"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"

/** The web's Add Bot sheet: my Bots, each Add or Already here. */
export default function AddBot() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const { id } = useLocalSearchParams<{ id: string }>()
  const members = new Set(store.groups[id]?.members.map((m) => m.memberId as string) ?? [])
  return (
    <Sheet title={t("group.addBot")}>
      {store.bots.length === 0 ? (
        <Text style={{ color: c.muted, fontSize: 14 }}>{t("addBot.none")}</Text>
      ) : (
        store.bots.map((b) => (
          <View key={b.bot.id} style={s.row}>
            <MemberAvatar
              member={b.bot}
              name={b.bot.displayName}
              color="#4f46e5"
              bot
              size={36}
              dot={botDot(store, b)}
            />
            <Text style={[s.name, { color: c.ink }]}>{b.bot.displayName}</Text>
            {members.has(b.bot.id) ? (
              <Text style={{ color: c.muted, fontSize: 14 }}>{t("addBot.here")}</Text>
            ) : (
              <Button
                label={t("common.add")}
                onPress={() =>
                  session.call("groups.addBot", { groupId: id as never, botId: b.bot.id }).then(
                    () => (toast(t("addBot.joined", { name: b.bot.displayName })), router.back()),
                    (e: Error) => toast(e.message),
                  )
                }
              />
            )}
          </View>
        ))
      )}
    </Sheet>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  name: { flex: 1, fontSize: 15, fontWeight: "500" },
})
