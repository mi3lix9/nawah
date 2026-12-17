import { Avatar, Button, Icon } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type NewKind } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { presenceOf } from "../../app/select.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const tabs: ReadonlyArray<NewKind> = ["chat", "group", "bot"]
const TAB_WORDS = { chat: "home.chat", group: "title.group", bot: "who.bot" } as const

const PeoplePicker = (h: H, model: Model) => {
  const picked = model.ui.newPicked
  return h.div.class("flex flex-col gap-3").children(
    picked.length > 0
      ? h.div.class("flex flex-wrap gap-1.5").children(
          picked.map((p) =>
            h.button
              .attrs({ type: "button", "aria-label": t("new.removeNamed", { name: p.person.displayName }) })
              .class("inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] py-1 ps-1 pe-2 text-sm")
              .on("click", Message.ToggledPick({ person: p }))
              .children(
                Avatar(h, { name: p.person.displayName, color: p.person.avatarColor, size: 22 }),
                h.span.attr("dir", "auto").children(p.person.displayName),
                Icon(h, "close", 12),
              ),
          ),
        )
      : null,
    h.input
      .attrs({ type: "search", "aria-label": t("new.searchPeople"), placeholder: t("new.searchPlaceholder") })
      .class(field)
      .value(model.ui.newQuery)
      .on("input", ({ value }) => Message.ChangedNewQuery({ value })),
    h.ul
      .attr("aria-label", t("new.people"))
      .class("flex flex-col")
      .children(
        model.ui.newResults.map((p) => {
          const on = picked.some((x) => x.person.id === p.person.id)
          return h.li.key(p.person.id).children(
            h.button
              .attrs({
                type: "button",
                "aria-pressed": model.ui.newKind === "group" ? (on ? "true" : "false") : undefined,
              })
              .class(
                "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-[var(--hover)]",
                on && "bg-[var(--selected)]",
              )
              .on("click", Message.ToggledPick({ person: p }))
              .children(
                Avatar(h, {
                  name: p.person.displayName,
                  color: p.person.avatarColor,
                  size: 36,
                  dot: presenceOf(model.store, p),
                }),
                h.span
                  .class("flex-1")
                  .children(
                    h.span.attr("dir", "auto").class("font-medium").children(p.person.displayName),
                    h.span.attr("dir", "ltr").class("ms-2 text-sm text-[var(--muted)]").children(`@${p.person.handle}`),
                  ),
                on ? Icon(h, "check", 16) : null,
              ),
          )
        }),
        model.ui.newQuery.trim().length >= 2 && model.ui.newResults.length === 0
          ? h.li.class("px-2 py-3 text-sm text-[var(--muted)]").children(t("new.noOne"))
          : null,
      ),
  )
}

