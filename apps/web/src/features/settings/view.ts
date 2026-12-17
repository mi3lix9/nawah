import { clearAfterWords } from "@nawah/client"
import type { ConnectorLink } from "@nawah/contracts"
import { BotBadge, Button, Icon, type IconName, StatusDot, dotLabel } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type LocalePref, type Model } from "../../app/model.ts"
import { AppRoute, type SettingsPage, settingsHref, settingsRoute } from "../../app/route.ts"
import { botDot, botStateWords, rowTime, timeLabel } from "../../app/select.ts"
import { runsOn } from "../bot/view.ts"
import { type AllKey, t } from "../../i18n.ts"
import { BotAvatar, PersonAvatar, PhotoButtons, PhotoError } from "../group/photo.ts"
import { ThemeSection } from "./theme.ts"

type H = Html.H<Message>

const Panel = (h: H) => h.div.class("rounded-2xl border border-[var(--rule)] p-4")

const alert = (h: H, text: string | null) =>
  text ? h.p.attr("role", "alert").class("rounded-xl bg-[var(--warn-soft)] p-3 text-sm").children(text) : null

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const EMOJI = ["🗓️", "🍽️", "🤒", "🌴", "🎧", "🚀"]

export const CommandBox = (h: H, model: Model, command: string) =>
  h.div.class("mt-3 flex items-center gap-2 rounded-xl bg-[var(--surface-2)] p-2 ps-3").children(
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

/** The sections of the list, in order; words are looked up at render, in the running language. */
const SECTIONS: ReadonlyArray<readonly [AllKey, ReadonlyArray<readonly [SettingsPage, AllKey, IconName]>]> = [
  [
    "mySettings.you",
    [
      ["profile", "mySettings.profile", "user"],
      ["status", "me.status", "smile"],
    ],
  ],
  [
    "mySettings.app",
    [
      ["chat", "home.chat", "chat"],
      ["language", "me.language", "globe"],
    ],
  ],
  [
    "mySettings.botsSection",
    [
      ["computers", "me.computers", "laptop"],
      ["bots", "me.bots", "bot"],
    ],
  ],
  ["mySettings.account", [["security", "mySettings.security", "shield"]]],
]
const titleOf = (page: SettingsPage) => t(SECTIONS.flatMap(([, items]) => items).find(([p]) => p === page)![1])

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
  h.div.class("flex flex-col gap-4 px-3 pt-5 pb-6").children(
    h.h1.class("px-2 text-2xl font-bold tracking-tight").children(t("tabs.settings")),
    h.a
      .attrs({ href: settingsHref("profile"), "aria-label": t("profileOf", { name: me.person.displayName }) })
      .class("flex items-center gap-3 rounded-2xl bg-[var(--surface)] p-3 hover:bg-[var(--hover)]")
      .children(
        MeAvatar(h, model, me, 52),
        h.div
          .class("min-w-0 flex-1")
          .children(
            h.p
              .class("truncate text-[17px] font-semibold")
              .children(h.span.attr("dir", "auto").children(me.person.displayName)),
            h.p
              .class("truncate text-sm text-[var(--muted)]")
              .children(h.span.attr("dir", "ltr").children(`@${me.person.handle}`)),
            h.p.class("truncate text-xs text-[var(--muted)]").children(statusLine(model, me)),
          ),
      ),
    SECTIONS.map(([section, items]) =>
      h.section
        .key(section)
        .attr("aria-label", t(section))
        .children(
          h.h2
            .class("px-2 pb-1 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase")
            .children(t(section)),
          h.ul.children(
            items.map(([page, title, icon]) =>
              h.li.key(page).children(
                h.a
                  .attrs({ href: settingsHref(page), "aria-current": shown === page ? "page" : undefined })
                  .class(
                    "flex items-center gap-3 rounded-xl px-2.5 py-2 text-[15px] hover:bg-[var(--hover)]",
                    shown === page && "md:bg-[var(--selected)] md:font-semibold md:hover:bg-[var(--selected)]",
                  )
                  .children(
                    h.span
                      .class("flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-2)]")
                      .children(Icon(h, icon, 17)),
                    t(title),
                    h.span.attr("aria-hidden", "true").class("ms-auto text-[var(--muted)] md:hidden").children("›"),
                  ),
              ),
            ),
          ),
        ),
    ),
  )

/** Settings: the section list beside the page (desktop), or one of them (phone, SPEC §10.3). */
export const SettingsView = (h: H, model: Model, o: { readonly t3: boolean }) => {
  const me = model.store.me
  if (!me) return h.p.attr("role", "status").class("p-6 text-sm text-[var(--muted)]").children(t("common.loading"))
  const page = settingsRoute(model.route)?.page ?? null
  const shown = page ?? "profile"
  return h.div.class("flex min-h-0 flex-1").children(
    h.nav
      .attr("aria-label", t("tabs.settings"))
      .class(
        "w-72 shrink-0 overflow-y-auto border-e border-[var(--rule)] max-md:w-full max-md:border-e-0",
        page !== null && "max-md:hidden",
      )
      .children(SectionList(h, model, me, shown)),
    h.section
      .attr("aria-label", titleOf(shown))
      .class("min-h-0 min-w-0 flex-1 overflow-y-auto", page === null && "max-md:hidden")
      .children(
        h.div.class("mx-auto flex max-w-2xl flex-col gap-4 p-5").children(
          h.header.class("flex items-center gap-2").children(
            h.a
              .attrs({ href: AppRoute.Settings.href(), "aria-label": t("backToSettings") })
              .class("-ms-2 rounded-full p-2 hover:bg-[var(--hover)] md:hidden")
              .children(Icon(h, "back", 20)),
            h.h2.class("text-xl font-bold").children(titleOf(shown)),
          ),
          Page(h, model, me, shown, o.t3),
        ),
      ),
  )
}

const Page = (h: H, model: Model, me: Me, page: SettingsPage, t3: boolean) => {
  switch (page) {
    case "profile":
      return ProfilePage(h, model, me)
    case "status":
      return StatusPage(h, model, me)
    case "chat":
      return ThemeSection(h, model)
    case "language":
      return LanguagePage(h, model)
    case "computers":
      return ComputersPage(h, model, t3)
    case "bots":
      return BotsPage(h, model)
    case "security":
      return SecurityPage(h, model)
  }
}

/** The language is read once at startup, so a new choice saves and reloads the page. */
const LanguagePage = (h: H, model: Model) =>
  h.div
    .class("flex gap-2")
    .attrs({ role: "radiogroup", "aria-label": t("me.language") })
    .children(
      (
        [
          ["system", t("me.system"), Icon(h, "laptop", 16)],
          // Each language in its own words, so anyone can find theirs.
          ["en", "English", null],
          ["ar", "العربية", null],
        ] as const
      ).map(([v, words, icon]) =>
        h.button
          .attrs({ type: "button", role: "radio", "aria-checked": model.ui.locale === v ? "true" : "false" })
          .class(
            "flex flex-1 items-center justify-center gap-2 rounded-xl border py-2.5 text-sm",
            model.ui.locale === v
              ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
              : "border-[var(--rule)] hover:bg-[var(--hover)]",
          )
          .on("click", Message.ChangedLocale({ locale: v as LocalePref }))
          .children(icon, words),
      ),
    )

const ProfilePage = (h: H, model: Model, me: Me) => {
  const name = model.ui.profileName ?? me.person.displayName
  const trimmed = name.trim()
  return [
    h.div
      .attrs({ role: "group", "aria-label": t("photo") })
      .class("flex flex-wrap items-center gap-5")
      .children(
        PersonAvatar(h, model, me.person, { size: 112, alt: t("myPhoto") }),
        PhotoButtons(
          h,
          (files) => Message.PickedAccountPhoto({ botId: null, files }),
          me.person.photoUpdatedAt !== null ? Message.ClickedRemoveAccountPhoto({ botId: null }) : null,
        ),
      ),
    PhotoError(h, model.ui.photoError?.botId === null ? model.ui.photoError.reason : null),
    alert(h, model.ui.profileError),
    h.form
      .attr("aria-label", t("mySettings.name"))
      .class("flex items-end gap-2")
      .on("submit", Message.SubmittedProfileName(), { preventDefault: true })
      .children(
        h.label.class("flex flex-1 flex-col gap-1 text-sm font-medium").children(
          t("mySettings.name"),
          h.input
            .attrs({ "aria-label": t("displayName"), maxlength: "60", autocomplete: "name", dir: "auto" })
            .class(field)
            .value(name)
            .on("input", ({ value }) => Message.ChangedProfileName({ value })),
        ),
        Button(h, "primary")
          .attrs({ type: "submit", "aria-label": t("settings.saveName") })
          .disabled(
            trimmed === "" ||
              trimmed.length > 60 ||
              trimmed === me.person.displayName ||
              model.ui.busy.includes(Busy.saveProfile),
          )
          .children(t("common.save")),
      ),
    h.div.children(
      h.p.class("text-sm font-medium").children(t("mySettings.handle")),
      h.p.class("text-[15px]").children(h.span.attr("dir", "ltr").children(`@${me.person.handle}`)),
      h.p.class("text-xs text-[var(--muted)]").children(t("mySettings.handleNote")),
    ),
  ]
}

const StatusPage = (h: H, model: Model, me: Me) => {
  const status = statusOf(model, me)
  const s = model.ui.status
  return Panel(h).children(
    h.div
      .class("mb-3 flex flex-wrap items-center gap-2")
      .children(
        h.span
          .class("inline-flex items-center gap-2 rounded-full bg-[var(--surface-2)] px-3 py-1.5 text-sm")
          .children(
            StatusDot(h, status.dnd ? "dnd" : status.presence),
            status.dnd ? t("presence.dnd") : t("me.automatic", { presence: dotLabel(status.presence) }),
          ),
        h.label
          .class("ms-auto inline-flex items-center gap-2 text-sm")
          .children(
            h.input.attr("type", "checkbox").checked(status.dnd).on("change", Message.ToggledDnd()),
            t("presence.dnd"),
          ),
      ),
    status.custom
      ? h.div
          .class("mb-3 flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm")
          .children(
            h.span.attr("dir", "auto").children(`${status.custom.emoji ?? ""} ${status.custom.text ?? ""}`.trim()),
            status.custom.until
              ? h.span
                  .class("text-xs text-[var(--muted)]")
                  .children(t("me.clearsAt", { time: timeLabel(status.custom.until) }))
              : null,
            Button(h, "ghost")
              .class("ms-auto h-7 px-2 text-xs")
              .on("click", Message.ClickedClearStatus())
              .children(t("me.clear")),
          )
      : null,
    h.form
      .attr("aria-label", t("me.customStatus"))
      .class("flex flex-col gap-2")
      .on("submit", Message.SubmittedStatus(), { preventDefault: true })
      .children(
        h.div
          .class("flex flex-wrap gap-1")
          .attrs({ role: "group", "aria-label": t("me.emoji") })
          .children(
            EMOJI.map((e) =>
              h.button
                .attrs({
                  type: "button",
                  "aria-label": t("me.emojiNamed", { emoji: e }),
                  "aria-pressed": s.emoji === e ? "true" : "false",
                })
                .class("h-9 w-9 rounded-xl text-lg hover:bg-[var(--hover)]", s.emoji === e && "bg-[var(--selected)]")
                .on("click", Message.ChangedStatusField({ field: "emoji", value: s.emoji === e ? "" : e }))
                .children(e),
            ),
          ),
        h.div.class("flex gap-2").children(
          h.input
            .attrs({ "aria-label": t("me.statusEmoji"), placeholder: "🙂", maxlength: "4" })
            .class(field, "w-16 text-center")
            .value(s.emoji)
            .on("input", ({ value }) => Message.ChangedStatusField({ field: "emoji", value })),
          h.input
            .attrs({
              "aria-label": t("me.statusText"),
              placeholder: t("me.statusPlaceholder"),
              maxlength: "100",
              dir: "auto",
            })
            .class(field)
            .value(s.text)
            .on("input", ({ value }) => Message.ChangedStatusField({ field: "text", value })),
        ),
        h.div.class("flex items-center gap-2").children(
          h.label.class("flex flex-1 items-center gap-2 text-sm whitespace-nowrap text-[var(--ink-2)]").children(
            t("me.clearAfter"),
            h.select
              .attr("aria-label", t("me.clearAfter"))
              .class(field, "w-auto")
              .on("change", ({ value }) =>
                Message.ChangedClearAfter({ value: clearAfterWords().find(([k]) => k === value)?.[0] ?? "never" }),
              )
              .children(
                clearAfterWords().map(([k, w]) =>
                  h.option
                    .attr("value", k)
                    .selected(s.clearAfter === k)
                    .children(w),
                ),
              ),
          ),
          Button(h, "primary")
            .attr("type", "submit")
            .disabled(s.emoji === "" && s.text === "")
            .children(t("me.setStatus")),
        ),
      ),
  )
}

const ComputersPage = (h: H, model: Model, t3: boolean) => {
  const link = model.ui.link
  return [
    t3
      ? h.section
          .attr("aria-label", t("connectT3"))
          .class("rounded-2xl border border-[var(--accent)] bg-[var(--accent-soft)] p-4")
          .children(
            h.h2
              .class("flex items-center gap-2 text-[15px] font-semibold")
              .children(Icon(h, "laptop", 18), t("connectT3")),
            h.p.class("mt-1 text-sm text-[var(--ink-2)]").children(t("insideT3")),
            link
              ? LinkBox(h, model, link, "")
              : Button(h, "primary").class("mt-3").on("click", Message.ClickedConnect()).children(t("getCommand")),
          )
      : null,
    Panel(h).children(
      model.store.connectors.length === 0
        ? h.p.class("text-sm text-[var(--muted)]").children(t("me.noComputers"))
        : h.ul.class("flex flex-col divide-y divide-[var(--rule)]").children(
            model.store.connectors.map((c) =>
              h.li
                .key(c.id)
                .class("flex items-center gap-3 py-2.5")
                .children(
                  h.span
                    .class("flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-2)]")
                    .children(Icon(h, "laptop", 20)),
                  h.div.class("min-w-0 flex-1").children(
                    h.p
                      .class("flex items-center gap-2 font-medium")
                      .children(c.name, StatusDot(h, c.online ? "online" : "offline", 8)),
                    h.p.class("text-xs text-[var(--muted)]").children(
                      t("me.computerLine", {
                        version: c.t3Version,
                        state: c.online
                          ? t("me.online")
                          : c.lastSeenAt
                            ? t("me.lastSeen", { time: rowTime(c.lastSeenAt, Date.now()) })
                            : t("me.neverConnected"),
                      }),
                    ),
                  ),
                  Button(h, "danger")
                    .class("h-8 px-3")
                    .attr("aria-label", t("me.revokeNamed", { name: c.name }))
                    .on("click", Message.ClickedRevoke({ connectorId: c.id }))
                    .children(t("me.revoke")),
                ),
            ),
          ),
      h.div.class("mt-3").children(
        link && !t3
          ? LinkBox(h, model, link, t("runThis"))
          : Button(h, "secondary")
              .on("click", Message.ClickedConnect())
              .children(Icon(h, "plus", 16), t("me.connect")),
      ),
    ),
  ]
}

const BotsPage = (h: H, model: Model) =>
  Panel(h).children(
    model.store.bots.length === 0
      ? h.p.class("text-sm text-[var(--muted)]").children(t("me.noBots"))
      : h.ul.class("flex flex-col divide-y divide-[var(--rule)]").children(
          model.store.bots.map((b) => {
            const st = model.store.botStatus[b.bot.id] ?? b.status
            return h.li
              .key(b.bot.id)
              .class("flex items-center gap-3 py-2.5")
              .children(
                BotAvatar(h, model, b.bot, { size: 40, dot: botDot(model.store, b) }),
                h.div
                  .class("min-w-0 flex-1")
                  .children(
                    h.p
                      .class("flex items-center gap-2 font-medium")
                      .children(
                        b.bot.displayName,
                        BotBadge(h),
                        h.span
                          .attr("dir", "ltr")
                          .class("text-xs font-normal text-[var(--muted)]")
                          .children(`@${b.bot.handle}`),
                      ),
                    h.p
                      .class("truncate text-xs text-[var(--muted)]")
                      .children(`${botStateWords(st.state, st.detail)} · ${runsOn(model, b)}`),
                  ),
                Button(h, "ghost")
                  .class("h-8 px-3")
                  .on("click", Message.ClickedOpenBotChat({ botId: b.bot.id }))
                  .children(t("home.chat")),
                Button(h, "secondary")
                  .class("h-8 px-3")
                  .attr("aria-label", t("botSettingsOf", { name: b.bot.displayName }))
                  .on("click", Message.ClickedBotSettings({ botId: b.bot.id }))
                  .children(t("me.settings")),
              )
          }),
        ),
    h.button
      .attr("type", "button")
      .on("click", Message.ClickedNew({ kind: "bot" }))
      .class(
        "mt-3 inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--rule-strong)] px-4 text-sm font-medium hover:bg-[var(--hover)]",
      )
      .children(Icon(h, "plus", 16), t("me.newBot")),
  )

const SecurityPage = (h: H, model: Model) => {
  const pw = model.ui.password
  const sessions = model.ui.sessions
  const others = sessions?.filter((x) => !x.current) ?? []
  const pwField = (f: "current" | "next" | "confirm", label: string, autocomplete: string) =>
    h.label.class("flex flex-col gap-1 text-sm font-medium").children(
      label,
      h.input
        .attrs({ type: "password", "aria-label": label, autocomplete, minlength: f === "current" ? undefined : "8" })
        .class(field)
        .value(pw[f])
        .on("input", ({ value }) => Message.ChangedPasswordField({ field: f, value })),
    )
  return [
    h.section.attr("aria-label", t("mySettings.changePassword")).children(
      Panel(h).children(
        h.h3.class("mb-3 text-[15px] font-semibold").children(t("mySettings.changePassword")),
        h.form
          .attr("aria-label", t("mySettings.changePassword"))
          .class("flex flex-col gap-3")
          .on("submit", Message.SubmittedPassword(), { preventDefault: true })
          .children(
            pwField("current", t("mySettings.currentPassword"), "current-password"),
            pwField("next", t("mySettings.newPassword"), "new-password"),
            pwField("confirm", t("mySettings.confirmPassword"), "new-password"),
            alert(h, pw.error),
            h.p.class("text-xs text-[var(--muted)]").children(t("passwordHint")),
            Button(h, "primary")
              .class("self-start")
              .attr("type", "submit")
              .disabled(model.ui.busy.includes(Busy.changePassword))
              .children(t("mySettings.changePassword")),
          ),
      ),
    ),
    h.section.attr("aria-label", t("activeSessions")).children(
      Panel(h).children(
        h.h3.class("mb-1 text-[15px] font-semibold").children(t("activeSessions")),
        sessions === null
          ? h.p.attr("role", "status").class("text-sm text-[var(--muted)]").children(t("common.loading"))
          : h.ul.class("flex flex-col divide-y divide-[var(--rule)]").children(
              sessions.map((x) => {
                const device = x.device ?? t("mySettings.unknownDevice")
                return h.li
                  .key(x.id)
                  .attr("aria-label", device)
                  .class("flex items-center gap-3 py-2.5")
                  .children(
                    h.span
                      .class("flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-2)]")
                      .children(Icon(h, "laptop", 20)),
                    h.div
                      .class("min-w-0 flex-1")
                      .children(
                        h.p
                          .class("flex items-center gap-2 font-medium")
                          .children(
                            h.span.attr("dir", "auto").class("truncate").children(device),
                            x.current
                              ? h.span
                                  .class(
                                    "shrink-0 rounded-md bg-[var(--accent-soft)] px-1.5 py-px whitespace-nowrap text-[11px] font-semibold text-[var(--accent)]",
                                  )
                                  .children(t("mySettings.thisDevice"))
                              : null,
                          ),
                        h.p
                          .class("text-xs text-[var(--muted)]")
                          .children(t("mySettings.signedIn", { time: rowTime(x.createdAt, Date.now()) })),
                      ),
                    Button(h, x.current ? "ghost" : "danger")
                      .class("h-8 px-3")
                      .attr("aria-label", t("mySettings.signOutDevice", { device }))
                      .on("click", Message.ClickedRevokeSession({ sessionId: x.id }))
                      .children(t("common.signOut")),
                  )
              }),
            ),
        others.length > 0
          ? Button(h, "secondary")
              .class("mt-3")
              .on("click", Message.ClickedRevokeOtherSessions())
              .children(t("mySettings.signOutOthers"))
          : null,
      ),
    ),
    Button(h, "ghost")
      .class("self-start")
      .on("click", Message.ClickedSignOut())
      .children(Icon(h, "logout", 16), t("common.signOut")),
  ]
}
