import type { ConnectorLink } from "@nawah/contracts"
import { BotBadge, Button, Icon, StatusDot, dotLabel } from "@nawah/ui"
import { clearAfterWords } from "@nawah/client"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { LocalePref, Model, Theme } from "../../app/model.ts"
import { botDot, botStateWords, rowTime, timeLabel } from "../../app/select.ts"
import { runsOn } from "../bot/view.ts"
import { t } from "../../i18n.ts"
import { BotAvatar, PersonAvatar, PhotoButtons, PhotoError } from "../group/photo.ts"

type H = Html.H<Message>

const Card = (h: H, title: string) =>
  h.section
    .attr("aria-label", title)
    .class("rounded-2xl border border-[var(--rule)] p-4")
    .children(h.h2.class("mb-3 text-[15px] font-semibold").children(title))

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const EMOJI = ["🗓️", "🍽️", "🤒", "🌴", "🎧", "🚀"]

/** A row of choices, one pressed (Theme, Language). */
const Choices = <V extends string>(
  h: H,
  label: string,
  current: V,
  options: ReadonlyArray<readonly [V, string, View.Input<Message>]>,
  pick: (v: V) => Message,
) =>
  h.div
    .class("flex gap-2")
    .attrs({ role: "radiogroup", "aria-label": label })
    .children(
      options.map(([v, words, icon]) =>
        h.button
          .attrs({ type: "button", role: "radio", "aria-checked": current === v ? "true" : "false" })
          .class(
            "flex flex-1 items-center justify-center gap-2 rounded-xl border py-2.5 text-sm",
            current === v
              ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
              : "border-[var(--rule)] hover:bg-[var(--hover)]",
          )
          .on("click", pick(v))
          .children(icon, words),
      ),
    )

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

export const MeView = (h: H, model: Model, o: { readonly t3: boolean }) => {
  const me = model.store.me
  if (!me) return h.p.attr("role", "status").class("p-6 text-sm text-[var(--muted)]").children(t("common.loading"))
  const status = model.store.presence[me.person.id] ?? me.status
  const presence = status.dnd ? "dnd" : status.presence
  const s = model.ui.status
  const link = model.ui.link
  return h.section
    .attr("aria-label", t("tabs.me"))
    .class("min-h-0 flex-1 overflow-y-auto")
    .children(
      h.div.class("mx-auto flex max-w-2xl flex-col gap-4 p-5").children(
        h.header.class("flex items-center gap-4").children(
          PersonAvatar(h, model, me.person, { size: 64, dot: presence, alt: t("myPhoto") }),
          h.div
            .class("min-w-0 flex-1")
            .children(
              h.h1.attr("dir", "auto").class("truncate text-2xl font-bold").children(me.person.displayName),
              h.p
                .class("text-sm text-[var(--muted)]")
                .children(
                  h.span.attr("dir", "ltr").children(`@${me.person.handle}`),
                  ` · ${dotLabel(presence)}`,
                  status.custom ? ` · ${status.custom.emoji ?? ""} ${status.custom.text ?? ""}` : "",
                ),
            ),
          Button(h, "ghost")
            .on("click", Message.ClickedSignOut())
            .children(Icon(h, "logout", 16), t("common.signOut")),
        ),
        h.section
          .attr("aria-label", t("photo"))
          .children(
            PhotoButtons(
              h,
              (files) => Message.PickedAccountPhoto({ botId: null, files }),
              me.person.photoUpdatedAt !== null ? Message.ClickedRemoveAccountPhoto({ botId: null }) : null,
            ),
          ),
        PhotoError(h, model.ui.photoError?.botId === null ? model.ui.photoError.reason : null),

        Card(h, t("me.status")).children(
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
                  h.span
                    .attr("dir", "auto")
                    .children(`${status.custom.emoji ?? ""} ${status.custom.text ?? ""}`.trim()),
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
                      .class(
                        "h-9 w-9 rounded-xl text-lg hover:bg-[var(--hover)]",
                        s.emoji === e && "bg-[var(--selected)]",
                      )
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
                      Message.ChangedClearAfter({
                        value: clearAfterWords().find(([k]) => k === value)?.[0] ?? "never",
                      }),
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
        ),

        Card(h, t("me.theme")).children(
          Choices<Theme>(
            h,
            t("me.theme"),
            model.ui.theme,
            [
              ["light", t("me.light"), Icon(h, "sun", 16)],
              ["dark", t("me.dark"), Icon(h, "moon", 16)],
              ["system", t("me.system"), Icon(h, "laptop", 16)],
            ],
            (theme) => Message.ChangedTheme({ theme }),
          ),
        ),

        Card(h, t("me.language")).children(
          // The languages' own names, so anyone can find theirs.
          Choices<LocalePref>(
            h,
            t("me.language"),
            model.ui.locale,
            [
              ["system", t("me.system"), Icon(h, "laptop", 16)],
              ["en", "English", null],
              ["ar", "العربية", null],
            ],
            (locale) => Message.ChangedLocale({ locale }),
          ),
        ),

        o.t3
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

        Card(h, t("me.computers")).children(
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
                      h.div
                        .class("min-w-0 flex-1")
                        .children(
                          h.p
                            .class("flex items-center gap-2 font-medium")
                            .children(
                              h.span.attr("dir", "auto").children(c.name),
                              StatusDot(h, c.online ? "online" : "offline", 8),
                            ),
                          h.p
                            .class("text-xs text-[var(--muted)]")
                            .children(
                              `T3 ${c.t3Version} · ${c.online ? t("me.online") : c.lastSeenAt ? t("me.lastSeen", { time: rowTime(c.lastSeenAt, Date.now()) }) : t("me.neverConnected")}`,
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
            link && !o.t3
              ? LinkBox(h, model, link, t("runThis"))
              : Button(h, "secondary")
                  .on("click", Message.ClickedConnect())
                  .children(Icon(h, "plus", 16), t("me.connect")),
          ),
        ),

        Card(h, t("me.bots")).children(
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
                              h.span.attr("dir", "auto").children(b.bot.displayName),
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
        ),
      ),
    )
}
