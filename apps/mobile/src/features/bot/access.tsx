// The phone's Bot access and "Run on my computer" (SPEC permissions §C, §D), matching apps/web and apps/one:
// Bot settings' Recipe, Access and Activity, the New Bot template picker, request rows and the runner card.
// Every control is drawn (segmented pills, radio rows, chips), never a platform picker.
import {
  ACTIVITY_PAGE,
  activityMinutes,
  activityState,
  botActivityOf,
  botGrantsOf,
  botOwnerId,
  dayLabel,
  directory,
  GRANT_LEVELS,
  mayOpenBotChat,
  mayRunOnMyComputer,
  modelKey,
  myRunnerOf,
  openBotRequests,
  recipeCapableConnectors,
  requestNoticeState,
  RUNTIME_MODES,
  sameId,
  type Store,
  t3ThreadUrl,
  timeLabel,
  whoOf,
  withActivity,
  withAnswered,
  withGrant,
  withGrants,
  withoutGrant,
  withRequests,
  withRunner,
} from "@nawah/client"
import {
  BOT_TEMPLATES,
  type Bot,
  type BotRequest,
  type BotTemplate,
  type Cap,
  type GrantLevel,
  type LevelCaps,
  MAX_INSTRUCTIONS,
  MAX_SOUL,
  type Message,
  type PersonWithStatus,
  type RequestAnswer,
  type RuntimeMode,
  TOOL_GROUPS,
  type ToolGroup,
} from "@nawah/contracts"
import { router } from "expo-router"
import { type ReactNode, useEffect, useState } from "react"
import { Linking, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native"
import type { Session } from "../../bridge/session.ts"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { Segmented } from "../../components/segmented.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { Avatar, Button, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"

type IconName = Parameters<typeof Icon>[0]["name"]

/** Keeps a name or handle whole inside a sentence in either direction. */
const iso = (s: string) => `\u2068${s}\u2069`

// ---- Data ------------------------------------------------------------------------------------------

export const loadRequests = (session: Session) =>
  session.call("bots.requests", {}).then(
    (requests) => session.update((s) => withRequests(s, requests)),
    () => {},
  )

export const loadRunner = (session: Session, botId: string) =>
  session.call("bots.myRunner", { botId: botId as never }).then(
    (runner) => session.update((s) => withRunner(s, botId, runner)),
    () => {},
  )

const withBot = (s: Store, bot: Bot): Store => ({
  ...s,
  bots: s.bots.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)),
  conversations: Object.fromEntries(
    Object.entries(s.conversations).map(([id, v]) => [
      id,
      { ...v, members: { ...v.members, bots: v.members.bots.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)) } },
    ]),
  ),
})

const patchBot = (session: Session, bot: Bot, patch: Partial<Bot>) =>
  session
    .call("bots.update", {
      botId: bot.id,
      displayName: bot.displayName,
      replyIn: bot.replyIn,
      runtimeMode: bot.runtimeMode,
      model: bot.model,
      ...(patch as object),
    } as never)
    .then((next) => {
      session.update((s) => withBot(s, next))
      return next
    })

export const botById = (store: Store, botId: string): Bot | undefined =>
  store.bots.find((b) => b.bot.id === botId)?.bot ??
  Object.values(store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => b.bot.id === botId)?.bot

// ---- Drawn controls --------------------------------------------------------------------------------

const Title = ({ title, hint }: { title: string; hint?: string }) => {
  const c = useColors()
  return (
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={[s.h3, { color: c.ink }]}>
        {title}
      </Text>
      {hint ? <Text style={[s.small, { color: c.muted }]}>{hint}</Text> : null}
    </View>
  )
}

