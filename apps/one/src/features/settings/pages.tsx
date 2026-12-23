// Port of apps/web/src/features/settings/view.ts: Settings › Language, Computers, Bots and Security.
import { botDot, botHome, botStateWords, rowTime, timeLabel } from "@nawah/client"
import type { BotWithStatus, ConnectorLink, ServerLanguage } from "@nawah/contracts"
import { type LocalePref, resolveLocale } from "@nawah/ui/i18n"
import { One } from "one"
import { useEffect, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openNewBot, openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useSession, useSessionState } from "../../session/provider.tsx"
import { hostOf } from "../../session/server.ts"
import { readPref, writePref } from "../../session/storage.ts"
import { Avatar, BotBadge, Button, cn, Icon, StatusDot, useToast } from "../../ui/index.ts"
import { loadMePage, useSessions } from "./data.ts"
import { SettingsGroup, SettingsRow, Tile } from "./parts.tsx"
import { usePhoto } from "./photo.ts"
import { ServerSheet, serverLabel } from "../auth/ServerSheet.tsx"
import { isT3Desktop } from "./t3.ts"

// ── Language ────────────────────────────────────────────────────────────────

/** The language picked, else the one the server starts people in. */
const savedLocale = (server: ServerLanguage): LocalePref => {
  const v = readPref("locale") ?? server
  return v === "en" || v === "ar" ? v : "system"
}

