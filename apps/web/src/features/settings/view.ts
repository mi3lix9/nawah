import type { ConnectorLink } from "@nawah/contracts"
import { BotBadge, Button, Icon, type IconName, StatusDot, dotLabel, resolveLocale } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { LocalePref, Model } from "../../app/model.ts"
import {
  AppRoute,
  privacyKeyOf,
  type SettingsPage,
  settingsHref,
  settingsRoute,
  underSecurity,
} from "../../app/route.ts"
import { BlockedPage, ContactsPage, PrivacyKeyPage, PrivacySections } from "../privacy/view.ts"
import { botDot, botStateWords, rowTime, timeLabel } from "../../app/select.ts"
import { runsOn } from "../bot/view.ts"
import { type AllKey, t } from "../../i18n.ts"
import { BotAvatar, PersonAvatar } from "../group/photo.ts"
import { SettingsGroup, SettingsRow, Tile } from "./list.ts"
import { ProfilePage } from "./profile.ts"
import { ThemeSection } from "./theme.ts"

type H = Html.H<Message>

export const CommandBox = (h: H, model: Model, command: string) =>
  h.div.class("mt-3 flex items-center gap-2 rounded-lg bg-[var(--surface-2)] p-2 ps-3").children(
    h.code
      .class("min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap")
      .attrs({ "aria-label": t("me.connectorCommand"), dir: "ltr" })
      .children(command),
    Button(h, "secondary")
      .class("h-8 shrink-0 px-3")
      .on("click", Message.ClickedCopy({ text: command }))
      .children(Icon(h, model.ui.copied ? "check" : "copy", 15), model.ui.copied ? t("common.copied") : t("me.copy")),
  )

/** The connector command, until it expires; then a way to get a new one. */
const LinkBox = (h: H, model: Model, link: ConnectorLink, lead: string) =>
  model.ui.linkExpired
    ? h.div
        .class("mt-3 flex items-center gap-3")
        .children(
          h.p.attr("role", "status").class("text-sm text-[var(--ink-2)]").children(t("me.expired")),
          Button(h, "secondary").class("h-8 px-3").on("click", Message.ClickedConnect()).children(t("me.newCommand")),
        )
    : h.div.children(
        h.p
          .class("text-sm text-[var(--ink-2)]")
          .children(`${lead ? `${lead} ` : ""}${t("codeWorksOnce", { time: timeLabel(link.expiresAt) })}`),
        CommandBox(h, model, link.command),
      )

type Me = NonNullable<Model["store"]["me"]>

/** The sections of the list, in order; words are looked up at render, in the running language. Profile is the
 *  account card at the top, not a row. */
const SECTIONS: ReadonlyArray<
  readonly [AllKey, ReadonlyArray<readonly [SettingsPage, AllKey, IconName, /** tile color */ string]>]
> = [
  [
    "mySettings.app",
    [
      ["chat", "home.chat", "chat", "#3b82f6"],
      ["language", "me.language", "globe", "#8b5cf6"],
    ],
  ],
  [
    "mySettings.botsSection",
    [
      ["computers", "me.computers", "laptop", "#f97316"],
      ["bots", "me.bots", "bot", "#14b8a6"],
    ],
  ],
  [
    "mySettings.account",
    [
      ["contacts", "contacts.title", "contacts", "#f59e0b"],
      ["security", "privacy.title", "shield", "#64748b"],
    ],
  ],
]
/** The one line under each page's title. */
const ABOUT: Partial<Record<SettingsPage, AllKey>> = {
  chat: "aboutChat",
  language: "aboutLanguage",
  computers: "aboutComputers",
  bots: "aboutBots",
  security: "privacy.about",
  contacts: "contacts.about",
  blocked: "blocked.hint",
}
const titleOf = (page: SettingsPage) => {
  const key = privacyKeyOf(page)
  if (key) return t(`privacy.key.${key}`)
  if (page === "blocked") return t("blocked.title")
  return t(SECTIONS.flatMap(([, items]) => items).find(([p]) => p === page)?.[1] ?? "mySettings.profile")
}

const statusOf = (model: Model, me: Me) => model.store.presence[me.person.id] ?? me.status
const statusLine = (model: Model, me: Me) => {
  const status = statusOf(model, me)
  const custom = status.custom ? `${status.custom.emoji ?? ""} ${status.custom.text ?? ""}`.trim() : ""
  return [dotLabel(status.dnd ? "dnd" : status.presence), custom].filter(Boolean).join(" · ")
}

const MeAvatar = (h: H, model: Model, me: Me, size: number) => {
  const s = statusOf(model, me)
  return PersonAvatar(h, model, me.person, { size, dot: s.dnd ? "dnd" : s.presence })
}