/** A list of choices as rows with a check: the drawn stand-in for a select. */
const Choices = <T extends string>(p: {
  label: string
  value: T
  options: ReadonlyArray<{
    readonly value: T
    readonly label: string
    readonly hint?: string
    readonly icon?: IconName
  }>
  pick: (v: T) => void
}) => {
  const c = useColors()
  return (
    <View style={{ gap: 6 }}>
      <Text style={[s.label, { color: c.ink }]}>{p.label}</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={p.label}
        style={[s.box, { borderColor: c.rule, backgroundColor: c.bg }]}
      >
        {p.options.map((o, i) => {
          const on = o.value === p.value
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => on || p.pick(o.value)}
              style={({ pressed }) => [
                s.choice,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule },
                on && { backgroundColor: c.accentSoft },
                pressed && { backgroundColor: c.hover },
              ]}
            >
              {o.icon ? <Icon name={o.icon} size={18} color={on ? c.accent : c.muted} /> : null}
              <View style={s.flex}>
                <Text style={{ fontSize: 15, color: c.ink, fontWeight: on ? "600" : "400" }}>{o.label}</Text>
                {o.hint ? <Text style={[s.small, { color: c.muted }]}>{o.hint}</Text> : null}
              </View>
              {on ? <Icon name="check" size={18} color={c.accent} /> : null}
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const Card = ({ children, tone }: { children: ReactNode; tone?: "warn" | "accent" }) => {
  const c = useColors()
  return (
    <View
      style={[
        s.card,
        { borderColor: tone === "warn" ? c.warn : tone === "accent" ? c.accent : c.rule, backgroundColor: c.bg },
      ]}
    >
      {children}
    </View>
  )
}

const SmallButton = (p: {
  label: string
  onPress: () => void
  kind?: "primary" | "plain" | "danger"
  disabled?: boolean
}) => {
  const c = useColors()
  const kind = p.kind ?? "plain"
  return (
    <Pressable
      accessibilityRole="button"
      disabled={p.disabled}
      onPress={p.onPress}
      hitSlop={4}
      style={({ pressed }) => [
        s.smallButton,
        kind === "primary"
          ? { backgroundColor: c.accent }
          : { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: c.rule, backgroundColor: c.bg },
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
        p.disabled && { opacity: 0.5 },
      ]}
    >
      <Text
        style={{
          fontSize: 14,
          fontWeight: "600",
          color: kind === "primary" ? c.accentInk : kind === "danger" ? c.danger : c.ink,
        }}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

// ---- Tabs ------------------------------------------------------------------------------------------

export type BotTab = "general" | "recipe" | "access" | "activity"

/** Bot settings' tabs: General · Recipe · Access · Activity; Access counts open requests. */
export const BotTabs = ({ botId, value, change }: { botId: string; value: BotTab; change: (t: BotTab) => void }) => {
  const { store } = useSessionState()
  const waiting = openBotRequests(store).filter((r) => r.botId === botId).length
  return (
    <Segmented
      label={t("title.botSettings")}
      value={value}
      onChange={change}
      options={(["general", "recipe", "access", "activity"] as const).map((v) => ({
        value: v,
        label: t(`botTab.${v}`),
        ...(v === "access" && waiting > 0 ? { count: waiting } : {}),
      }))}
    />
  )
}

// ---- Recipe ----------------------------------------------------------------------------------------

export const RecipeFields = (p: {
  soul: string
  instructions: string
  change: (field: "soul" | "instructions", value: string) => void
  lines?: number
}) => {
  const c = useColors()
  return (
    <View style={{ gap: 16 }}>
      {(
        [
          ["soul", p.soul, MAX_SOUL, 4],
          ["instructions", p.instructions, MAX_INSTRUCTIONS, 7],
        ] as const
      ).map(([field, value, max, n]) => (
        <View key={field} style={{ gap: 6 }}>
          <View style={s.between}>
            <Text style={[s.label, { color: c.ink }]}>{t(`recipe.${field}`)}</Text>
            <Text style={[s.small, { color: value.length > max ? c.danger : c.muted }]}>
              {t("recipe.chars", { count: value.length.toLocaleString(), max: max.toLocaleString() })}
            </Text>
          </View>
          <TextInput
            accessibilityLabel={t(`recipe.${field}`)}
            multiline
            maxLength={max}
            value={value}
            onChangeText={(v) => p.change(field, v)}
            placeholderTextColor={c.muted}
            textAlignVertical="top"
            style={[
              s.textarea,
              { minHeight: (p.lines ?? n) * 20 + 16, borderColor: c.ruleStrong, color: c.ink, backgroundColor: c.bg },
            ]}
          />
          <Text style={[s.small, { color: c.muted }]}>{t(`recipe.${field}Hint`)}</Text>
        </View>
      ))}
    </View>
  )
}

export const RecipeTab = ({ bot }: { bot: Bot }) => {
  const c = useColors()
  const session = useSession()
  const [soul, setSoul] = useState(bot.soul)
  const [instructions, setInstructions] = useState(bot.instructions)
  const [busy, setBusy] = useState(false)
  const changed = soul !== bot.soul || instructions !== bot.instructions
  return (
    <View style={{ gap: 16 }}>
      <View style={[s.pill, { backgroundColor: c.surface2 }]}>
        <Icon name="file" size={13} color={c.ink2} />
        <Text style={[s.small, { color: c.ink2 }]}>
          {bot.recipeVersion > 0 ? t("recipe.version", { version: bot.recipeVersion }) : t("recipe.none")}
        </Text>
      </View>
      <RecipeFields
        soul={soul}
        instructions={instructions}
        change={(f, v) => (f === "soul" ? setSoul(v) : setInstructions(v))}
      />
      <Button
        label={t("common.save")}
        disabled={!changed || busy}
        onPress={() => {
          setBusy(true)
          patchBot(session, bot, { soul, instructions })
            .then(() => toast(t("recipe.saved")), toastError)
            .finally(() => setBusy(false))
        }}
      />
    </View>
  )
}

// ---- New Bot: templates ----------------------------------------------------------------------------

const TEMPLATE_ICONS: Record<BotTemplate["id"], IconName> = {
  assistant: "chat",
  coder: "terminal",
  reviewer: "shield",
  writer: "edit",
  blank: "plus",
}

export const TemplatePicker = ({ pick }: { pick: (tpl: BotTemplate) => void }) => {
  const c = useColors()
  return (
    <View style={{ gap: 12 }}>
      <Title title={t("template.pick")} hint={t("template.pickHint")} />
      {BOT_TEMPLATES.map((tpl) => (
        <Pressable
          key={tpl.id}
          accessibilityRole="button"
          accessibilityLabel={`${t(`template.${tpl.id}`)}, ${t(`template.${tpl.id}.hint`)}`}
          onPress={() => pick(tpl)}
          style={({ pressed }) => [
            s.template,
            { borderColor: c.rule, backgroundColor: c.surface },
            pressed && { borderColor: c.accent, transform: [{ scale: 0.99 }] },
          ]}
        >
          <View style={[s.tile, { backgroundColor: c.accentSoft }]}>
            <Icon name={TEMPLATE_ICONS[tpl.id]} size={18} color={c.accent} />
          </View>
          <View style={s.flex}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>{t(`template.${tpl.id}`)}</Text>
            <Text style={[s.small, { color: c.muted }]}>{t(`template.${tpl.id}.hint`)}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  )
}

export const TemplateChip = ({ template, change }: { template: BotTemplate["id"]; change: () => void }) => {
  const c = useColors()
  return (
    <View style={[s.chipRow, { backgroundColor: c.surface2 }]}>
      <Icon name={TEMPLATE_ICONS[template]} size={16} color={c.accent} />
      <Text style={[s.flex, { fontSize: 15, fontWeight: "500", color: c.ink }]}>{t(`template.${template}`)}</Text>
      <Pressable accessibilityRole="button" onPress={change} hitSlop={8}>
        <Text style={{ color: c.accent, fontSize: 14, fontWeight: "600" }}>{t("template.change")}</Text>
      </Pressable>
    </View>
  )
}

// ---- Access ----------------------------------------------------------------------------------------

const LEVEL_ICONS: Record<GrantLevel, IconName> = { trusted: "shield", user: "person", blocked: "close" }
const TOOL_ICONS: Record<ToolGroup, IconName> = {
  read: "search",
  send: "send",
  threads: "thread",
  content: "file",
  admin: "settings",
}
const RUNS_ON_ICONS: Record<Bot["runsOn"], IconName> = { owner: "laptop", "user-then-owner": "users", user: "person" }

export const AccessTab = ({ bot }: { bot: Bot }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  useEffect(() => {
    session
      .call("bots.grants", { botId: bot.id })
      .then((grants) => session.update((s) => withGrants(s, bot.id, grants)), toastError)
    void loadRequests(session)
  }, [session, bot.id])
  const change = (patch: Partial<Bot>) => {
    session.update((s) => withBot(s, { ...bot, ...patch }))
    patchBot(session, bot, patch).catch((e: unknown) => {
      session.update((s) => withBot(s, bot))
      toastError(e)
    })
  }
  const requests = openBotRequests(store).filter((r) => r.botId === bot.id)
  return (
    <View style={{ gap: 24 }}>
      {requests.length > 0 ? (
        <View accessibilityLabel={t("access.requests")} style={{ gap: 8 }}>
          <Title title={t("access.requests")} />
          {requests.map((r) => (
            <RequestCard key={r.id} request={r} handle={bot.handle} />
          ))}
        </View>
      ) : null}
      <View style={{ gap: 16 }}>
        <Title title={t("access.who")} />
        <Text style={[s.label, { color: c.ink }]}>{t("access.use")}</Text>
        <Segmented
          role="radiogroup"
          label={t("access.use")}
          value={bot.useAccess}
          onChange={(useAccess) => change({ useAccess })}
          options={(["owner", "granted", "members"] as const).map((v) => ({ value: v, label: t(`access.use.${v}`) }))}
        />
        <Choices
          label={t("access.guest")}
          value={bot.guestAccess}
          pick={(guestAccess) => change({ guestAccess })}
          options={[
            { value: "off", label: t("bot.guestOff") },
            { value: "contacts", label: t("access.guest.contacts") },
            { value: "groups", label: t("bot.guestGroups") },
            { value: "everyone", label: t("bot.guestEveryone") },
          ]}
        />
        <Text style={[s.label, { color: c.ink }]}>{t("access.chat")}</Text>
        <Segmented
          role="radiogroup"
          label={t("access.chat")}
          value={bot.chatAccess}
          onChange={(chatAccess) => change({ chatAccess })}
          options={(["owner", "granted", "everyone"] as const).map((v) => ({ value: v, label: t(`access.chat.${v}`) }))}
        />
      </View>
      <Grants bot={bot} />
      <View style={{ gap: 12 }}>
        <Title title={t("access.caps")} hint={t("access.capsHint")} />
        {(["trusted", "user"] as const).map((level) => (
          <CapCard key={level} bot={bot} level={level} change={(levelCaps) => change({ levelCaps })} />
        ))}
      </View>
      <Card>
        <View style={s.between}>
          <View style={s.flex}>
            <Text style={[s.label, { color: c.ink }]}>{t("access.pause")}</Text>
            <Text style={[s.small, { color: c.muted }]}>{t("access.pauseHint")}</Text>
          </View>
          <Switch
            accessibilityLabel={t("access.pause")}
            value={bot.paused}
            onValueChange={(paused) => change({ paused })}
            trackColor={{ true: c.accent, false: c.ruleStrong }}
            thumbColor="#ffffff"
          />
        </View>
      </Card>
      <Choices
        label={t("access.where")}
        value={bot.runsOn}
        pick={(runsOn) => change({ runsOn })}
        options={(["owner", "user-then-owner", "user"] as const).map((v) => ({
          value: v,
          label: t(`runsOn.${v}`),
          hint: t(`runsOn.${v}.hint`),
          icon: RUNS_ON_ICONS[v],
        }))}
      />
    </View>
  )
}

const Grants = ({ bot }: { bot: Bot }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const [people, setPeople] = useState<ReadonlyArray<PersonWithStatus>>([])
  const q = query.trim().toLowerCase()
  useEffect(() => {
    if (q === "") return
    const timer = setTimeout(() => session.call("people.search", { query: q, limit: 8 }).then(setPeople, () => {}), 150)
    return () => clearTimeout(timer)
  }, [session, q])
  const grants = botGrantsOf(store, bot.id)
  const granted = new Set(grants.map((g) => `${g.subjectKind}:${g.subjectId}`))
  const me = store.me?.person.id
  const found = q === "" ? [] : people.filter((p) => !sameId(p.person.id, me) && !granted.has(`person:${p.person.id}`))
  const groups =
    q === ""
      ? []
      : store.home
          .flatMap((r) => (r.type === "group" ? [r.group] : []))
          .filter((g) => g.name.toLowerCase().includes(q) && !granted.has(`group:${g.id}`))
          .slice(0, 5)
  const dir = directory(store)
  const set = (subjectKind: "person" | "group", subjectId: string, level: GrantLevel) => {
    setQuery("")
    session
      .call("bots.setGrant", { botId: bot.id, subjectKind, subjectId, level })
      .then((grant) => session.update((s) => withGrant(s, grant)), toastError)
  }
  const remove = (subjectKind: "person" | "group", subjectId: string) =>
    session
      .call("bots.removeGrant", { botId: bot.id, subjectKind, subjectId })
      .then(() => session.update((s) => withoutGrant(s, bot.id, subjectKind, subjectId)), toastError)
  const option = (key: string, name: string, color: string, square: boolean, side: string, pick: () => void) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={`${t("common.add")} ${name}`}
      onPress={pick}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: c.hover }]}
    >
      <Avatar name={name} color={color} size={28} shape={square ? "square" : "round"} />
      <Text numberOfLines={1} style={[s.flex, { fontSize: 15, color: c.ink }]}>
        {name}
      </Text>
      <Text style={[s.small, { color: c.muted }]}>{side}</Text>
      <Icon name="plus" size={16} color={c.muted} />
    </Pressable>
  )
  return (
    <View accessibilityLabel={t("access.people")} style={{ gap: 12 }}>
      <Title title={t("access.people")} hint={t("access.peopleHint")} />
      <View style={[s.search, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}>
        <Icon name="search" size={16} color={c.muted} />
        <TextInput
          accessibilityLabel={t("access.search")}
          placeholder={t("access.add")}
          placeholderTextColor={c.muted}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          style={[s.flex, { fontSize: 15, color: c.ink, paddingVertical: 8 }]}
        />
      </View>
      {q !== "" ? (
        <View style={[s.box, { borderColor: c.rule, backgroundColor: c.surface }]}>
          {found.length === 0 && groups.length === 0 ? (
            <Text style={[s.row, { color: c.muted, fontSize: 14 }]}>{t("access.noMatches")}</Text>
          ) : null}
          {found.map((p) =>
            option(p.person.id, p.person.displayName, p.person.avatarColor, false, `@${p.person.handle}`, () =>
              set("person", p.person.id, "user"),
            ),
          )}
          {groups.map((g) => option(g.id, g.name, "#6c61df", true, t("title.group"), () => set("group", g.id, "user")))}
        </View>
      ) : null}
      {grants.length === 0 ? (
        <Text style={[s.empty, { borderColor: c.rule, color: c.muted }]}>{t("access.noGrants")}</Text>
      ) : (
        <View style={[s.box, { borderColor: c.rule, backgroundColor: c.bg }]}>
          {grants.map((g, i) => {
            const who = whoOf(dir, g.subjectId)
            const name = g.subjectName || who.name
            return (
              <View
                key={`${g.subjectKind}:${g.subjectId}`}
                style={[s.grant, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule }]}
              >
                <View style={s.rowTight}>
                  <Avatar
                    name={name}
                    color={g.subjectKind === "group" ? "#6c61df" : who.color}
                    size={32}
                    shape={g.subjectKind === "group" ? "square" : "round"}
                  />
                  <View style={s.flex}>
                    <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: "500", color: c.ink }}>
                      {name}
                    </Text>
                    {g.subjectKind === "group" ? (
                      <Text style={[s.small, { color: c.muted }]}>{t("title.group")}</Text>
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("access.removeGrant", { name })}
                    onPress={() => void remove(g.subjectKind, g.subjectId)}
                    hitSlop={8}
                    style={({ pressed }) => [s.iconButton, pressed && { backgroundColor: c.dangerSoft }]}
                  >
                    <Icon name="close" size={16} color={c.muted} />
                  </Pressable>
                </View>
                <Segmented
                  role="radiogroup"
                  label={t("access.level", { name })}
                  value={g.level}
                  onChange={(level) => set(g.subjectKind, g.subjectId, level)}
                  options={GRANT_LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) }))}
                />
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
}

const CapCard = ({
  bot,
  level,
  change,
}: {
  bot: Bot
  level: "trusted" | "user"
  change: (caps: LevelCaps) => void
}) => {
  const c = useColors()
  const cap = bot.levelCaps[level]
  const set = (x: Partial<Cap>) => change({ ...bot.levelCaps, [level]: { ...cap, ...x } })
  const [turns, setTurns] = useState(String(cap.turnsPerHour))
  useEffect(() => setTurns(String(cap.turnsPerHour)), [cap.turnsPerHour])
  const commit = () => {
    const n = Math.round(Number(turns))
    if (Number.isFinite(n) && n >= 0 && n <= 10_000 && n !== cap.turnsPerHour) set({ turnsPerHour: n })
    else setTurns(String(cap.turnsPerHour))
  }
  return (
    <Card>
      <View style={s.rowTight}>
        <Icon name={LEVEL_ICONS[level]} size={16} color={c.accent} />
        <Text style={[s.h3, { color: c.ink }]}>{t(`level.${level}`)}</Text>
      </View>
      <Choices
        label={t("access.mode")}
        value={cap.runtimeMode ?? "bot"}
        pick={(v) => set({ runtimeMode: RUNTIME_MODES.find((m) => m === v) ?? null })}
        options={[
          { value: "bot", label: t("access.botsMode") },
          ...RUNTIME_MODES.map((m) => ({ value: m, label: t(`permissions.${m}`) })),
        ]}
      />
      <Text style={[s.label, { color: c.ink }]}>{t("access.tools")}</Text>
      <View accessibilityLabel={t("access.tools")} style={s.chips}>
        {TOOL_GROUPS.map((tool) => {
          const on = cap.tools.includes(tool)
          return (
            <Pressable
              key={tool}
              accessibilityRole="switch"
              accessibilityState={{ checked: on }}
              onPress={() =>
                set({
                  tools: on
                    ? cap.tools.filter((x) => x !== tool)
                    : TOOL_GROUPS.filter((x) => x === tool || cap.tools.includes(x)),
                })
              }
              style={[s.chip, on ? { borderColor: c.accent, backgroundColor: c.accentSoft } : { borderColor: c.rule }]}
            >
              <Icon name={on ? "check" : TOOL_ICONS[tool]} size={13} color={on ? c.accent : c.ink2} />
              <Text style={{ fontSize: 13, color: on ? c.accent : c.ink2, fontWeight: on ? "600" : "400" }}>
                {t(`tool.${tool}`)}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <View style={s.between}>
        <Text style={[s.label, s.flex, { color: c.ink }]}>{t("access.turns")}</Text>
        <TextInput
          accessibilityLabel={t("access.turns")}
          keyboardType="number-pad"
          value={turns}
          onChangeText={setTurns}
          onBlur={commit}
          onSubmitEditing={commit}
          style={[s.number, { borderColor: c.ruleStrong, color: c.ink, backgroundColor: c.bg }]}
        />
      </View>
    </Card>
  )
}

// ---- Requests --------------------------------------------------------------------------------------

export const RequestCard = ({ request: r, handle }: { request: BotRequest; handle: string }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const [busy, setBusy] = useState(false)
  const who = whoOf(directory(store), r.personId)
  const name = r.personName || who.name
  const words = t("request.asks", { name: iso(name), handle: iso(`@${handle}`) })
  const answer = (a: RequestAnswer) => {
    setBusy(true)
    session
      .call("bots.answerRequest", { requestId: r.id, answer: a })
      .then(
        (answered) => session.update((s) => withAnswered(s, answered)),
        (e: Error & { _tag?: string }) => {
          toast(e._tag === "Conflict" ? t("request.answered") : e.message)
          void loadRequests(session)
        },
      )
      .finally(() => setBusy(false))
  }
  return (
    <View accessibilityLabel={words} style={[s.card, { borderColor: c.warn, backgroundColor: c.bg }]}>
      <View style={s.rowTight}>
        <Avatar name={name} color={who.color} size={32} />
        <View style={s.flex}>
          <Text style={{ fontSize: 15, fontWeight: "500", color: c.ink }}>{words}</Text>
          <Text style={[s.small, { color: c.muted }]}>
            {`${dayLabel(r.createdAt, Date.now())} · ${timeLabel(r.createdAt)}`}
          </Text>
        </View>
      </View>
      <View style={s.actions}>
        <SmallButton label={t("request.decline")} kind="danger" disabled={busy} onPress={() => answer("decline")} />
        <View style={s.flex} />
        <SmallButton label={t("request.always")} disabled={busy} onPress={() => answer("always")} />
        <SmallButton label={t("request.once")} kind="primary" disabled={busy} onPress={() => answer("once")} />
      </View>
    </View>
  )
}

const NOTICE_ICONS = { open: "hand", allowed: "check", declined: "close", expired: "clock" } as const

/** A `bot-request` message: a compact system row; its owner answers right there while it's open. */
export const RequestNotice = ({ m }: { m: Message }) => {
  const c = useColors()
  const { store } = useSessionState()
  const state = requestNoticeState(m.body)
  const request = m.ref ? (openBotRequests(store).find((r) => r.id === m.ref) ?? null) : null
  const dir = directory(store)
  const handle = dir.get(m.authorId)?.handle ?? ""
  const ownerId = botOwnerId(store, m.authorId)
  const owner = ownerId ? (dir.get(ownerId)?.name ?? null) : null
  const tint = state === "open" ? c.warnSoft : c.surface2
  const ink = state === "allowed" ? c.ok : state === "open" ? c.ink : c.muted
  return (
    <View style={s.notice}>
      <View accessibilityRole="text" style={[s.noticePill, { backgroundColor: tint }]}>
        <Icon name={NOTICE_ICONS[state]} size={13} color={state === "open" ? c.warn : ink} />
        <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: "500", color: ink, flexShrink: 1 }}>
          {state !== "open"
            ? t(`request.${state}`)
            : owner
              ? t("request.asked", { owner: iso(owner), handle: iso(`@${handle}`) })
              : m.body}
        </Text>
      </View>
      {request ? (
        <View style={s.noticeCard}>
          <RequestCard request={request} handle={handle} />
        </View>
      ) : null}
    </View>
  )
}

// ---- Activity --------------------------------------------------------------------------------------

export const ActivityTab = ({ bot }: { bot: Bot }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const [end, setEnd] = useState(false)
  const load = (before: number | null) =>
    session.call("bots.activity", { botId: bot.id, before, limit: ACTIVITY_PAGE }).then((page) => {
      session.update((s) => withActivity(s, bot.id, page, before !== null))
      setEnd(page.length < ACTIVITY_PAGE)
    }, toastError)
  useEffect(() => void load(null), [session, bot.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const items = botActivityOf(store, bot.id)
  const dir = directory(store)
  const now = Date.now()
  const stateColor = { done: c.ok, failed: c.danger, stopped: c.muted, waiting: c.warn, running: c.accent }
  if (items.length === 0)
    return (
      <View style={s.emptyState}>
        <Icon name="clock" size={22} color={c.muted} />
        <Text style={{ color: c.muted, fontSize: 14, textAlign: "center" }}>{t("activity.empty")}</Text>
      </View>
    )
  return (
    <View style={{ gap: 12 }}>
      <View accessibilityLabel={t("botTab.activity")} style={[s.box, { borderColor: c.rule, backgroundColor: c.bg }]}>
        {items.map((a, i) => {
          const who = whoOf(dir, a.personId)
          const name = a.personName || who.name
          const state = activityState(a.state)
          const minutes = activityMinutes(a)
          const theirs = a.ranOn === "asker"
          return (
            <View
              key={a.turnId}
              style={[s.activity, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule }]}
            >
              <Avatar name={name} color={who.color} size={32} />
              <View style={[s.flex, { gap: 2 }]}>
                <Text numberOfLines={1} style={{ fontSize: 15, color: c.ink }}>
                  <Text style={{ fontWeight: "600" }}>{name}</Text>
                  <Text style={{ color: c.ink2 }}>{` · ${a.where}`}</Text>
                </Text>
                <Text style={[s.small, { color: c.muted }]}>
                  <Text style={{ color: stateColor[state], fontWeight: "600" }}>
                    {state === "running" ? t("activity.running") : t(`activity.state.${state}`)}
                  </Text>
                  {` · ${theirs ? t("activity.onTheirs") : t("activity.onMine")} · ${dayLabel(a.startedAt, now)} ${timeLabel(a.startedAt)}`}
                  {minutes !== null ? ` · ${t("activity.minutes", { count: minutes })}` : ""}
                </Text>
                {theirs ? (
                  <Text style={[s.small, { color: c.muted, fontStyle: "italic" }]}>{t("activity.summaryOnly")}</Text>
                ) : null}
                {a.t3ThreadId ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => void Linking.openURL(t3ThreadUrl(a.t3ThreadId!)).catch(toastError)}
                    style={s.rowTight}
                  >
                    <Icon name="link" size={13} color={c.accent} />
                    <Text style={{ color: c.accent, fontSize: 13, fontWeight: "600" }}>{t("activity.openT3")}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          )
        })}
      </View>
      {!end ? (
        <SmallButton
          label={t("activity.more")}
          onPress={() => {
            const last = items.at(-1)
            if (last) void load(last.startedAt)
          }}
        />
      ) : null}
    </View>
  )
}

// ---- Run on my computer ----------------------------------------------------------------------------

const OWN = "own"

/** "Run on my computer": my setup or Set up; open, my computer (only those that run recipes), project, model, mode. */
export const RunnerCard = ({ bot, startOpen = false }: { bot: Bot; startOpen?: boolean }) => {
  const c = useColors()
  const session = useSession()
  const { store } = useSessionState()
  const runner = myRunnerOf(store, bot.id)
  const [open, setOpen] = useState(startOpen)
  const capable = new Set(recipeCapableConnectors(store).map((x) => x.id as string))
  const [connectorId, setConnectorId] = useState<string>(
    runner?.connectorId ?? recipeCapableConnectors(store)[0]?.id ?? "",
  )
  const [projectId, setProjectId] = useState<string>(runner?.t3ProjectId ?? OWN)
  const [model, setModel] = useState<string>(runner?.model ? modelKey(runner.model) : OWN)
  const [mode, setMode] = useState<RuntimeMode>(runner?.runtimeMode ?? bot.runtimeMode)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || connectorId === "") return
    const now = session.getState().store
    if (!now.projects[connectorId])
      session.call("connectors.projects", { connectorId: connectorId as never }).then(
        (p) => session.update((x) => ({ ...x, projects: { ...x.projects, [connectorId]: p } })),
        () => {},
      )
    if (!now.models[connectorId])
      session.call("connectors.models", { connectorId: connectorId as never }).then(
        (m) => session.update((x) => ({ ...x, models: { ...x.models, [connectorId]: m } })),
        () => {},
      )
  }, [session, open, connectorId])
  const computer = runner ? (store.connectors.find((x) => x.id === runner.connectorId)?.name ?? "") : ""
  if (!open)
    return (
      <View
        accessibilityLabel={t("runner.title")}
        style={[s.card, s.rowTight, { borderColor: c.rule, backgroundColor: c.bg }]}
      >
        <View style={[s.tile, { backgroundColor: c.accentSoft }]}>
          <Icon name="laptop" size={18} color={c.accent} />
        </View>
        <View style={s.flex}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: c.ink }}>{t("runner.title")}</Text>
          <Text style={[s.small, { color: runner?.online ? c.ok : c.muted }]}>
            {runner
              ? runner.online
                ? t("runner.online", { computer: iso(computer) })
                : t("runner.offline", { computer: iso(computer) })
              : t("runner.hint")}
          </Text>
        </View>
        <SmallButton
          label={runner ? t("template.change") : t("runner.setUp")}
          kind={runner ? "plain" : "primary"}
          onPress={() => setOpen(true)}
        />
      </View>
    )
  const projects = store.projects[connectorId] ?? []
  const models = store.models[connectorId] ?? []
  const save = () => {
    setBusy(true)
    session
      .call("bots.setRunner", {
        botId: bot.id,
        connectorId: connectorId as never,
        projectId: (projectId === OWN ? null : projectId) as never,
        model: models.find((x) => modelKey(x.selection) === model)?.selection ?? null,
        runtimeMode: mode,
      })
      .then((saved) => {
        session.update((s) => withRunner(s, bot.id, saved))
        setOpen(false)
        toast(
          t("runner.saved", {
            handle: iso(`@${bot.handle}`),
            computer: iso(store.connectors.find((x) => x.id === connectorId)?.name ?? ""),
          }),
        )
      }, toastError)
      .finally(() => setBusy(false))
  }
  return (
    <View accessibilityLabel={t("runner.title")} style={[s.card, { borderColor: c.accent, backgroundColor: c.bg }]}>
      <View style={s.rowTight}>
        <Icon name="laptop" size={18} color={c.accent} />
        <Text accessibilityRole="header" style={[s.h3, s.flex, { color: c.ink }]}>
          {t("runner.title")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          onPress={() => setOpen(false)}
          hitSlop={8}
        >
          <Icon name="close" size={16} color={c.muted} />
        </Pressable>
      </View>
      <Text style={[s.small, { color: c.muted }]}>{t("runner.hint")}</Text>
      {store.connectors.length === 0 ? (
        <Text style={[s.note, { backgroundColor: c.warnSoft, color: c.ink }]}>{t("runner.noComputers")}</Text>
      ) : (
        <Choices
          label={t("runner.computer")}
          value={connectorId}
          pick={(v) => {
            if (!capable.has(v)) return toast(t("runner.update"))
            setConnectorId(v)
            setProjectId(OWN)
            setModel(OWN)
          }}
          options={store.connectors.map((x) => ({
            value: x.id as string,
            label: x.name,
            icon: "laptop" as const,
            ...(capable.has(x.id) ? {} : { hint: t("runner.update") }),
          }))}
        />
      )}
      {connectorId === "" ? null : (
        <>
          <Choices
            label={t("runner.project")}
            value={projectId}
            pick={setProjectId}
            options={[
              { value: OWN, label: t("runner.ownFolder") },
              ...projects.map((p) => ({ value: p.id as string, label: p.name })),
            ]}
          />
          <Choices
            label={t("runner.model")}
            value={model}
            pick={setModel}
            options={[
              { value: OWN, label: t("runner.botsModel") },
              ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
            ]}
          />
          <Text style={[s.label, { color: c.ink }]}>{t("permissions.title")}</Text>
          <Segmented
            role="radiogroup"
            label={t("permissions.title")}
            value={mode}
            onChange={setMode}
            options={RUNTIME_MODES.map((m) => ({ value: m, label: t(`permissions.${m}`) }))}
          />
        </>
      )}
      <View style={s.actions}>
        {runner ? (
          <SmallButton
            label={t("common.remove")}
            kind="danger"
            onPress={() =>
              void session.call("bots.removeRunner", { botId: bot.id }).then(() => {
                session.update((s) => withRunner(s, bot.id, null))
                setOpen(false)
              }, toastError)
            }
          />
        ) : null}
        <View style={s.flex} />
        <SmallButton
          label={t("runner.save")}
          kind="primary"
          disabled={connectorId === "" || !capable.has(connectorId) || busy}
          onPress={save}
        />
      </View>
    </View>
  )
}

/** "Set up @bot on your computer to use it": the notice with Set up, which opens the card under it. */
export const RunnerSetupNotice = ({ m }: { m: Message }) => {
  const c = useColors()
  const { store } = useSessionState()
  const [open, setOpen] = useState(false)
  const bot = botById(store, m.authorId) ?? null
  return (
    <View style={s.notice}>
      <View style={[s.noticePill, { backgroundColor: c.surface2 }]}>
        <Icon name="laptop" size={13} color={c.ink2} />
        <Text numberOfLines={2} style={{ fontSize: 12, fontWeight: "500", color: c.ink2, flexShrink: 1 }}>
          {m.body}
        </Text>
        {bot ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setOpen(true)}
            style={[s.setUp, { backgroundColor: c.accent }]}
          >
            <Text style={{ color: c.accentInk, fontSize: 12, fontWeight: "700" }}>{t("runner.setUp")}</Text>
          </Pressable>
        ) : null}
      </View>
      {bot && open ? (
        <View style={s.noticeCard}>
          <RunnerCard bot={bot} startOpen />
        </View>
      ) : null}
    </View>
  )
}

/** In someone else's Bot Chat, while I haven't set it up on my computer: the card. */
export const BotChatRunner = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const may = mayRunOnMyComputer(bot, store.me?.person.id)
  const known = store.runners[bot.id] !== undefined
  useEffect(() => {
    if (may && !known) void loadRunner(session, bot.id)
  }, [session, may, known, bot.id])
  if (!may || store.runners[bot.id] !== null) return null
  return (
    <View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
      <RunnerCard bot={bot} />
    </View>
  )
}

/** Someone else's Bot whose owner lets people chat with it: a tap opens my Bot Chat with it. */
export const BotChatOpener = ({ bot, children }: { bot: Bot; children: ReactNode }) => {
  const session = useSession()
  const { store } = useSessionState()
  const me = store.me?.person.id
  if (sameId(bot.ownerId, me) || !mayOpenBotChat(bot, me)) return <>{children}</>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t("botProfile.openChat")}, ${bot.displayName}`}
      onPress={() =>
        void session.call("bots.openChat", { botId: bot.id }).then((c) => router.push(`/c/${c.id}`), toastError)
      }
    >
      {children}
    </Pressable>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  h3: { fontSize: 15, fontWeight: "600" },
  label: { fontSize: 14, fontWeight: "500" },
  small: { fontSize: 12 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  box: { borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: radius + 2, overflow: "hidden" },
  choice: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  card: { gap: 12, borderWidth: 1, borderRadius: radius + 4, padding: 12 },
  smallButton: { borderRadius: radius - 2, paddingHorizontal: 12, paddingVertical: 8, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  textarea: { borderWidth: 1, borderRadius: radius, padding: 10, fontSize: 14, fontFamily: "monospace" },
  template: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: radius + 4,
    padding: 12,
  },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9 },
  rowTight: { flexDirection: "row", alignItems: "center", gap: 10 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: radius,
    paddingHorizontal: 10,
  },
  empty: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: radius,
    padding: 14,
    textAlign: "center",
    fontSize: 14,
  },
  grant: { gap: 10, padding: 12 },
  iconButton: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  number: {
    width: 76,
    borderWidth: 1,
    borderRadius: radius - 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 15,
    textAlign: "right",
    writingDirection: "ltr",
  },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  notice: { alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
  noticePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingStart: 12,
    paddingEnd: 6,
    paddingVertical: 5,
    maxWidth: "100%",
  },
  noticeCard: { alignSelf: "stretch" },
  setUp: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  note: { borderRadius: radius, padding: 10, fontSize: 13, overflow: "hidden" },
  activity: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12 },
  emptyState: { alignItems: "center", gap: 8, paddingVertical: 40 },
})
