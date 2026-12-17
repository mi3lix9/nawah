import { BOT_FORM_ERROR, botHandleInput, isBotHandle, presenceOf } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { router } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import { toast } from "../components/toast.tsx"
import { Avatar, Button, Field, Icon } from "../components/ui.tsx"
import { Chips } from "../features/group/sheet.tsx"
import { radius, useColors } from "../theme.ts"

type Kind = "chat" | "group-chat" | "group" | "bot"
type ReplyIn = "mention" | "mention-or-reply"

const tabs: ReadonlyArray<readonly [Kind, string]> = [
  ["chat", "Chat"],
  ["group-chat", "Group chat"],
  ["group", "Group"],
  ["bot", "Bot"],
]
const replyInWords: ReadonlyArray<readonly [ReplyIn, string]> = [
  ["mention", "Someone @mentions it"],
  ["mention-or-reply", "@mentioned, or a reply to it"],
]

/** The web's New page (`features/new/view.ts`): same four kinds, steps, checks and words. */
export default function New() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const [kind, setKind] = useState<Kind>("chat")
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [title, setTitle] = useState("")
  const [groupName, setGroupName] = useState("")
  const [bot, setBot] = useState({
    connectorId: "",
    projectId: "",
    displayName: "",
    handle: "",
    replyIn: "mention" as ReplyIn,
  })
  const [busy, setBusy] = useState(false)

  // People search: 2+ characters, 150 ms after the last key, like the web.
  const q = query.trim()
  useEffect(() => {
    if (q.length < 2) return setResults([])
    const t = setTimeout(
      () => session.call("people.search", { query: q, limit: 20 }).then(setResults, (e: Error) => toast(e.message)),
      150,
    )
    return () => clearTimeout(t)
  }, [session, q])

  const connectorId = bot.connectorId || store.connectors[0]?.id || ""
  const projects = store.projects[connectorId]
  useEffect(() => {
    if (kind !== "bot" || connectorId === "" || projects) return
    session.call("connectors.projects", { connectorId: connectorId as never }).then(
      (list) => session.update((s) => ({ ...s, projects: { ...s.projects, [connectorId]: list } })),
      (e: Error) => toast(e.message),
    )
  }, [session, kind, connectorId, projects])

  /** One create per tap (SPEC: one Group per click); on success the new place replaces this screen. */
  const run = (f: () => Promise<string>) => {
    if (busy) return
    setBusy(true)
    f().then(
      (to) => router.replace(to as never),
      (e: Error) => (toast(e.message), setBusy(false)),
    )
  }

  const pick = (p: PersonWithStatus) => {
    if (kind === "chat")
      return run(() => session.call("chats.open", { personId: p.person.id }).then((x) => `/c/${x.id}`))
    setPicked((xs) =>
      xs.some((x) => x.person.id === p.person.id) ? xs.filter((x) => x.person.id !== p.person.id) : [...xs, p],
    )
  }

  const submitBot = () => {
    const projectId = bot.projectId || projects?.[0]?.id || ""
    if (!connectorId || !projectId || !isBotHandle(bot.handle) || bot.displayName.trim() === "")
      return toast(BOT_FORM_ERROR)
    run(() =>
      session
        .call("bots.create", {
          connectorId: connectorId as never,
          t3ProjectId: projectId as never,
          handle: bot.handle as never,
          displayName: bot.displayName.trim() as never,
          replyIn: bot.replyIn,
        })
        .then((b) => session.call("bots.openChat", { botId: b.id }))
        .then((x) => `/c/${x.id}`),
    )
  }

  const people = (
    <PeoplePicker
      kind={kind}
      query={query}
      setQuery={setQuery}
      results={results}
      picked={picked}
      onPick={pick}
      presence={(p) => presenceOf(store, p)}
    />
  )

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <View
        accessibilityRole="tablist"
        accessibilityLabel="What to start"
        style={[s.tabs, { backgroundColor: c.surface2 }]}
      >
        {tabs.map(([k, label]) => (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: kind === k }}
            onPress={() => (setKind(k), setPicked([]))}
            style={[s.tab, kind === k && { backgroundColor: c.bg }]}
          >
            <Text style={{ fontSize: 14, color: kind === k ? c.ink : c.ink2, fontWeight: kind === k ? "600" : "400" }}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {kind === "chat" ? (
        <>
          <Text style={[s.hint, { color: c.muted }]}>A Chat is just you and one person.</Text>
          {people}
        </>
      ) : kind === "group-chat" ? (
        <>
          <Text style={[s.hint, { color: c.muted }]}>A Group chat is a small chat with 2 to 49 people, no rooms.</Text>
          <Input
            label="Group chat title"
            placeholder="Title (optional)"
            maxLength={80}
            value={title}
            onChangeText={setTitle}
          />
          {people}
          <Button
            label={`Start group chat${picked.length ? ` with ${picked.length}` : ""}`}
            disabled={picked.length < 2 || busy}
            onPress={() =>
              picked.length >= 2 &&
              run(() =>
                session
                  .call("groupChats.create", {
                    personIds: picked.map((p) => p.person.id),
                    title: (title.trim() || null) as never,
                  })
                  .then((x) => `/c/${x.id}`),
              )
            }
          />
        </>
      ) : kind === "group" ? (
        <>
          <Text style={[s.hint, { color: c.muted }]}>
            A Group is a place with Rooms. It starts with #general; add rooms and Sections as it grows.
          </Text>
          <Input
            label="Group name"
            placeholder="Group name"
            maxLength={80}
            value={groupName}
            onChangeText={setGroupName}
          />
          <Button
            label="Create Group"
            disabled={groupName.trim() === "" || busy}
            onPress={() =>
              groupName.trim() !== "" &&
              run(() =>
                session
                  .call("groups.create", { name: groupName.trim() as never, firstRoomName: "general" as never })
                  .then((r) => `/g/${r.group.id}`),
              )
            }
          />
        </>
      ) : (
        <>
          <Text style={[s.hint, { color: c.muted }]}>
            A Bot runs a T3 project on one of your computers. You approve what it does.
          </Text>
          {store.connectors.length === 0 ? (
            <Text style={[s.warn, { backgroundColor: c.warnSoft, color: c.ink }]}>
              Connect a computer first in{" "}
              <Text style={s.link} onPress={() => router.replace("/me")}>
                Me → My computers
              </Text>
              .
            </Text>
          ) : null}
          {store.connectors.length > 0 ? (
            <Chips
              label="Computer"
              value={connectorId}
              options={store.connectors.map((x) => [x.id as string, x.name] as const)}
              onChange={(v) => setBot((b) => ({ ...b, connectorId: v, projectId: "" }))}
            />
          ) : null}
          {projects && projects.length > 0 ? (
            <Chips
              label="T3 project"
              value={bot.projectId || projects[0]!.id}
              options={projects.map((p) => [p.id as string, `${p.name} (${p.path})`] as const)}
              onChange={(v) => setBot((b) => ({ ...b, projectId: v }))}
            />
          ) : null}
          <Field
            label="Name"
            placeholder="Atlas"
            maxLength={60}
            value={bot.displayName}
            onChangeText={(v) => setBot((b) => ({ ...b, displayName: v }))}
          />
          <Field
            label="Handle"
            placeholder="atlas"
            maxLength={30}
            autoCapitalize="none"
            autoCorrect={false}
            value={bot.handle}
            onChangeText={(v) => setBot((b) => ({ ...b, handle: botHandleInput(v) }))}
          />
          <Chips
            label="In Groups, reply when"
            value={bot.replyIn}
            options={replyInWords}
            onChange={(v) => setBot((b) => ({ ...b, replyIn: v }))}
          />
          <Button label="Create Bot" disabled={store.connectors.length === 0 || busy} onPress={submitBot} />
        </>
      )}
    </ScrollView>
  )
}