const SectionList = (h: H, model: Model, me: Me, shown: SettingsPage) =>
  h.div.class("flex flex-col gap-5 px-3 pt-5 pb-8").children(
    h.h1.class("px-2 text-xl font-semibold tracking-tight").children(t("tabs.settings")),
    h.a
      .attrs({
        href: settingsHref("profile"),
        "aria-label": t("profileOf", { name: me.person.displayName }),
        "aria-current": shown === "profile" ? "page" : undefined,
      })
      .class(
        "flex items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3 shadow-xs transition-colors hover:bg-[var(--hover)]",
        shown === "profile" && "md:border-[var(--ink-2)]",
      )
      .children(
        MeAvatar(h, model, me, 44),
        h.span
          .class("min-w-0 flex-1")
          .children(
            h.span
              .attr("dir", "auto")
              .class("block truncate text-[15px] font-semibold")
              .children(me.person.displayName),
            h.span
              .class("block truncate text-xs text-[var(--muted)]")
              .children(h.span.attr("dir", "ltr").children(`@${me.person.handle}`), ` · ${statusLine(model, me)}`),
          ),
        h.span
          .attr("aria-hidden", "true")
          .class("inline-flex text-[var(--muted)] rtl:-scale-x-100")
          .children(Icon(h, "chevronRight", 16)),
      ),
    SECTIONS.map(([section, items]) =>
      h.section
        .key(section)
        .attr("aria-label", t(section))
        .children(
          h.h3.class("px-2 pb-1 text-xs font-medium text-[var(--muted)]").children(t(section)),
          h.ul.class("flex flex-col gap-0.5").children(
            items.map(([p, title, icon, color]) => {
              const on = shown === p || (p === "security" && underSecurity(shown))
              return h.li.key(p).children(
                h.a
                  .attrs({ href: settingsHref(p), "aria-current": on ? "page" : undefined })
                  .class(
                    "flex h-10 items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-[var(--hover)]",
                    on && "md:bg-[var(--hover)] md:font-medium",
                  )
                  .children(
                    Tile(h, icon, color, 26),
                    h.span.class("min-w-0 flex-1 truncate").children(t(title)),
                    h.span
                      .attr("aria-hidden", "true")
                      .class("inline-flex text-[var(--muted)] md:hidden rtl:-scale-x-100")
                      .children(Icon(h, "chevronRight", 16)),
                  ),
              )
            }),
          ),
        ),
    ),
  )

/** Which page shows: /settings and /me land on Profile; Status moved to the account menu, its old page opens Profile. */
const shownPage = (model: Model): SettingsPage => {
  const page = settingsRoute(model.route)?.page ?? null
  return page === null || page === "status" ? "profile" : page
}

/** The section list: the second column of the sidebar card (desktop), or the whole screen at /settings (phone). */
export const SettingsNav = (h: H, model: Model) => {
  const me = model.store.me
  return h.nav
    .attr("aria-label", t("tabs.settings"))
    .class("min-h-0 flex-1 overflow-y-auto")
    .children(me ? SectionList(h, model, me, shownPage(model)) : null)
}

/** One Settings page (SPEC §10.3); its list is SettingsNav, beside it in the sidebar card. */
export const SettingsView = (h: H, model: Model, o: { readonly t3: boolean }) => {
  const me = model.store.me
  if (!me) return h.p.attr("role", "status").class("p-6 text-sm text-[var(--muted)]").children(t("common.loading"))
  const shown = shownPage(model)
  const about = ABOUT[shown]
  return h.section
    .attr("aria-label", titleOf(shown))
    .class("min-h-0 min-w-0 flex-1 overflow-y-auto")
    .children(
      h.div.class("mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-4 pb-10 md:px-10 md:pt-10").children(
        h.header.class("flex items-start gap-2 border-b border-[var(--rule)] pb-5").children(
          underSecurity(shown)
            ? // A page inside Privacy and Security goes back to it, on every width.
              h.a
                .attrs({ href: settingsHref("security"), "aria-label": t("privacy.title") })
                .class("-ms-2 rounded-md p-2 hover:bg-[var(--hover)]")
                .children(Icon(h, "back", 20))
            : h.a
                .attrs({ href: AppRoute.Settings.href(), "aria-label": t("backToSettings") })
                .class("-ms-2 rounded-md p-2 hover:bg-[var(--hover)] md:hidden")
                .children(Icon(h, "back", 20)),
          h.div
            .class("min-w-0")
            .children(
              h.h2.class("text-xl font-semibold tracking-tight md:text-2xl").children(titleOf(shown)),
              about ? h.p.class("mt-1 text-sm text-[var(--muted)]").children(t(about)) : null,
            ),
        ),
        Page(h, model, me, shown, o.t3),
      ),
    )
}