/** The language is read once at startup, so a new choice saves and restarts the app (reloads the page). */
export const LanguagePage = () => {
  const { info } = useAuth()
  const [pref, setPref] = useState(() => savedLocale(info.rules.language))
  const device = resolveLocale(
    null,
    One.Localization.getLocales().map((l) => l.languageTag),
  )
  const options = [
    // Each language in its own words, so anyone can find theirs; the sub line is in the running language.
    ["system", t("me.system"), t("langDevice", { lang: device === "ar" ? "العربية" : "English" })],
    ["en", "English", t("langEnglish")],
    ["ar", "العربية", t("langArabic")],
  ] as const
  return (
    <section>
      <ul
        role="radiogroup"
        aria-label={t("me.language")}
        className="overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs"
      >
        {options.map(([v, words, sub]) => {
          const on = pref === v
          return (
            <li key={v} className="border-b border-[var(--rule)] last:border-b-0">
              <button
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={words}
                className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-start transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none"
                onClick={() => {
                  setPref(v)
                  writePref("locale", v)
                  void One.Updates.reload().catch(() => {})
                }}
              >
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block text-[15px] font-medium">
                    {words}
                  </span>
                  {/* "English / English" says nothing twice: no sub line when it is the name itself. */}
                  {sub === words ? null : (
                    <span dir="auto" className="block truncate text-xs text-[var(--muted)]">
                      {sub}
                    </span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                    on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
                  )}
                >
                  {on ? <Icon name="check" size={13} /> : null}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="px-1 pt-2 text-xs text-[var(--muted)]">{t("languageHint")}</p>
    </section>
  )
}

// ── Computers ───────────────────────────────────────────────────────────────

/** Copies `text`; the button shows a check for 3 seconds. */
const useCopy = () => {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(id)
  }, [copied])
  const copy = (text: string) =>
    void One.Clipboard.setString(text).then((ok) => {
      if (ok) setCopied(true)
      toast(ok ? t("common.copied") : t("copyFailed"))
    })
  return { copied, copy }
}

export const CommandBox = ({ command }: { command: string }) => {
  const { copied, copy } = useCopy()
  return (
    <div className="mt-3 flex items-center gap-2 rounded-lg bg-[var(--surface-2)] p-2 ps-3">
      <code
        aria-label={t("me.connectorCommand")}
        dir="ltr"
        className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap"
      >
        {command}
      </code>
      <Button variant="secondary" className="shrink-0" onClick={() => copy(command)}>
        <Icon name={copied ? "check" : "copy"} size={15} />
        {copied ? t("common.copied") : t("me.copy")}
      </Button>
    </div>
  )
}

/** The connector command, until it expires; then a way to get a new one. */
export const LinkBox = ({
  link,
  expired,
  lead,
  onNew,
}: {
  link: ConnectorLink
  expired: boolean
  lead: string
  onNew: () => void
}) =>
  expired ? (
    <div className="mt-3 flex items-center gap-3">
      <p role="status" className="text-sm text-[var(--ink-2)]">
        {t("me.expired")}
      </p>
      <Button variant="secondary" onClick={onNew}>
        {t("me.newCommand")}
      </Button>
    </div>
  ) : (
    <div>
      <p className="text-sm text-[var(--ink-2)]">
        {`${lead ? `${lead} ` : ""}${t("codeWorksOnce", { time: timeLabel(link.expiresAt) })}`}
      </p>
      <CommandBox command={link.command} />
    </div>
  )

/** A one-time connector link: expires at `expiresAt`; while it shows, looks for the new computer every 4 seconds. */
export const useConnectLink = () => {
  const session = useSession()
  const connectors = useSessionState().store.connectors
  const [link, setLink] = useState<ConnectorLink | null>(null)
  const [expired, setExpired] = useState(false)
  const [known, setKnown] = useState<ReadonlyArray<string>>([])
  useEffect(() => {
    if (!link || expired) return
    const end = setTimeout(() => setExpired(true), Math.max(0, link.expiresAt - Date.now()))
    const tick = setInterval(() => void loadMePage(session).catch(() => {}), 4000)
    return () => {
      clearTimeout(end)
      clearInterval(tick)
    }
  }, [session, link, expired])
  // The link was used: the new computer is in the list, so the command can go.
  useEffect(() => {
    if (link && connectors.some((c) => !known.includes(c.id))) setLink(null)
  }, [link, connectors, known])
  const create = () =>
    session.call("connectors.createLink", {}).then(
      (l) => {
        setKnown(connectors.map((c) => c.id))
        setExpired(false)
        setLink(l)
      },
      () => {},
    )
  return { link, expired, create }
}

export const ComputersPage = () => {
  const { store } = useSessionState()
  const { link, expired, create } = useConnectLink()
  const t3 = isT3Desktop()
  return (
    <>
      {t3 ? (
        <section
          aria-label={t("connectT3")}
          className="rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] p-4"
        >
          <h3 className="flex items-center gap-2 text-[15px] font-semibold">
            <Icon name="laptop" size={18} />
            {t("connectT3")}
          </h3>
          <p className="mt-1 text-sm text-[var(--ink-2)]">{t("insideT3")}</p>
          {link ? (
            <LinkBox link={link} expired={expired} lead="" onNew={() => void create()} />
          ) : (
            <Button variant="primary" className="mt-3" onClick={() => void create()}>
              {t("getCommand")}
            </Button>
          )}
        </section>
      ) : null}
      <SettingsGroup label={t("me.computers")} hint={t("computersHint")}>
        {store.connectors.length === 0 ? (
          <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("me.noComputers")}</li>
        ) : (
          store.connectors.map((c) => (
            <SettingsRow
              key={c.id}
              lead={<Tile icon="laptop" color={c.online ? "#16a34a" : "#94a3b8"} size={36} />}
              label={
                <span className="flex items-center gap-2">
                  {c.name}
                  <StatusDot dot={c.online ? "online" : "offline"} size={8} />
                </span>
              }
              sub={t("me.computerLine", {
                version: c.t3Version,
                state: c.online
                  ? t("me.online")
                  : c.lastSeenAt
                    ? t("me.lastSeen", { time: rowTime(c.lastSeenAt, Date.now()) })
                    : t("me.neverConnected"),
              })}
              trailing={
                <Button
                  variant="danger"
                  aria-label={t("me.revokeNamed", { name: c.name })}
                  onClick={() => openSheet({ _tag: "ConfirmRevoke", connectorId: c.id, name: c.name })}
                >
                  {t("me.revoke")}
                </Button>
              }
            />
          ))
        )}
        {link && !t3 ? (
          <li className="px-3.5 py-3">
            <LinkBox link={link} expired={expired} lead={t("runThis")} onNew={() => void create()} />
          </li>
        ) : (
          <SettingsRow icon="plus" tone="accent" label={t("me.connect")} onClick={() => void create()} />
        )}
      </SettingsGroup>
    </>
  )
}

// ── Bots ────────────────────────────────────────────────────────────────────

const BotRow = ({ b }: { b: BotWithStatus }) => {
  const session = useSession()
  const { store } = useSessionState()
  const photo = usePhoto(b.bot)
  const st = store.botStatus[b.bot.id] ?? b.status
  const home = botHome(store, b.bot)
  const machine = home.computer ?? t("common.ownersComputer")
  return (
    <SettingsRow
      lead={<Avatar name={b.bot.displayName} color="#4f46e5" bot size={36} dot={botDot(store, b)} photo={photo} />}
      label={
        <span className="flex items-center gap-2">
          {b.bot.displayName}
          <BotBadge />
          <span dir="ltr" className="truncate text-xs font-normal text-[var(--muted)] max-sm:hidden">
            {`@${b.bot.handle}`}
          </span>
        </span>
      }
      sub={`${botStateWords(st.state, st.detail)} · ${t("runsOn", { machine, project: home.project ?? t("runner.ownFolder") })}`}
      trailing={
        <span className="flex shrink-0 gap-1.5">
          <Button
            variant="ghost"
            onClick={() =>
              void session.call("bots.openChat", { botId: b.bot.id }).then(
                (c) => navigate(conversationHref(c.id)),
                () => {},
              )
            }
          >
            {t("home.chat")}
          </Button>
          <Button
            variant="secondary"
            aria-label={t("botSettingsOf", { name: b.bot.displayName })}
            onClick={() => openSheet({ _tag: "BotSettings", botId: b.bot.id })}
          >
            {t("me.settings")}
          </Button>
        </span>
      }
    />
  )
}

export const BotsPage = () => {
  const { store } = useSessionState()
  return (
    <SettingsGroup label={t("me.bots")}>
      {store.bots.length === 0 ? (
        <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("me.noBots")}</li>
      ) : (
        store.bots.map((b) => <BotRow key={b.bot.id} b={b} />)
      )}
      {store.myServer.canCreateBots ? (
        <SettingsRow icon="plus" tone="accent" label={t("me.newBot")} onClick={() => openNewBot()} />
      ) : null}
      {store.myServer.canCreateBots ? (
        <SettingsRow
          icon="search"
          label={t("gal.gallery")}
          sub={t("gal.galleryHint")}
          chevron="always"
          onClick={() => openSheet({ _tag: "NewBot", pages: [{ _tag: "gallery" }] })}
        />
      ) : null}
    </SettingsGroup>
  )
}

