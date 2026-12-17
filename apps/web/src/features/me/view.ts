import type { ConnectorLink } from "@nawah/contracts"
import { BotBadge, Button, Icon, StatusDot, dotLabel } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { ClearAfter, Model, Theme } from "../../app/model.ts"
import { botDot, botStateWords, rowTime, timeLabel } from "../../app/select.ts"
import { runsOn } from "../bot/view.ts"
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

const clearAfterWords: ReadonlyArray<readonly [ClearAfter, string]> = [
  ["never", "Don't clear"],
  ["30m", "30 minutes"],
  ["1h", "1 hour"],
  ["4h", "4 hours"],
  ["today", "Today"],
]

export const CommandBox = (h: H, model: Model, command: string) =>
  h.div.class("mt-3 flex items-center gap-2 rounded-xl bg-[var(--surface-2)] p-2 pl-3").children(
    h.code
      .class("min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap")
      .attr("aria-label", "Connector command")
      .children(command),
    Button(h, "secondary")
      .class("h-8 shrink-0 px-3")
      .on("click", Message.ClickedCopy({ text: command }))
      .children(Icon(h, model.ui.copied ? "check" : "copy", 15), model.ui.copied ? "Copied" : "Copy"),
  )

/** The connector command, until it expires; then a way to get a new one. */
const LinkBox = (h: H, model: Model, link: ConnectorLink, lead: string) =>
  model.ui.linkExpired
    ? h.div
        .class("mt-3 flex items-center gap-3")
        .children(
          h.p.attr("role", "status").class("text-sm text-[var(--ink-2)]").children("That command expired."),
          Button(h, "secondary").class("h-8 px-3").on("click", Message.ClickedConnect()).children("New command"),
        )
    : h.div.children(
        h.p
          .class("text-sm text-[var(--ink-2)]")
          .children(`${lead ? `${lead} ` : ""}The code works once, until ${timeLabel(link.expiresAt)}.`),
        CommandBox(h, model, link.command),
      )