const Page = (h: H, model: Model, me: Me, page: SettingsPage, t3: boolean) => {
  switch (page) {
    case "profile":
    case "status":
      return ProfilePage(h, model, me)
    case "chat":
      return ThemeSection(h, model)
    case "language":
      return LanguagePage(h, model)
    case "computers":
      return ComputersPage(h, model, t3)
    case "bots":
      return BotsPage(h, model)
    case "security":
      return [...PrivacySections(h, model), ...SecurityPage(h, model)]
    case "contacts":
      return ContactsPage(h, model)
    case "blocked":
      return BlockedPage(h, model)
    default: {
      const key = privacyKeyOf(page)
      return key ? PrivacyKeyPage(h, model, key) : null
    }
  }
}

/** The language is read once at startup, so a new choice saves and reloads the page. */
const LanguagePage = (h: H, model: Model) => {
  const device = resolveLocale(null, typeof navigator === "undefined" ? [] : navigator.languages)
  const options = [
    // Each language in its own words, so anyone can find theirs; the sub line is in the running language.
    ["system", t("me.system"), t("langDevice", { lang: device === "ar" ? "العربية" : "English" })],
    ["en", "English", t("langEnglish")],
    ["ar", "العربية", t("langArabic")],
  ] as const
  return h.section.children(
    h.ul
      .attrs({ role: "radiogroup", "aria-label": t("me.language") })
      .class("overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs")
      .children(
        options.map(([v, words, sub]) => {
          const on = model.ui.locale === v
          return h.li
            .key(v)
            .class("border-b border-[var(--rule)] last:border-b-0")
            .children(
              h.button
                .attrs({ type: "button", role: "radio", "aria-checked": on ? "true" : "false", "aria-label": words })
                .class(
                  "flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-start transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
                )
                .on("click", Message.ChangedLocale({ locale: v as LocalePref }))
                .children(
                  h.span.class("min-w-0 flex-1").children(
                    h.span.attr("dir", "auto").class("block text-[15px] font-medium").children(words),
                    // "English / English" says nothing twice: no sub line when it is the name itself.
                    sub === words
                      ? null
                      : h.span.attr("dir", "auto").class("block truncate text-xs text-[var(--muted)]").children(sub),
                  ),
                  h.span
                    .attr("aria-hidden", "true")
                    .class(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                      on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
                    )
                    .children(on ? Icon(h, "check", 13) : null),
                ),
            )
        }),
      ),
    h.p.class("px-1 pt-2 text-xs text-[var(--muted)]").children(t("languageHint")),
  )
}

const ComputersPage = (h: H, model: Model, t3: boolean) => {
  const link = model.ui.link
  return [
    t3
      ? h.section
          .attr("aria-label", t("connectT3"))
          .class("rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] p-4")
          .children(
            h.h3
              .class("flex items-center gap-2 text-[15px] font-semibold")
              .children(Icon(h, "laptop", 18), t("connectT3")),
            h.p.class("mt-1 text-sm text-[var(--ink-2)]").children(t("insideT3")),
            link
              ? LinkBox(h, model, link, "")
              : Button(h, "primary").class("mt-3").on("click", Message.ClickedConnect()).children(t("getCommand")),
          )
      : null,
    SettingsGroup(
      h,
      { label: t("me.computers"), hint: t("computersHint") },
      model.store.connectors.length === 0
        ? h.li.class("px-3.5 py-3 text-sm text-[var(--muted)]").children(t("me.noComputers"))
        : model.store.connectors.map((c) =>
            SettingsRow(h, {
              key: c.id,
              lead: Tile(h, "laptop", c.online ? "#16a34a" : "#94a3b8", 36),
              label: h.span
                .class("flex items-center gap-2")
                .children(c.name, StatusDot(h, c.online ? "online" : "offline", 8)),
              sub: t("me.computerLine", {
                version: c.t3Version,
                state: c.online
                  ? t("me.online")
                  : c.lastSeenAt
                    ? t("me.lastSeen", { time: rowTime(c.lastSeenAt, Date.now()) })
                    : t("me.neverConnected"),
              }),
              trailing: Button(h, "danger")
                .class("h-8 px-3")
                .attr("aria-label", t("me.revokeNamed", { name: c.name }))
                .on("click", Message.ClickedRevoke({ connectorId: c.id }))
                .children(t("me.revoke")),
            }),
          ),
      link && !t3
        ? h.li
            .key("link")
            .class("px-3.5 py-3")
            .children(LinkBox(h, model, link, t("runThis")))
        : SettingsRow(h, {
            key: "connect",
            icon: "plus",
            tone: "accent",
            label: t("me.connect"),
            onClick: Message.ClickedConnect(),
          }),
    ),
  ]
}