/** A text box labelled for screen readers only, like the web's placeholder-only inputs. */
const Input = ({ label, ...p }: { label: string } & React.ComponentProps<typeof TextInput>) => {
  const c = useColors()
  return (
    <TextInput
      accessibilityLabel={label}
      placeholderTextColor={c.muted}
      {...p}
      style={[s.input, { borderColor: c.ruleStrong, color: c.ink, backgroundColor: c.bg }]}
    />
  )
}

const PeoplePicker = (p: {
  kind: Kind
  query: string
  setQuery: (q: string) => void
  results: ReadonlyArray<PersonWithStatus>
  picked: ReadonlyArray<PersonWithStatus>
  onPick: (p: PersonWithStatus) => void
  presence: (p: PersonWithStatus) => ReturnType<typeof presenceOf>
}) => {
  const c = useColors()
  return (
    <View style={{ gap: 12 }}>
      {p.picked.length > 0 ? (
        <View style={s.picked}>
          {p.picked.map((x) => (
            <Pressable
              key={x.person.id}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${x.person.displayName}`}
              onPress={() => p.onPick(x)}
              style={[s.pill, { backgroundColor: c.accentSoft }]}
            >
              <Avatar name={x.person.displayName} color={x.person.avatarColor} size={22} />
              <Text style={{ color: c.ink, fontSize: 14 }}>{x.person.displayName}</Text>
              <Icon name="close" size={12} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <Input
        label="Search people"
        placeholder="Search people by name or @handle"
        autoCapitalize="none"
        autoCorrect={false}
        value={p.query}
        onChangeText={p.setQuery}
      />
      <View accessibilityLabel="People">
        {p.results.map((x) => {
          const on = p.picked.some((y) => y.person.id === x.person.id)
          return (
            <Pressable
              key={x.person.id}
              accessibilityRole="button"
              accessibilityState={p.kind === "group-chat" ? { selected: on } : undefined}
              onPress={() => p.onPick(x)}
              style={({ pressed }) => [
                s.person,
                on && { backgroundColor: c.selected },
                pressed && !on && { backgroundColor: c.hover },
              ]}
            >
              <Avatar name={x.person.displayName} color={x.person.avatarColor} size={36} dot={p.presence(x)} />
              <Text style={{ flex: 1 }}>
                <Text style={{ color: c.ink, fontWeight: "500", fontSize: 15 }}>{x.person.displayName}</Text>
                <Text style={{ color: c.muted, fontSize: 14 }}>{`  @${x.person.handle}`}</Text>
              </Text>
              {on ? <Icon name="check" size={16} /> : null}
            </Pressable>
          )
        })}
        {p.query.trim().length >= 2 && p.results.length === 0 ? (
          <Text style={[s.hint, { color: c.muted, paddingHorizontal: 8, paddingVertical: 12 }]}>No one found.</Text>
        ) : null}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 16 },
  tabs: { flexDirection: "row", gap: 4, borderRadius: 999, padding: 4 },
  tab: { flex: 1, alignItems: "center", borderRadius: 999, paddingVertical: 7 },
  hint: { fontSize: 14 },
  warn: { borderRadius: radius, padding: 12, fontSize: 14 },
  link: { fontWeight: "600", textDecorationLine: "underline" },
  input: { height: 44, borderWidth: 1, borderRadius: radius, paddingHorizontal: 12, fontSize: 15 },
  picked: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 8,
  },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: radius,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
})
