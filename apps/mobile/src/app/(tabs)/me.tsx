import {
  botDot,
  botStateWords,
  type ClearAfter,
  clearAfterWords,
  customStatus,
  rowTime,
  timeLabel,
} from "@nawah/client"
import type { ConnectorLink } from "@nawah/contracts"
import type { LocalePref } from "@nawah/ui/i18n"
import { dotLabel } from "@nawah/ui/names"
import * as Clipboard from "expo-clipboard"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { BotBadge, Icon, StatusDot } from "../../components/ui.tsx"
import { MemberAvatar, PhotoButtons } from "../../features/photo/photo.tsx"
import { t } from "../../i18n/index.ts"
import { loadLocalePref, setLocalePref } from "../../locale.ts"
import { loadThemePref, radius, setThemePref, type ThemePref, useColors } from "../../theme.ts"

const EMOJI = ["🗓️", "🍽️", "🤒", "🌴", "🎧", "🚀"]

/** The web's Me page (`apps/web/src/features/me/view.ts`), plus the account switcher. */
export default function MeTab() {
  // A fresh page per account: a connector command or status draft never carries over to another account.
  return <Me key={useAccounts().active?.id ?? ""} />
}

const Me = () => {
  const c = useColors()
  const top = useSafeAreaInsets().top
  const session = useSession()
  const { store } = useSessionState()
  const accounts = useAccounts()
  const [form, setForm] = useState({ emoji: "", text: "", clearAfter: "never" as ClearAfter })
  const [link, setLink] = useState<ConnectorLink | null>(null)
  const [linkExpired, setLinkExpired] = useState(false)
  const [copied, setCopied] = useState(false)
  const [theme, setTheme] = useState<ThemePref>("system")
  useEffect(() => void loadThemePref().then(setTheme), [])
  const [language, setLanguage] = useState<LocalePref>("system")
  useEffect(() => void loadLocalePref().then(setLanguage), [])

  const loadPage = useCallback(
    () =>
      Promise.all([session.call("connectors.list", {}), session.call("bots.list", {})]).then(([connectors, bots]) => {
        // The link was used: the new computer is in the list, so the command can go.
        if (connectors.some((k) => !session.getState().store.connectors.some((x) => x.id === k.id))) setLink(null)
        session.update((s) => ({
          ...s,
          connectors,
          bots,
          botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((b) => [b.bot.id, b.status])) },
        }))
      }, toastError),
    [session],
  )
  useFocusEffect(
    useCallback(() => {
      void loadPage()
    }, [loadPage]),
  )
  // No live event for a new computer: while a link is on screen, look for it every few seconds.
  useEffect(() => {
    if (!link || linkExpired) return
    const poll = setInterval(loadPage, 4000)
    const expire = setTimeout(() => setLinkExpired(true), Math.max(0, link.expiresAt - Date.now()))
    return () => (clearInterval(poll), clearTimeout(expire))
  }, [link, linkExpired, loadPage])

  const account = accounts.active
  const signOut = () => account && accounts.signOut(account.id)
  const accountRow = account ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("me.accountsLabel", { name: accounts.label(account) })}
      onPress={() => router.push("/accounts")}
      style={[s.card, s.accountRow, { borderColor: c.rule }]}
    >
      <View style={s.flex}>
        <Text style={[s.cardTitle, { color: c.ink, marginBottom: 0 }]}>{t("me.accounts")}</Text>
        <Text numberOfLines={1} style={[s.small, { color: c.muted }]}>
          {accounts.label(account)}
        </Text>
      </View>
      <Text style={[s.link, { color: c.accent }]}>{t("me.switch")}</Text>
    </Pressable>
  ) : null
  const signOutButton = (
    <Pressable accessibilityRole="button" onPress={signOut} style={s.ghost}>
      <Icon name="logout" size={16} />
      <Text style={[s.ghostText, { color: c.ink2 }]}>{t("common.signOut")}</Text>
    </Pressable>
  )

  const me = store.me
  if (!me) {
    return (
      <View style={[s.screen, s.page, { backgroundColor: c.bg, paddingTop: top + 20 }]}>
        <View style={s.header}>
          <Text accessibilityRole="text" style={[s.muted, s.flex, { color: c.muted }]}>
            {t("common.loading")}
          </Text>
          {signOutButton}
        </View>
        {accountRow}
      </View>
    )
  }
  const status = store.presence[me.person.id] ?? me.status
  const presence = status.dnd ? "dnd" : status.presence
  const setStatus = (a: { emoji: string; text: string; clearAfter: ClearAfter; dnd: boolean; clear: boolean }) =>
    session.call("me.setStatus", { custom: customStatus(a, Date.now()), dnd: a.dnd }).then((saved) => {
      session.update((s) => (s.me ? { ...s, me: { ...s.me, status: saved } } : s))
      setForm({ emoji: "", text: "", clearAfter: "never" })
      toast(t("me.statusUpdated"))
    }, toastError)

  const connect = () =>
    session.call("connectors.createLink", {}).then((l) => {
      setLink(l)
      setLinkExpired(false)
      setCopied(false)
    }, toastError)

  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text)
    setCopied(true)
    toast(t("common.copied"))
    setTimeout(() => setCopied(false), 3000)
  }

  const revoke = (connectorId: string, name: string) =>
    Alert.alert(t("me.revokeTitle", { name }), t("me.revokeBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("me.revoke"),
        style: "destructive",
        onPress: () =>
          void session.call("connectors.revoke", { connectorId: connectorId as never }).then(loadPage, toastError),
      },
    ])

  const openBotChat = (botId: string) =>
    session.call("bots.openChat", { botId: botId as never }).then((conv) => router.push(`/c/${conv.id}`), toastError)

  const field = [s.field, { borderColor: c.ruleStrong, backgroundColor: c.bg, color: c.ink }]

  return (
    <ScrollView
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={[s.page, { paddingTop: top + 20 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.header}>
        <MemberAvatar
          member={me.person}
          name={me.person.displayName}
          color={me.person.avatarColor}
          size={64}
          dot={presence}
        />
        <View style={s.flex}>
          <Text accessibilityRole="header" numberOfLines={1} style={[s.h1, { color: c.ink }]}>
            {me.person.displayName}
          </Text>
          <Text style={[s.small, { color: c.muted }]}>
            {`@${me.person.handle} · ${dotLabel(presence)}`}
            {status.custom ? ` · ${status.custom.emoji ?? ""} ${status.custom.text ?? ""}` : ""}
          </Text>
        </View>
        {signOutButton}
      </View>
      <PhotoButtons
        has={me.person.photoUpdatedAt !== null}
        save={(photo) => session.call("me.setPhoto", { photo })}
        onSaved={(person) => session.update((s) => (s.me ? { ...s, me: { ...s.me, person } } : s))}
      />

      {accountRow}

      <Card title={t("me.status")}>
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
              trackColor={{ true: c.accent }}
              onValueChange={(dnd) =>
                setStatus({
                  emoji: status.custom?.emoji ?? "",
                  text: status.custom?.text ?? "",
                  clearAfter: "never",
                  dnd,
                  clear: !status.custom,
                })
              }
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
        <View accessibilityLabel={t("me.customStatus")} style={s.form}>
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
        </View>
      </Card>

      <Card title={t("me.theme")}>
        <Choice
          label={t("me.theme")}
          value={theme}
          options={[
            ["light", t("me.light")],
            ["dark", t("me.dark")],
            ["system", t("me.system")],
          ]}
          onChange={(v) => (setTheme(v), setThemePref(v))}
        />
      </Card>

      <Card title={t("me.language")}>
        <Choice
          label={t("me.language")}
          value={language}
          options={[
            ["system", t("me.system")],
            // Each language in its own words, so anyone can find theirs.
            ["en", "English"],
            ["ar", "العربية"],
          ]}
          onChange={(v) => v !== language && (setLanguage(v), void setLocalePref(v))}
        />
      </Card>

      <Card title={t("me.computers")}>
        {store.connectors.length === 0 ? (
          <Text style={[s.small, { color: c.muted }]}>{t("me.noComputers")}</Text>
        ) : (
          store.connectors.map((k, i) => (
            <View
              key={k.id}
              style={[s.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule }]}
            >
              <View style={[s.tile, { backgroundColor: c.surface2 }]}>
                <Icon name="laptop" size={20} />
              </View>
              <View style={s.flex}>
                <View style={s.row}>
                  <Text style={[s.itemTitle, { color: c.ink }]}>{k.name}</Text>
                  <StatusDot dot={k.online ? "online" : "offline"} size={8} />
                </View>
                <Text style={[s.tiny, { color: c.muted }]}>
                  {t("me.computerLine", {
                    version: k.t3Version,
                    state: k.online
                      ? t("me.online")
                      : k.lastSeenAt
                        ? t("me.lastSeen", { time: rowTime(k.lastSeenAt, Date.now()) })
                        : t("me.neverConnected"),
                  })}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("me.revokeNamed", { name: k.name })}
                onPress={() => revoke(k.id, k.name)}
                style={[s.small_button, { borderColor: c.ruleStrong }]}
              >
                <Text style={[s.small, { color: c.danger, fontWeight: "500" }]}>{t("me.revoke")}</Text>
              </Pressable>
            </View>
          ))
        )}
        <View style={s.linkArea}>
          {link ? (
            linkExpired ? (
              <View style={s.row}>
                <Text accessibilityRole="text" style={[s.small, s.flex, { color: c.ink2 }]}>
                  {t("me.expired")}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={connect}
                  style={[s.small_button, { borderColor: c.ruleStrong }]}
                >
                  <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>{t("me.newCommand")}</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                <Text style={[s.small, { color: c.ink2 }]}>{t("me.runThis", { time: timeLabel(link.expiresAt) })}</Text>
                <View style={[s.command, { backgroundColor: c.surface2 }]}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.flex}>
                    <Text selectable accessibilityLabel={t("me.connectorCommand")} style={[s.code, { color: c.ink }]}>
                      {link.command}
                    </Text>
                  </ScrollView>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void copy(link.command)}
                    style={[s.copy, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}
                  >
                    <Icon name={copied ? "check" : "copy"} size={15} />
                    <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>
                      {copied ? t("common.copied") : t("me.copy")}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={connect}
              style={[s.secondary, { borderColor: c.ruleStrong }]}
            >
              <Icon name="plus" size={16} color={c.ink} />
              <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>{t("me.connect")}</Text>
            </Pressable>
          )}
        </View>
      </Card>

      <Card title={t("me.bots")}>
        {store.bots.length === 0 ? (
          <Text style={[s.small, { color: c.muted }]}>{t("me.noBots")}</Text>
        ) : (
          store.bots.map((b, i) => {
            const st = store.botStatus[b.bot.id] ?? b.status
            const machine = store.connectors.find((k) => k.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
            return (
              <View
                key={b.bot.id}
                style={[s.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.rule }]}
              >
                <MemberAvatar
                  member={b.bot}
                  name={b.bot.displayName}
                  color="#4f46e5"
                  bot
                  size={40}
                  dot={botDot(store, b)}
                />
                <View style={s.flex}>
                  <View style={s.row}>
                    <Text style={[s.itemTitle, { color: c.ink }]}>{b.bot.displayName}</Text>
                    <BotBadge />
                    <Text style={[s.tiny, { color: c.muted }]}>@{b.bot.handle}</Text>
                  </View>
                  <Text numberOfLines={1} style={[s.tiny, { color: c.muted }]}>
                    {t("me.botLine", {
                      state: botStateWords(st.state, st.detail),
                      machine,
                      project: b.bot.t3ProjectName,
                    })}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => void openBotChat(b.bot.id)} style={s.ghost}>
                  <Text style={[s.small, { color: c.ink2, fontWeight: "500" }]}>{t("home.chat")}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(`/bot-settings/${b.bot.id}`)}
                  style={s.ghost}
                >
                  <Text style={[s.small, { color: c.ink2, fontWeight: "500" }]}>{t("me.settings")}</Text>
                </Pressable>
              </View>
            )
          })
        )}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/new")}
          style={[s.secondary, s.linkArea, { borderColor: c.ruleStrong }]}
        >
          <Icon name="plus" size={16} color={c.ink} />
          <Text style={[s.small, { color: c.ink, fontWeight: "500" }]}>{t("me.newBot")}</Text>
        </Pressable>
      </Card>
    </ScrollView>
  )
}