const BotsPage = (h: H, model: Model) =>
  SettingsGroup(
    h,
    { label: t("me.bots") },
    model.store.bots.length === 0
      ? h.li.class("px-3.5 py-3 text-sm text-[var(--muted)]").children(t("me.noBots"))
      : model.store.bots.map((b) => {
          const st = model.store.botStatus[b.bot.id] ?? b.status
          return SettingsRow(h, {
            key: b.bot.id,
            lead: BotAvatar(h, model, b.bot, { size: 36, dot: botDot(model.store, b) }),
            label: h.span
              .class("flex items-center gap-2")
              .children(
                b.bot.displayName,
                BotBadge(h),
                h.span
                  .attr("dir", "ltr")
                  .class("truncate text-xs font-normal text-[var(--muted)] max-sm:hidden")
                  .children(`@${b.bot.handle}`),
              ),
            sub: `${botStateWords(st.state, st.detail)} · ${runsOn(model, b)}`,
            trailing: h.span.class("flex shrink-0 gap-1.5").children(
              Button(h, "ghost")
                .class("h-8 px-3")
                .on("click", Message.ClickedOpenBotChat({ botId: b.bot.id }))
                .children(t("home.chat")),
              Button(h, "secondary")
                .class("h-8 px-3")
                .attr("aria-label", t("botSettingsOf", { name: b.bot.displayName }))
                .on("click", Message.ClickedBotSettings({ botId: b.bot.id }))
                .children(t("me.settings")),
            ),
          })
        }),
    SettingsRow(h, {
      key: "new",
      icon: "plus",
      tone: "accent",
      label: t("me.newBot"),
      onClick: Message.ClickedNew({ kind: "bot" }),
    }),
  )

const SecurityPage = (h: H, model: Model) => {
  const sessions = model.ui.sessions
  const others = sessions?.filter((x) => !x.current) ?? []
  return [
    SettingsGroup(
      h,
      { title: `${t("privacy.security")} · ${t("password")}` },
      SettingsRow(h, {
        key: "password",
        lead: Tile(h, "lock", "#64748b"),
        label: t("mySettings.changePassword"),
        sub: t("passwordHint"),
        ariaLabel: t("mySettings.changePassword"),
        onClick: Message.ClickedChangePassword(),
        chevron: "always",
      }),
    ),
    SettingsGroup(
      h,
      { title: t("activeSessions"), hint: t("sessionsHint") },
      sessions === null
        ? h.li.attr("role", "status").class("px-3.5 py-3 text-sm text-[var(--muted)]").children(t("common.loading"))
        : sessions.map((x) => {
            const device = x.device ?? t("mySettings.unknownDevice")
            return SettingsRow(h, {
              key: x.id,
              ariaLabel: device,
              lead: h.span
                .class(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                  x.current ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "bg-[var(--surface-2)]",
                )
                .children(Icon(h, "laptop", 18)),
              label: h.span
                .class("flex items-center gap-2")
                .children(
                  h.span.attr("dir", "auto").class("truncate").children(device),
                  x.current
                    ? h.span
                        .class(
                          "shrink-0 rounded-md border border-[color-mix(in_srgb,var(--accent)_35%,transparent)] bg-[var(--accent-soft)] px-1.5 py-px text-[11px] font-medium whitespace-nowrap text-[var(--accent)]",
                        )
                        .children(t("mySettings.thisDevice"))
                    : null,
                ),
              sub: t("mySettings.signedIn", { time: rowTime(x.createdAt, Date.now()) }),
              trailing: Button(h, x.current ? "ghost" : "danger")
                .class("h-8 px-3")
                .attr("aria-label", t("mySettings.signOutDevice", { device }))
                .on("click", Message.ClickedRevokeSession({ sessionId: x.id }))
                .children(t("common.signOut")),
            })
          }),
      others.length > 0
        ? SettingsRow(h, {
            key: "others",
            icon: "shieldOff",
            tone: "danger",
            label: t("mySettings.signOutOthers"),
            onClick: Message.ClickedRevokeOtherSessions(),
          })
        : null,
    ),
    SettingsGroup(
      h,
      { key: "sign-out", label: t("common.signOut"), hint: t("thisDeviceSignOut") },
      SettingsRow(h, {
        key: "sign-out",
        icon: "logout",
        tone: "danger",
        label: t("common.signOut"),
        onClick: Message.ClickedSignOut(),
      }),
    ),
  ]
}
