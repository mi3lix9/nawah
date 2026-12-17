import { forwardTargets } from "@nawah/client"
import { router } from "expo-router"
import { useEffect, useMemo, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import { toastError } from "../components/toast.tsx"
import { Icon } from "../components/ui.tsx"
import { useActions } from "../features/conversation/hooks.ts"
import { forwardRequest, newClientId, selectionStore } from "../features/conversation/local.ts"
import { Chips, Sheet } from "../features/group/sheet.tsx"
import { loadGroup } from "../features/group/useGroup.ts"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

/** Forward (SPEC decision 13): pick one of my Chats or Rooms; the copies land there and it opens. */
export default function Forward() {
  const c = useColors()
  const session = useSession()
  const actions = useActions()
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const [names, setNames] = useState<"show" | "hide">("show")
  const [busy, setBusy] = useState(false)
  // A ref, not `busy`: two taps in one frame both see busy false. One clientId per choice of sender names, so a
  // retry is idempotent but a retry with the other choice is a new forward (the server keeps the first copies' labels).
  const sending = useRef(false)
  const clientId = useMemo(() => newClientId(), [names])

  // Rooms of Groups not opened yet: load them so every Room is a target.
  useEffect(() => {
    for (const r of session.getState().store.home)
      if (r.type === "group" && !session.getState().store.groups[r.group.id])
        loadGroup(session, r.group.id).catch(() => {})
  }, [session])

  const send = (to: string) => {
    if (sending.current || forwardRequest.ids.length === 0) return
    sending.current = true
    setBusy(true)
    session
      .call("messages.forward", {
        messageIds: forwardRequest.ids as never,
        toConversationId: to as never,
        hideSender: names === "hide",
        clientId,
      })
      .then(
        (copies) => {
          copies.forEach(actions.upsert)
          selectionStore.end()
          router.dismiss()
          router.push(`/c/${to}`)
        },
        (e) => {
          sending.current = false
          setBusy(false)
          toastError(e)
        },
      )
  }

  const targets = forwardTargets(store, query)
  return (
    <Sheet title={t("forward.title")}>
      <View style={[s.search, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}>
        <Icon name="search" size={18} color={c.muted} />
        <TextInput
          accessibilityLabel={t("forward.search")}
          placeholder={t("forward.search")}
          placeholderTextColor={c.muted}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          style={[s.input, { color: c.ink }]}
        />
      </View>
      <Chips
        label={t("forward.senders")}
        value={names}
        options={[
          ["show", t("forward.showNames")],
          ["hide", t("forward.hideNames")],
        ]}
        onChange={setNames}
      />
      <View>
        {targets.length === 0 ? (
          <Text style={[s.none, { color: c.muted }]}>{t("forward.none")}</Text>
        ) : (
          targets.map((x) => (
            <Pressable
              key={x.conversationId}
              accessibilityRole="button"
              accessibilityLabel={t("forward.to", { name: x.sub ? `${x.title}, ${x.sub}` : x.title })}
              disabled={busy}
              onPress={() => send(x.conversationId)}
              style={({ pressed }) => [s.row, (pressed || busy) && { backgroundColor: c.hover }]}
            >
              <View style={[s.icon, { backgroundColor: c.surface2 }]}>
                <Icon name={x.kind === "room" ? "hash" : "person"} size={18} color={c.ink2} />
              </View>
              <View style={s.flex}>
                <Text numberOfLines={1} style={[s.title, { color: c.ink }]}>
                  {x.title}
                </Text>
                {x.sub ? (
                  <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 }}>
                    {x.sub}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))
        )}
      </View>
    </Sheet>
  )
}

const s = StyleSheet.create({
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  input: { flex: 1, fontSize: 15, paddingVertical: 0 },
  none: { paddingVertical: 24, textAlign: "center", fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 8, height: 56 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: "500" },
})