export const NewView = (h: H, model: Model) => {
  const kind = model.ui.newKind
  const b = model.ui.bot
  const projects = model.store.projects[b.connectorId] ?? []
  return h.section
    .attr("aria-label", t("title.new"))
    .class("min-h-0 flex-1 overflow-y-auto")
    .children(
      h.div.class("mx-auto flex max-w-xl flex-col gap-4 p-5").children(
        h.header.class("flex items-center gap-2").children(
          h.a
            .attrs({ href: AppRoute.Home.href(), "aria-label": t("common.back") })
            .class("inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--hover)] md:hidden")
            .children(Icon(h, "back", 20)),
          h.h1.class("text-2xl font-bold").children(t("title.new")),
        ),
        h.div
          .attrs({ role: "tablist", "aria-label": t("new.what") })
          .class("flex gap-1 rounded-full bg-[var(--surface-2)] p-1")
          .children(
            tabs.map((k) =>
              h.button
                .attrs({ type: "button", role: "tab", "aria-selected": kind === k ? "true" : "false" })
                .class(
                  "flex-1 rounded-full py-1.5 text-sm",
                  kind === k ? "bg-[var(--bg)] font-semibold shadow-sm" : "text-[var(--ink-2)]",
                )
                .on("click", Message.ChangedNewKind({ kind: k }))
                .children(t(TAB_WORDS[k])),
            ),
          ),
        kind === "chat"
          ? h.div
              .attr("role", "tabpanel")
              .children(
                h.p.class("mb-3 text-sm text-[var(--muted)]").children(t("new.chatHint")),
                PeoplePicker(h, model),
              )
          : kind === "group"
            ? h.form
                .attr("role", "tabpanel")
                .class("flex flex-col gap-3")
                .on("submit", Message.SubmittedGroup(), { preventDefault: true })
                .children(
                  h.p.class("text-sm text-[var(--muted)]").children(t("groupAbout")),
                  h.input
                    .attrs({
                      "aria-label": t("new.groupName"),
                      placeholder: t("new.groupName"),
                      maxlength: "80",
                      dir: "auto",
                    })
                    .class(field)
                    .value(model.ui.newGroupName)
                    .on("input", ({ value }) => Message.ChangedNewGroupName({ value })),
                  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
                    t("new.firstRoom"),
                    h.input
                      .attrs({ "aria-label": t("new.firstRoom"), placeholder: "general", maxlength: "40" })
                      .class(field)
                      .value(model.ui.newRoomName)
                      .on("input", ({ value }) => Message.ChangedNewRoomName({ value })),
                  ),
                  h.p.class("text-sm font-medium").children(t("peopleOptional")),
                  PeoplePicker(h, model),
                  Button(h, "primary")
                    .attr("type", "submit")
                    .disabled(model.ui.newGroupName.trim() === "" || model.ui.busy.includes(Busy.createGroup))
                    .children(t("new.createGroup")),
                )
            : h.form
                .attr("role", "tabpanel")
                .class("flex flex-col gap-3")
                .on("submit", Message.SubmittedBot(), { preventDefault: true })
                .children(
                  h.p.class("text-sm text-[var(--muted)]").children(t("new.botHint")),
                  model.store.connectors.length === 0
                    ? h.p
                        .class("rounded-xl bg-[var(--warn-soft)] p-3 text-sm")
                        .children(
                          t("new.connectFirst"),
                          h.a
                            .attr("href", AppRoute.Me.href())
                            .class("font-semibold underline")
                            .children(t("new.meComputers")),
                          ".",
                        )
                    : null,
                  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
                    t("new.computer"),
                    h.select
                      .class(field)
                      .on("change", ({ value }) => Message.ChangedBotField({ field: "connectorId", value }))
                      .children(
                        model.store.connectors.map((c) =>
                          h.option
                            .attr("value", c.id)
                            .selected(c.id === b.connectorId)
                            .children(c.name),
                        ),
                      ),
                  ),
                  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
                    t("new.project"),
                    h.select
                      .class(field)
                      .on("change", ({ value }) => Message.ChangedBotField({ field: "projectId", value }))
                      .children(
                        projects.map((p) =>
                          h.option
                            .attr("value", p.id)
                            .selected(p.id === b.projectId)
                            .children(`${p.name} (${p.path})`),
                        ),
                      ),
                  ),
                  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
                    t("new.name"),
                    h.input
                      .attrs({ placeholder: "Atlas", maxlength: "60" })
                      .class(field)
                      .value(b.displayName)
                      .on("input", ({ value }) => Message.ChangedBotField({ field: "displayName", value })),
                  ),
                  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
                    t("auth.handle"),
                    h.input
                      .attrs({ placeholder: "atlas", maxlength: "30" })
                      .class(field)
                      .value(b.handle)
                      .on("input", ({ value }) => Message.ChangedBotField({ field: "handle", value })),
                  ),
                  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
                    t("new.replyWhen"),
                    h.select
                      .class(field)
                      .on("change", ({ value }) => Message.ChangedBotField({ field: "replyIn", value }))
                      .children(
                        h.option
                          .attr("value", "mention")
                          .selected(b.replyIn === "mention")
                          .children(t("new.replyMention")),
                        h.option
                          .attr("value", "mention-or-reply")
                          .selected(b.replyIn === "mention-or-reply")
                          .children(t("new.replyMentionOrReply")),
                      ),
                  ),
                  Button(h, "primary")
                    .attr("type", "submit")
                    .disabled(model.store.connectors.length === 0 || model.ui.busy.includes(Busy.createBot))
                    .children(t("new.createBot")),
                ),
      ),
    )
}
