import { botDot, presenceOf } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Avatar, BotBadge } from "../../../components/ui.tsx"
import { Sheet } from "../../../features/group/sheet.tsx"
import { useColors } from "../../../theme.ts"

/** The web's Members sheet: people with presence, then Bots. */
export default function Members() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const { id } = useLocalSearchParams<{ id: string }>()
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  useEffect(() => {
    session.call("groups.members", { groupId: id as never }).then(setMembers, (e: Error) => toast(e.message))
  }, [session, id])
  return (
    <Sheet title="Members">
      {!members ? (
        <Text style={{ color: c.muted, fontSize: 14 }}>Loading…</Text>
      ) : (
        <>
          {members.people.map((p) => (
            <View key={p.person.id} style={s.row}>
              <Avatar name={p.person.displayName} color={p.person.avatarColor} size={36} dot={presenceOf(store, p)} />
              <Text style={[s.name, { color: c.ink }]}>{p.person.displayName}</Text>
              <Text style={{ color: c.muted, fontSize: 14 }}>@{p.person.handle}</Text>
            </View>
          ))}
          {members.bots.map((b) => (
            <View key={b.bot.id} style={s.row}>
              <Avatar name={b.bot.displayName} color="#4f46e5" bot size={36} dot={botDot(store, b)} />
              <Text style={[s.name, { color: c.ink }]}>{b.bot.displayName}</Text>
              <BotBadge />
            </View>
          ))}
        </>
      )}
    </Sheet>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  name: { fontSize: 15, fontWeight: "500" },
})