/** One of a few options, as equal-width buttons (Theme, Language). */
const Choice = <T extends string>(p: {
  label: string
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (v: T) => void
}) => {
  const c = useColors()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={p.label} style={s.row}>
      {p.options.map(([v, label]) => (
        <Pressable
          key={v}
          accessibilityRole="radio"
          accessibilityState={{ checked: p.value === v }}
          onPress={() => p.onChange(v)}
          style={[
            s.theme,
            { borderColor: p.value === v ? c.accent : c.rule },
            p.value === v && { backgroundColor: c.accentSoft },
          ]}
        >
          <Text style={[s.small, { color: c.ink, fontWeight: p.value === v ? "600" : "400" }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const Card = ({ title, children }: { title: string; children: ReactNode }) => {
  const c = useColors()
  return (
    <View accessibilityLabel={title} style={[s.card, { borderColor: c.rule }]}>
      <Text accessibilityRole="header" style={[s.cardTitle, { color: c.ink }]}>
        {title}
      </Text>
      {children}
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  page: { gap: 16, padding: 20, paddingBottom: 32 },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: "row", alignItems: "center", gap: 16 },
  h1: { fontSize: 24, fontWeight: "700" },
  muted: { fontSize: 14 },
  small: { fontSize: 14 },
  tiny: { fontSize: 12 },
  link: { fontSize: 14, fontWeight: "600" },
  ghost: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999 },
  ghostText: { fontSize: 14, fontWeight: "500" },
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  cardTitle: { fontSize: 15, fontWeight: "600", marginBottom: 12 },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  statusTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12 },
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
    marginBottom: 12,
  },
  clear: { marginStart: "auto", paddingHorizontal: 8, paddingVertical: 4 },
  form: { gap: 8 },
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
  theme: { flex: 1, alignItems: "center", borderWidth: 1, borderRadius: radius, paddingVertical: 10 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  tile: { width: 40, height: 40, borderRadius: radius, alignItems: "center", justifyContent: "center" },
  itemTitle: { fontSize: 15, fontWeight: "500" },
  small_button: { height: 32, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, justifyContent: "center" },
  linkArea: { marginTop: 12 },
  command: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius,
    padding: 8,
    paddingStart: 12,
    marginTop: 12,
  },
  code: { fontFamily: "monospace", fontSize: 12, writingDirection: "ltr" },
  copy: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
  },
  secondary: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    height: 36,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
  },
})
