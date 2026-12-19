import {
  botFormError,
  botHandleInput,
  DEFAULT_RUNTIME_MODE,
  isBotHandle,
  isRoomName,
  presenceOf,
  roomNameInput,
  shownName,
} from "@nawah/client"
import type { BotTemplate, ChatMode, HomeRow, ModelSelection, PersonWithStatus, RuntimeMode } from "@nawah/contracts"
import { router, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { useSession, useSessionState } from "../bridge/provider.tsx"
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated"
import { success, tick } from "../components/feel.ts"
import { Segmented } from "../components/segmented.tsx"
import { toast } from "../components/toast.tsx"
import { Button, Field, Icon } from "../components/ui.tsx"
import { MemberAvatar } from "../features/photo/photo.tsx"
import { RunFields } from "../features/bot/run-fields.tsx"
import { RecipeFields, TemplateChip, TemplatePicker } from "../features/bot/access.tsx"
import { Chips } from "../features/group/sheet.tsx"
import { Celebration } from "../features/onboarding/celebration.tsx"
import { EmptyState } from "../features/settings/empty.tsx"
import { t } from "../i18n/index.ts"
import { radius, useColors } from "../theme.ts"

type Kind = "chat" | "group" | "bot"
type ReplyIn = "mention" | "mention-or-reply"

const tabs = (): ReadonlyArray<readonly [Kind, string]> => [
  ["chat", t("home.chat")],
  ["group", t("title.group")],
  ["bot", t("who.bot")],
]
const replyInWords = (): ReadonlyArray<readonly [ReplyIn, string]> => [
  ["mention", t("new.replyMention")],
  ["mention-or-reply", t("new.replyMentionOrReply")],
]

/** The web's New page (`features/new/view.ts`): same kinds, steps, checks and words. */
export default function New() {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const params = useLocalSearchParams<{ kind?: string }>()
  const [kind, setKind] = useState<Kind>(params.kind === "group" || params.kind === "bot" ? params.kind : "chat")
  // A new Bot: a moment with the onboarding Bot, then its chat.
  const [made, setMade] = useState<{ name: string; to: string } | null>(null)
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [groupName, setGroupName] = useState("")
  const [firstRoom, setFirstRoom] = useState("general")
  const [bot, setBot] = useState({
    /** The template it started from; "" while the picker shows. */
    template: "" as BotTemplate["id"] | "",
    chatMode: "threads" as ChatMode,
    soul: "",
    instructions: "",
    connectorId: "",
    projectId: "",
    displayName: "",
    handle: "",
    replyIn: "mention" as ReplyIn,
    runtimeMode: DEFAULT_RUNTIME_MODE as RuntimeMode,
    model: null as ModelSelection | null,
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
      return toast(botFormError())
    if (busy) return
    setBusy(true)
    void session
      .call("bots.create", {
        connectorId: connectorId as never,
        t3ProjectId: projectId as never,
        handle: bot.handle as never,
        displayName: bot.displayName.trim() as never,
        replyIn: bot.replyIn,
        chatMode: bot.chatMode,
        soul: bot.soul,
        instructions: bot.instructions,
        runtimeMode: bot.runtimeMode,
        model: bot.model,
      })
      .then((b) => session.call("bots.openChat", { botId: b.id }))
      .then(
        (x) => (success(), setMade({ name: bot.displayName.trim(), to: `/c/${x.id}` })),
        (e: Error) => (toast(e.message), setBusy(false)),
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
      recent={recentPeople(store.home)}
    />
  )

  return (
    <View style={s.flex}>
      <ScrollView
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={s.page}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Segmented
          label={t("new.what")}
          value={kind}
          options={tabs().map(([value, label]) => ({ value, label }))}
          onChange={(k) => (setKind(k), setPicked([]))}
        />
        {kind === "chat" ? (
          <>
            <Text style={[s.hint, { color: c.muted }]}>{t("new.chatHint")}</Text>
            {people}
          </>
        ) : kind === "group" ? (
          <>
            <Text style={[s.hint, { color: c.muted }]}>{t("new.groupHint")}</Text>
            <Input
              label={t("new.groupName")}
              placeholder={t("new.groupName")}
              maxLength={80}
              value={groupName}
              onChangeText={setGroupName}
            />
            <Field
              label={t("new.firstRoom")}
              placeholder="general"
              maxLength={40}
              autoCapitalize="none"
              autoCorrect={false}
              value={firstRoom}
              onChangeText={(v) => setFirstRoom(roomNameInput(v))}
            />
            {people}
            <Button
              label={picked.length ? t("new.createGroupWith", { count: picked.length }) : t("new.createGroup")}
              disabled={groupName.trim() === "" || !isRoomName(firstRoom) || busy}
              onPress={() =>
                groupName.trim() !== "" &&
                isRoomName(firstRoom) &&
                run(() =>
                  session
                    .call("groups.create", {
                      name: groupName.trim(),
                      firstRoomName: firstRoom.trim(),
                      memberIds: picked.map((p) => p.person.id),
                    })
                    .then((r) => {
                      // People whose "Groups" rule keeps me out: offer the invite link instead.
                      if (r.skipped.length > 0)
                        toast(t("group.skipped", { count: r.skipped.length }), {
                          label: t("group.inviteLink"),
                          onPress: () => router.push(`/g/${r.group.id}/invite`),
                        })
                      return `/g/${r.group.id}`
                    }),
                )
              }
            />
          </>
        ) : bot.template === "" ? (
          <TemplatePicker
            pick={(tpl) =>
              setBot((b) => ({
                ...b,
                template: tpl.id,
                soul: tpl.soul,
                instructions: tpl.instructions,
                runtimeMode: tpl.runtimeMode,
                chatMode: tpl.chatMode,
              }))
            }
          />
        ) : (
          <>
            <TemplateChip template={bot.template} change={() => setBot((b) => ({ ...b, template: "" }))} />
            <Text style={[s.hint, { color: c.muted }]}>{t("new.botHint")}</Text>
            {store.connectors.length === 0 ? (
              <Text style={[s.warn, { backgroundColor: c.warnSoft, color: c.ink }]}>
                {t("new.connectFirst")}
                <Text style={s.link} onPress={() => router.replace("/me")}>
                  {t("new.meComputers")}
                </Text>
                .
              </Text>
            ) : null}
            {store.connectors.length > 0 ? (
              <Chips
                label={t("new.computer")}
                value={connectorId}
                options={store.connectors.map((x) => [x.id as string, x.name] as const)}
                onChange={(v) => setBot((b) => ({ ...b, connectorId: v, projectId: "", model: null }))}
              />
            ) : null}
            {projects && projects.length > 0 ? (
              <Chips
                label={t("new.project")}
                value={bot.projectId || projects[0]!.id}
                options={projects.map((p) => [p.id as string, `${p.name} (${p.path})`] as const)}
                onChange={(v) => setBot((b) => ({ ...b, projectId: v }))}
              />
            ) : null}
            <Field
              label={t("new.name")}
              placeholder={t("new.namePlaceholder")}
              maxLength={60}
              value={bot.displayName}
              onChangeText={(v) => setBot((b) => ({ ...b, displayName: v }))}
            />
            <Field
              label={t("auth.handle")}
              placeholder="atlas"
              maxLength={30}
              autoCapitalize="none"
              autoCorrect={false}
              value={bot.handle}
              onChangeText={(v) => setBot((b) => ({ ...b, handle: botHandleInput(v) }))}
            />
            <Chips
              label={t("new.replyWhen")}
              value={bot.replyIn}
              options={replyInWords()}
              onChange={(v) => setBot((b) => ({ ...b, replyIn: v }))}
            />
            {connectorId ? (
              <RunFields
                connectorId={connectorId}
                runtimeMode={bot.runtimeMode}
                model={bot.model}
                onMode={(runtimeMode) => setBot((b) => ({ ...b, runtimeMode }))}
                onModel={(model) => setBot((b) => ({ ...b, model }))}
              />
            ) : null}
            <RecipeFields
              soul={bot.soul}
              instructions={bot.instructions}
              lines={3}
              change={(f, v) => setBot((b) => ({ ...b, [f]: v }))}
            />
            <Button label={t("new.createBot")} disabled={store.connectors.length === 0 || busy} onPress={submitBot} />
          </>
        )}
      </ScrollView>
      {made ? (
        <Celebration
          hero="bot"
          line={t("moment.botReady", { name: made.name })}
          onDone={() => router.replace(made.to as never)}
        />
      ) : null}
    </View>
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

/** The people I chatted with last, newest first: suggestions before anything is typed (web `recentPeople`). */
export const recentPeople = (home: ReadonlyArray<HomeRow>, max = 5): ReadonlyArray<PersonWithStatus> =>
  home
    .flatMap((r) =>
      r.type === "conversation" && r.conversation.kind === "chat" && r.members.people[0]
        ? [{ p: r.members.people[0], at: r.lastMessage?.createdAt ?? 0 }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((x) => x.p)

const PeoplePicker = (p: {
  kind: Kind
  query: string
  setQuery: (q: string) => void
  results: ReadonlyArray<PersonWithStatus>
  picked: ReadonlyArray<PersonWithStatus>
  onPick: (p: PersonWithStatus) => void
  presence: (p: PersonWithStatus) => ReturnType<typeof presenceOf>
  recent: ReadonlyArray<PersonWithStatus>
}) => {
  const c = useColors()
  const typing = p.query.trim() !== ""
  const people = typing ? p.results : p.recent
  return (
    <View style={{ gap: 12 }}>
      {p.picked.length > 0 ? (
        <View style={s.picked}>
          {p.picked.map((x) => (
            <Animated.View
              key={x.person.id}
              entering={FadeIn.duration(150)}
              exiting={FadeOut.duration(120)}
              layout={LinearTransition}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("new.removeNamed", { name: shownName(x.person) })}
                onPress={() => p.onPick(x)}
                style={[s.pill, { backgroundColor: c.accentSoft }]}
              >
                <MemberAvatar member={x.person} name={x.person.displayName} color={x.person.avatarColor} size={22} />
                <Text style={{ color: c.ink, fontSize: 14 }}>{shownName(x.person)}</Text>
                <Icon name="close" size={12} />
              </Pressable>
            </Animated.View>
          ))}
        </View>
      ) : null}
      <View style={[s.search, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}>
        <TextInput
          accessibilityLabel={t("new.searchPeople")}
          placeholder={t("new.searchPlaceholder")}
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          autoCorrect={false}
          value={p.query}
          onChangeText={p.setQuery}
          style={[s.searchInput, { color: c.ink }]}
        />
        {p.query ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.close")}
            hitSlop={8}
            onPress={() => p.setQuery("")}
          >
            <Icon name="close" size={14} color={c.muted} />
          </Pressable>
        ) : null}
      </View>
      {!typing && people.length > 0 ? <Text style={[s.recent, { color: c.muted }]}>{t("new.recent")}</Text> : null}
      <View accessibilityLabel={typing ? t("new.people") : t("new.recent")}>
        {people.map((x) => {
          const on = p.picked.some((y) => y.person.id === x.person.id)
          return (
            <Animated.View key={x.person.id} entering={FadeIn.duration(150)} layout={LinearTransition}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={p.kind === "group" ? { selected: on } : undefined}
                onPress={() => (p.kind === "group" && tick(), p.onPick(x))}
                android_ripple={{ color: c.hover }}
                style={({ pressed }) => [
                  s.person,
                  on && { backgroundColor: c.selected },
                  pressed && !on && { backgroundColor: c.hover },
                ]}
              >
                <MemberAvatar
                  member={x.person}
                  name={x.person.displayName}
                  color={x.person.avatarColor}
                  size={36}
                  dot={p.presence(x)}
                />
                <Text style={{ flex: 1 }}>
                  {/* A mark of the app's direction first: an Arabic name must not turn the row (and its @handle) around. */}
                  <Text style={{ color: c.ink, fontWeight: "500", fontSize: 15 }}>
                    {`${I18nManager.isRTL ? "\u200f" : "\u200e"}${shownName(x.person)}`}
                  </Text>
                  <Text style={{ color: c.muted, fontSize: 14 }}>{`  @${x.person.handle}`}</Text>
                </Text>
                {on ? <Icon name="check" size={16} color={c.accent} /> : null}
              </Pressable>
            </Animated.View>
          )
        })}
        {p.query.trim().length >= 2 && p.results.length === 0 ? (
          <EmptyState art="search" title={t("new.noOne")} />
        ) : null}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  flex: { flex: 1 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 40,
    borderWidth: 1,
    borderRadius: radius - 2,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  recent: { marginBottom: -8, paddingHorizontal: 8, fontSize: 12, lineHeight: 16, fontWeight: "500" },
  hint: { fontSize: 14 },
  warn: { borderRadius: radius, padding: 12, fontSize: 14 },
  link: { fontWeight: "600", textDecorationLine: "underline" },
  input: { height: 40, borderWidth: 1, borderRadius: radius - 2, paddingHorizontal: 12, fontSize: 15 },
  picked: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius - 2,
    paddingVertical: 4,
    paddingStart: 4,
    paddingEnd: 8,
  },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: radius - 2,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
})