export const MeView = (h: H, model: Model, o: { readonly t3: boolean }) => {
  const me = model.store.me
  if (!me) return h.p.attr("role", "status").class("p-6 text-sm text-[var(--muted)]").children("Loading…")
  const status = model.store.presence[me.person.id] ?? me.status
  const presence = status.dnd ? "dnd" : status.presence
  const s = model.ui.status
  const link = model.ui.link
  return h.section
    .attr("aria-label", "Me")
    .class("min-h-0 flex-1 overflow-y-auto")
    .children(
      h.div.class("mx-auto flex max-w-2xl flex-col gap-4 p-5").children(
        h.header.class("flex items-center gap-4").children(
          PersonAvatar(h, model, me.person, { size: 64, dot: presence, alt: "My photo" }),
          h.div
            .class("min-w-0 flex-1")
            .children(
              h.h1.class("truncate text-2xl font-bold").children(me.person.displayName),
              h.p
                .class("text-sm text-[var(--muted)]")
                .children(
                  `@${me.person.handle} · ${dotLabel(presence)}`,
                  status.custom ? ` · ${status.custom.emoji ?? ""} ${status.custom.text ?? ""}` : "",
                ),
            ),
          Button(h, "ghost")
            .on("click", Message.ClickedSignOut())
            .children(Icon(h, "logout", 16), "Sign out"),
        ),
        h.section
          .attr("aria-label", "Photo")
          .children(
            PhotoButtons(
              h,
              (files) => Message.PickedAccountPhoto({ botId: null, files }),
              me.person.photoUpdatedAt !== null ? Message.ClickedRemoveAccountPhoto({ botId: null }) : null,
            ),
          ),
        PhotoError(h, model.ui.photoError?.botId === null ? model.ui.photoError.reason : null),

        Card(h, "Status").children(
          h.div
            .class("mb-3 flex flex-wrap items-center gap-2")
            .children(
              h.span
                .class("inline-flex items-center gap-2 rounded-full bg-[var(--surface-2)] px-3 py-1.5 text-sm")
                .children(
                  StatusDot(h, status.dnd ? "dnd" : status.presence),
                  status.dnd ? "Do not disturb" : `${dotLabel(status.presence)} (automatic)`,
                ),
              h.label
                .class("ml-auto inline-flex items-center gap-2 text-sm")
                .children(
                  h.input.attr("type", "checkbox").checked(status.dnd).on("change", Message.ToggledDnd()),
                  "Do not disturb",
                ),
            ),
          status.custom
            ? h.div
                .class("mb-3 flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm")
                .children(
                  h.span.children(`${status.custom.emoji ?? ""} ${status.custom.text ?? ""}`.trim()),
                  status.custom.until
                    ? h.span
                        .class("text-xs text-[var(--muted)]")
                        .children(`clears at ${timeLabel(status.custom.until)}`)
                    : null,
                  Button(h, "ghost")
                    .class("ml-auto h-7 px-2 text-xs")
                    .on("click", Message.ClickedClearStatus())
                    .children("Clear"),
                )
            : null,
          h.form
            .attr("aria-label", "Set a custom status")
            .class("flex flex-col gap-2")
            .on("submit", Message.SubmittedStatus(), { preventDefault: true })
            .children(
              h.div
                .class("flex flex-wrap gap-1")
                .attrs({ role: "group", "aria-label": "Emoji" })
                .children(
                  EMOJI.map((e) =>
                    h.button
                      .attrs({
                        type: "button",
                        "aria-label": `Emoji ${e}`,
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
                  .attrs({ "aria-label": "Status emoji", placeholder: "🙂", maxlength: "4" })
                  .class(field, "w-16 text-center")
                  .value(s.emoji)
                  .on("input", ({ value }) => Message.ChangedStatusField({ field: "emoji", value })),
                h.input
                  .attrs({ "aria-label": "Status text", placeholder: "What's your status?", maxlength: "100" })
                  .class(field)
                  .value(s.text)
                  .on("input", ({ value }) => Message.ChangedStatusField({ field: "text", value })),
              ),
              h.div.class("flex items-center gap-2").children(
                h.label.class("flex flex-1 items-center gap-2 text-sm whitespace-nowrap text-[var(--ink-2)]").children(
                  "Clear after",
                  h.select
                    .attr("aria-label", "Clear after")
                    .class(field, "w-auto")
                    .on("change", ({ value }) =>
                      Message.ChangedClearAfter({ value: clearAfterWords.find(([k]) => k === value)?.[0] ?? "never" }),
                    )
                    .children(
                      clearAfterWords.map(([k, w]) =>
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
                  .children("Set status"),
              ),
            ),
        ),

        Card(h, "Theme").children(
          h.div
            .class("flex gap-2")
            .attrs({ role: "radiogroup", "aria-label": "Theme" })
            .children(
              (
                [
                  ["light", "Light", "sun"],
                  ["dark", "Dark", "moon"],
                  ["system", "System", "laptop"],
                ] as const
              ).map(([t, label, icon]) =>
                h.button
                  .attrs({ type: "button", role: "radio", "aria-checked": model.ui.theme === t ? "true" : "false" })
                  .class(
                    "flex flex-1 items-center justify-center gap-2 rounded-xl border py-2.5 text-sm",
                    model.ui.theme === t
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
                      : "border-[var(--rule)] hover:bg-[var(--hover)]",
                  )
                  .on("click", Message.ChangedTheme({ theme: t as Theme }))
                  .children(Icon(h, icon, 16), label),
              ),
            ),
        ),

        o.t3
          ? h.section
              .attr("aria-label", "Connect this T3")
              .class("rounded-2xl border border-[var(--accent)] bg-[var(--accent-soft)] p-4")
              .children(
                h.h2
                  .class("flex items-center gap-2 text-[15px] font-semibold")
                  .children(Icon(h, "laptop", 18), "Connect this T3"),
                h.p
                  .class("mt-1 text-sm text-[var(--ink-2)]")
                  .children(
                    "You're inside T3 desktop. Run this in a terminal on this machine, and your T3 projects can become Bots.",
                  ),
                link
                  ? LinkBox(h, model, link, "")
                  : Button(h, "primary")
                      .class("mt-3")
                      .on("click", Message.ClickedConnect())
                      .children("Get the command"),
              )
          : null,

        Card(h, "My computers").children(
          model.store.connectors.length === 0
            ? h.p.class("text-sm text-[var(--muted)]").children("No computers yet. Connect one to run Bots on it.")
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
                            .children(c.name, StatusDot(h, c.online ? "online" : "offline", 8)),
                          h.p
                            .class("text-xs text-[var(--muted)]")
                            .children(
                              `T3 ${c.t3Version} · ${c.online ? "online" : c.lastSeenAt ? `last seen ${rowTime(c.lastSeenAt, Date.now())}` : "never connected"}`,
                            ),
                        ),
                      Button(h, "danger")
                        .class("h-8 px-3")
                        .attr("aria-label", `Revoke ${c.name}`)
                        .on("click", Message.ClickedRevoke({ connectorId: c.id }))
                        .children("Revoke"),
                    ),
                ),
              ),
          h.div.class("mt-3").children(
            link && !o.t3
              ? LinkBox(h, model, link, "Run this on the computer, with T3 running.")
              : Button(h, "secondary")
                  .on("click", Message.ClickedConnect())
                  .children(Icon(h, "plus", 16), "Connect this computer"),
          ),
        ),

        Card(h, "My Bots").children(
          model.store.bots.length === 0
            ? h.p.class("text-sm text-[var(--muted)]").children("No Bots yet.")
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
                              h.span.class("text-xs font-normal text-[var(--muted)]").children(`@${b.bot.handle}`),
                            ),
                          h.p
                            .class("truncate text-xs text-[var(--muted)]")
                            .children(`${botStateWords(st.state, st.detail)} · ${runsOn(model, b)}`),
                        ),
                      Button(h, "ghost")
                        .class("h-8 px-3")
                        .on("click", Message.ClickedOpenBotChat({ botId: b.bot.id }))
                        .children("Chat"),
                      Button(h, "secondary")
                        .class("h-8 px-3")
                        .attr("aria-label", `${b.bot.displayName} settings`)
                        .on("click", Message.ClickedBotSettings({ botId: b.bot.id }))
                        .children("Settings"),
                    )
                }),
              ),
          h.button
            .attr("type", "button")
            .on("click", Message.ClickedNew({ kind: "bot" }))
            .class(
              "mt-3 inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--rule-strong)] px-4 text-sm font-medium hover:bg-[var(--hover)]",
            )
            .children(Icon(h, "plus", 16), "New Bot"),
        ),
      ),
    )
}
