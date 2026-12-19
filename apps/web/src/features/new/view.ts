import type { PersonWithStatus } from "@nawah/contracts"
import { shownName } from "@nawah/client"
import { Button, Icon, IconButton, Select, Sheet } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type NewKind } from "../../app/model.ts"
import { settingsHref } from "../../app/route.ts"
import { presenceOf } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { BotRunFields, ReplyWhenField, selectState } from "../bot/view.ts"
import { RecipeFields, TemplateChip, TemplatePicker } from "../bot/access.ts"
import { BOT_TEMPLATES } from "@nawah/contracts"
import { PersonAvatar } from "../group/photo.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const tabs: ReadonlyArray<NewKind> = ["chat", "group", "bot"]
const TAB_WORDS = { chat: "home.chat", group: "title.group", bot: "who.bot" } as const

const TITLES = { chat: "newChat", group: "newGroup", bot: "newBot" } as const

/** The people I chatted with last, newest first: suggestions before anything is typed. */
export const recentPeople = (model: Model, max = 5): ReadonlyArray<PersonWithStatus> =>
  model.store.home
    .flatMap((r) =>
      r.type === "conversation" && r.conversation.kind === "chat" && r.members.people[0]
        ? [{ p: r.members.people[0], at: r.lastMessage?.createdAt ?? 0 }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((x) => x.p)

const PeoplePicker = (h: H, model: Model) => {
  const picked = model.ui.newPicked
  const typing = model.ui.newQuery.trim() !== ""
  const people = typing ? model.ui.newResults : recentPeople(model)
  return h.div.class("flex flex-col gap-3").children(
    picked.length > 0
      ? h.div.class("flex flex-wrap gap-1.5").children(
          picked.map((p) =>
            h.button
              .attrs({ type: "button", "aria-label": t("new.removeNamed", { name: shownName(p.person) }) })
              .class("inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] py-1 ps-1 pe-2 text-sm")
              .on("click", Message.ToggledPick({ person: p }))
              .children(
                PersonAvatar(h, model, p.person, { size: 22 }),
                h.span.attr("dir", "auto").children(shownName(p.person)),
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
    !typing && people.length > 0
      ? h.h3.class("-mb-2 px-2 text-xs font-medium text-[var(--muted)]").children(t("recentPeople"))
      : null,
    !typing && people.length === 0
      ? null
      : h.ul
          .attr("aria-label", typing ? t("new.people") : t("recentPeople"))
          .class("flex flex-col")
          .children(
            people.map((p) => {
              const on = picked.some((x) => x.person.id === p.person.id)
              return h.li.key(p.person.id).children(
                h.button
                  .attrs({
                    type: "button",
                    "aria-pressed": model.ui.newKind === "group" ? (on ? "true" : "false") : undefined,
                  })
                  .class(
                    "flex w-full items-center gap-3 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)]",
                    on && "bg-[var(--selected)]",
                  )
                  .on("click", Message.ToggledPick({ person: p }))
                  .children(
                    PersonAvatar(h, model, p.person, { size: 36, dot: presenceOf(model.store, p) }),
                    h.span
                      .class("flex-1")
                      .children(
                        h.span.attr("dir", "auto").class("font-medium").children(shownName(p.person)),
                        h.span
                          .attr("dir", "ltr")
                          .class("ms-2 text-sm text-[var(--muted)]")
                          .children(`@${p.person.handle}`),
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

/** New Chat, Group or Bot, as a popup over the current page; titled by the tab. */
export const NewDialog = (h: H, model: Model) =>
  Sheet(h, { label: t(TITLES[model.ui.newKind]), open: model.ui.newOpen, onCancel: Message.ClosedNew() }).children(
    model.ui.newOpen ? NewBody(h, model) : null,
  )

const NewBody = (h: H, model: Model) => {
  const kind = model.ui.newKind
  const b = model.ui.bot
  const projects = model.store.projects[b.connectorId] ?? []
  return h.div.class("flex flex-col gap-4 p-5").children(
    h.header
      .class("flex items-center justify-between")
      .children(
        h.h2.class("text-lg font-semibold").children(t(TITLES[kind])),
        IconButton(h, { label: t("common.close"), icon: "close" }).on("click", Message.ClosedNew()),
      ),
    h.div
      .attrs({ role: "tablist", "aria-label": t("new.what") })
      .class("flex gap-1 rounded-lg bg-[var(--surface-2)] p-1")
      .children(
        tabs.map((k) =>
          h.button
            .attrs({ type: "button", role: "tab", "aria-selected": kind === k ? "true" : "false" })
            .class(
              "flex-1 rounded-md py-1.5 text-sm",
              kind === k ? "bg-[var(--bg)] font-semibold shadow-sm" : "text-[var(--ink-2)]",
            )
            .on("click", Message.ChangedNewKind({ kind: k }))
            .children(t(TAB_WORDS[k])),
        ),
      ),
    kind === "chat"
      ? h.div
          .attr("role", "tabpanel")
          .children(h.p.class("mb-3 text-sm text-[var(--muted)]").children(t("new.chatHint")), PeoplePicker(h, model))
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
        : b.template === ""
          ? TemplatePicker(h)
          : h.form
              .attr("role", "tabpanel")
              .class("flex flex-col gap-3")
              .on("submit", Message.SubmittedBot(), { preventDefault: true })
              .children(
                TemplateChip(h, BOT_TEMPLATES.find((x) => x.id === b.template)?.id ?? "blank"),
                h.p.class("text-sm text-[var(--muted)]").children(t("new.botHint")),
                model.store.connectors.length === 0
                  ? h.p
                      .class("rounded-lg bg-[var(--warn-soft)] p-3 text-sm")
                      .children(
                        t("new.connectFirst"),
                        h.a
                          .attr("href", settingsHref("computers"))
                          .class("font-semibold underline")
                          .children(t("new.meComputers")),
                        ".",
                      )
                  : null,
                Select(h, {
                  key: "new.connector",
                  label: t("new.computer"),
                  value: b.connectorId,
                  options: model.store.connectors.map((c) => ({ value: c.id, label: c.name })),
                  ...selectState(model, "new.connector"),
                  onPick: (value) => Message.ChangedBotField({ field: "connectorId", value }),
                }),
                Select(h, {
                  key: "new.project",
                  label: t("new.project"),
                  value: b.projectId,
                  options: projects.map((p) => ({ value: p.id, label: `${p.name} (${p.path})` })),
                  ...selectState(model, "new.project"),
                  onPick: (value) => Message.ChangedBotField({ field: "projectId", value }),
                }),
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
                ReplyWhenField(h, model, "new.replyIn", b.replyIn, (value) =>
                  Message.ChangedBotField({ field: "replyIn", value }),
                ),
                BotRunFields(h, model, {
                  connectorId: b.connectorId,
                  runtimeMode: b.runtimeMode,
                  model: b.model,
                  change: (field, value) => Message.ChangedBotField({ field, value }),
                }),
                h.details.class("group rounded-lg border border-[var(--rule)]").children(
                  h.summary
                    .class(
                      "flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden",
                    )
                    .children(
                      h.span.class("flex-1").children(t("botTab.recipe")),
                      h.span
                        .class("text-[var(--muted)] transition-transform group-open:rotate-180")
                        .children(Icon(h, "chevronDown", 15)),
                    ),
                  h.div.class("border-t border-[var(--rule)] p-3").children(
                    RecipeFields(h, {
                      soul: b.soul,
                      instructions: b.instructions,
                      rows: 3,
                      change: (field, value) => Message.ChangedBotField({ field, value }),
                    }),
                  ),
                ),
                Button(h, "primary")
                  .attr("type", "submit")
                  .disabled(model.store.connectors.length === 0 || model.ui.busy.includes(Busy.createBot))
                  .children(t("new.createBot")),
              ),
  )
}