// ── Security ────────────────────────────────────────────────────────────────

export const SecurityPage = () => {
  const session = useSession()
  const { signOut, server, pickable } = useAuth()
  const [serverOpen, setServerOpen] = useState(false)
  const [sessions, reload] = useSessions()
  const others = sessions?.filter((x) => !x.current) ?? []
  const revoke = (f: () => Promise<void>) => void f().then(reload, () => {})
  return (
    <>
      <SettingsGroup title={`${t("privacy.security")} · ${t("password")}`}>
        <SettingsRow
          lead={<Tile icon="lock" color="#64748b" />}
          label={t("mySettings.changePassword")}
          sub={t("passwordHint")}
          ariaLabel={t("mySettings.changePassword")}
          onClick={() => openSheet({ _tag: "ChangePassword" })}
          chevron="always"
        />
      </SettingsGroup>
      <SettingsGroup title={t("activeSessions")} hint={t("sessionsHint")}>
        {sessions === null ? (
          <li role="status" className="px-3.5 py-3 text-sm text-[var(--muted)]">
            {t("common.loading")}
          </li>
        ) : (
          sessions.map((x) => {
            const device = x.device ?? t("mySettings.unknownDevice")
            return (
              <SettingsRow
                key={x.id}
                ariaLabel={device}
                lead={
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                      x.current ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "bg-[var(--surface-2)]",
                    )}
                  >
                    <Icon name="laptop" size={18} />
                  </span>
                }
                label={
                  <span className="flex items-center gap-2">
                    <span dir="auto" className="truncate">
                      {device}
                    </span>
                    {x.current ? (
                      <span className="shrink-0 rounded-md border border-[color-mix(in_srgb,var(--accent)_35%,transparent)] bg-[var(--accent-soft)] px-1.5 py-px text-[11px] font-medium whitespace-nowrap text-[var(--accent)]">
                        {t("mySettings.thisDevice")}
                      </span>
                    ) : null}
                  </span>
                }
                sub={t("mySettings.signedIn", { time: rowTime(x.createdAt, Date.now()) })}
                trailing={
                  <Button
                    variant={x.current ? "ghost" : "danger"}
                    aria-label={t("mySettings.signOutDevice", { device })}
                    onClick={() =>
                      x.current ? void signOut() : revoke(() => session.call("me.revokeSession", { sessionId: x.id }))
                    }
                  >
                    {t("common.signOut")}
                  </Button>
                }
              />
            )
          })
        )}
        {others.length > 0 ? (
          <SettingsRow
            icon="shieldOff"
            tone="danger"
            label={t("mySettings.signOutOthers")}
            onClick={() => revoke(() => session.call("me.revokeOtherSessions", {}))}
          />
        ) : null}
      </SettingsGroup>
      {pickable ? (
        <SettingsGroup title={t("server.title")} hint={t("server.signsOut")}>
          <SettingsRow
            lead={<Tile icon="globe" color="#0ea5e9" />}
            label={serverLabel(server)}
            sub={
              server?.kind === "real" ? (
                server.name ? (
                  <span dir="ltr">{hostOf(server.url)}</span>
                ) : undefined
              ) : (
                t("server.demoAbout")
              )
            }
            ariaLabel={t("server.change")}
            onClick={() => setServerOpen(true)}
            chevron="always"
          />
        </SettingsGroup>
      ) : null}
      <SettingsGroup label={t("common.signOut")} hint={t("thisDeviceSignOut")}>
        <SettingsRow icon="logout" tone="danger" label={t("common.signOut")} onClick={() => void signOut()} />
      </SettingsGroup>
      {serverOpen ? <ServerSheet open onClose={() => setServerOpen(false)} /> : null}
    </>
  )
}
