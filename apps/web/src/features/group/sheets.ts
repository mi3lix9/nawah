import { BotBadge, Button, Icon, IconButton, type IconName, Sheet as SheetBox } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type Sheet } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { botDot, botStateWords, presenceOf, presenceWords } from "../../app/select.ts"
import { CommandBox } from "../settings/view.ts"
import { BotAvatar, GroupAvatar, PersonAvatar, PhotoButtons, PhotoError } from "./photo.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

/** `full`: on mobile the sheet is a screen, so Close becomes a Back arrow on the left, like a native screen header. */
const Header = (h: H, title: string, full: boolean) =>
  h.header
    .class(
      "flex items-center justify-between border-b border-[var(--rule)] px-5 py-3",
      full &&
        "max-md:sticky max-md:top-0 max-md:z-10 max-md:justify-start max-md:gap-2 max-md:bg-[var(--bg)] max-md:px-2",
    )
    .children(
      h.h2.class("text-lg font-semibold").children(title),
      full
        ? h.button
            .attrs({ type: "button", "aria-label": "Close", title: "Close" })
            .class(
              "inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)] max-md:order-first",
            )
            .on("click", Message.ClosedSheet())
            .children(
              h.span.class("md:hidden").children(Icon(h, "back", 22)),
              h.span.class("max-md:hidden").children(Icon(h, "close", 20)),
            )
        : IconButton(h, { label: "Close", icon: "close" }).on("click", Message.ClosedSheet()),
    )

const roleWords = { owner: "Owner", admin: "Admin", member: "Member" } as const

const MemberRow = (
  h: H,
  name: string,
  avatar: View.Input<Message>,
  sub: string,
  role: string | undefined,
  extra?: View.Input<Message>,
) =>
  h.li
    .attr("aria-label", name)
    .class("flex items-center gap-3 px-4 py-2 hover:bg-[var(--hover)]")
    .children(
      avatar,
      h.span
        .class("min-w-0 flex-1")
        .children(
          h.span.class("flex items-center gap-1.5 font-medium").children(name, extra ?? null),
          h.span.class("block truncate text-xs text-[var(--muted)]").children(sub),
        ),
      role
        ? h.span
            .class("text-xs font-medium", role === "Member" ? "text-[var(--muted)]" : "text-[var(--accent)]")
            .children(role)
        : null,
    )

/** A Telegram-style quick action: icon in a soft tile, label under it. */
const Tile = (h: H, label: string, icon: IconName, msg: Message, danger = false) =>
  h.button
    .attr("type", "button")
    .class(
      "flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-[var(--bg)] px-2 py-2.5 text-xs font-medium transition hover:bg-[var(--hover)]",
      danger ? "text-[var(--danger)]" : "text-[var(--accent)]",
    )
    .on("click", msg)
    .children(Icon(h, icon, 20), h.span.class("truncate").children(label))

const Card = (h: H, label: string) =>
  h.section.attr("aria-label", label).class("overflow-hidden rounded-xl bg-[var(--bg)]")

const GroupSettings = (h: H, model: Model, s: Extract<Sheet, { _tag: "GroupSettings" }>) => {
  const view = model.store.groups[s.groupId]
  if (!view) return h.p.attr("role", "status").class("p-5 text-sm text-[var(--muted)]").children("Loading…")
  const groupId = view.group.id
  const canEdit = view.me.role !== "member"
  const roleOf = (id: string) => {
    const role = view.members.find((m) => m.memberId === id)?.role
    return role ? roleWords[role] : undefined
  }
  const name = s.name.trim()
  const hasPhoto = view.group.photoUpdatedAt !== null
  const count = s.members ? s.members.people.length + s.members.bots.length : view.members.length
  const online = s.members?.people.filter((p) => presenceOf(model.store, p) === "online").length ?? 0
  const photo = GroupAvatar(h, model, view.group, 96, `${view.group.name} photo`)
  return h.div.class("flex flex-col gap-3 bg-[var(--surface)] p-4 max-md:min-h-[calc(100dvh-61px)]").children(
    h.section
      .attr("aria-label", "Photo")
      .class("flex flex-col items-center gap-1 pt-2 pb-1 text-center")
      .children(
        canEdit
          ? h.label
              .attr("title", "Change photo")
              .class(
                "group relative cursor-pointer rounded-[27px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)]",
              )
              .children(
                photo,
                h.span
                  .attr("aria-hidden", "true")
                  .class(
                    "absolute -right-1 -bottom-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--accent)] text-[var(--accent-ink)] transition group-hover:scale-110",
                  )
                  .children(Icon(h, "edit", 15)),
                h.input
                  .attrs({ type: "file", accept: "image/*", "aria-label": "Change photo" })
                  .class("sr-only")
                  .value("")
                  .on("change", ({ files }) => Message.PickedGroupPhoto({ files })),
              )
          : photo,
        h.p.class("mt-2 text-xl font-semibold").children(view.group.name),
        h.p
          .class("text-sm text-[var(--muted)]")
          .children(`${count} ${count === 1 ? "member" : "members"}${online > 0 ? ` · ${online} online` : ""}`),
        canEdit && hasPhoto
          ? h.button
              .attr("type", "button")
              .class("mt-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--danger)]")
              .on("click", Message.ClickedRemovePhoto())
              .children("Remove photo")
          : null,
      ),
    PhotoError(h, s.error),
    h.div
      .class("flex gap-2")
      .children(
        Tile(h, "Invite", "link", Message.ClickedInvite({ groupId })),
        Tile(h, "Add Bot", "bot", Message.ClickedAddBot({ groupId })),
        canEdit ? Tile(h, "Add room", "plus", Message.ClickedAddRoom({ groupId })) : null,
        view.me.role !== "owner" ? Tile(h, "Leave", "logout", Message.ClickedLeave({ groupId }), true) : null,
      ),
    canEdit
      ? Card(h, "Name").children(
          h.form
            .class("flex items-center gap-2 px-4 py-2")
            .on("submit", Message.SubmittedGroupName(), { preventDefault: true })
            .children(
              h.label.class("flex min-w-0 flex-1 flex-col").children(
                h.span.class("text-xs font-medium text-[var(--accent)]").children("Group name"),
                h.input
                  .attrs({ "aria-label": "Group name", maxlength: "80" })
                  .class("h-8 w-full bg-transparent text-[15px] outline-none")
                  .value(s.name)
                  .on("input", ({ value }) => Message.ChangedGroupName({ value })),
              ),
              Button(h, "primary")
                .attrs({ type: "submit", "aria-label": "Save name" })
                .class("h-8 px-3")
                .disabled(
                  name === "" || name.length > 80 || name === view.group.name || model.ui.busy.includes(Busy.saveGroup),
                )
                .children("Save"),
            ),
        )
      : null,
    Card(h, "Members").children(
      h.h3
        .class("px-4 pt-3 pb-1 text-xs font-semibold tracking-wide text-[var(--accent)] uppercase")
        .children(`${count} ${count === 1 ? "member" : "members"}`),
      !s.members
        ? h.p.attr("role", "status").class("px-4 pb-3 text-sm text-[var(--muted)]").children("Loading…")
        : h.ul.class("flex flex-col pb-1").children(
            s.members.people.map((p) =>
              MemberRow(
                h,
                p.person.displayName,
                PersonAvatar(h, model, p.person, { size: 40, dot: presenceOf(model.store, p) }),
                `@${p.person.handle} · ${presenceWords(presenceOf(model.store, p))}`,
                roleOf(p.person.id),
              ),
            ),
            s.members.bots.map((b) =>
              MemberRow(
                h,
                b.bot.displayName,
                BotAvatar(h, model, b.bot, { size: 40, dot: botDot(model.store, b) }),
                `@${b.bot.handle} · ${botStateWords(b.status.state, b.status.detail)}`,
                roleOf(b.bot.id),
                BotBadge(h),
              ),
            ),
          ),
    ),
  )
}

const titleOf = (s: Sheet) =>
  s._tag === "Invite"
    ? "Invite people"
    : s._tag === "AddRoom"
      ? "Add room"
      : s._tag === "AddBot"
        ? "Add Bot"
        : s._tag === "GroupSettings"
          ? "Group settings"
          : s._tag === "ConfirmRevoke"
            ? `Revoke ${s.name}?`
            : "Bot settings"

const body = (h: H, model: Model, s: Sheet) => {
  switch (s._tag) {
    case "ConfirmRevoke":
      return h.div.class("flex flex-col gap-4 p-5").children(
        h.p.class("text-sm text-[var(--ink-2)]").children("Its Bots stop answering until you connect it again."),
        h.div.class("flex justify-end gap-2").children(
          Button(h, "ghost").on("click", Message.ClosedSheet()).children("Cancel"),
          Button(h, "danger")
            .on("click", Message.ConfirmedRevoke({ connectorId: s.connectorId }))
            .children("Revoke"),
        ),
      )
    case "Invite": {
      const url = s.invite
        ? `${location.origin}${location.pathname}${AppRoute.Join.href({ params: { code: s.invite.code } })}`
        : null
      return h.div
        .class("p-5")
        .children(
          h.p.class("text-sm text-[var(--ink-2)]").children("Anyone with this link can join for 7 days."),
          url
            ? CommandBox(h, model, url)
            : h.p.attr("role", "status").class("mt-3 text-sm text-[var(--muted)]").children("Making a link…"),
        )
    }
    case "AddRoom": {
      const view = model.store.groups[s.groupId]
      return h.form
        .class("flex flex-col gap-3 p-5")
        .on("submit", Message.SubmittedRoom(), { preventDefault: true })
        .children(
          h.label.class("flex flex-col gap-1 text-sm font-medium").children(
            "Room name",
            h.input
              .attrs({ placeholder: "e.g. design-review", maxlength: "40" })
              .class(field)
              .value(s.name)
              .on("input", ({ value }) => Message.ChangedRoomField({ field: "name", value })),
          ),
          h.label.class("flex flex-col gap-1 text-sm font-medium").children(
            "Section",
            h.select
              .class(field)
              .on("change", ({ value }) => Message.ChangedRoomField({ field: "sectionId", value }))
              .children(
                h.option
                  .attr("value", "")
                  .selected(s.sectionId === "")
                  .children("No section"),
                (view?.sections ?? []).map((sec) =>
                  h.option
                    .attr("value", sec.id)
                    .selected(s.sectionId === sec.id)
                    .children(sec.name),
                ),
              ),
          ),
          Button(h, "primary")
            .attr("type", "submit")
            .disabled(s.name === "" || model.ui.busy.includes(Busy.createRoom))
            .children("Add room"),
        )
    }
    case "AddBot": {
      const members = new Set(model.store.groups[s.groupId]?.members.map((m) => m.memberId as string) ?? [])
      const bots = model.store.bots
      return h.div.class("p-5").children(
        bots.length === 0
          ? h.p.class("text-sm text-[var(--muted)]").children("You have no Bots yet. Make one under New → Bot.")
          : h.ul.class("flex flex-col gap-1").children(
              bots.map((b) =>
                h.li
                  .key(b.bot.id)
                  .class("flex items-center gap-3 py-1.5")
                  .children(
                    BotAvatar(h, model, b.bot, { size: 36, dot: botDot(model.store, b) }),
                    h.span.class("flex-1 font-medium").children(b.bot.displayName),
                    members.has(b.bot.id)
                      ? h.span.class("text-sm text-[var(--muted)]").children("Already here")
                      : Button(h, "primary")
                          .class("h-8")
                          .on("click", Message.ClickedAddBotTo({ groupId: s.groupId, botId: b.bot.id }))
                          .children("Add"),
                  ),
              ),
            ),
      )
    }
    case "GroupSettings":
      return GroupSettings(h, model, s)
    case "BotSettings": {
      const rules = model.store.rules[s.botId] ?? []
      const bot = model.store.bots.find((b) => b.bot.id === s.botId)?.bot
      const err = model.ui.photoError
      return h.div.class("flex flex-col gap-4 p-5").children(
        bot
          ? h.section
              .attr("aria-label", "Photo")
              .class("flex items-center gap-4")
              .children(
                BotAvatar(h, model, bot, { size: 72, alt: `${bot.displayName} photo` }),
                PhotoButtons(
                  h,
                  (files) => Message.PickedAccountPhoto({ botId: bot.id, files }),
                  bot.photoUpdatedAt !== null ? Message.ClickedRemoveAccountPhoto({ botId: bot.id }) : null,
                ),
              )
          : null,
        PhotoError(h, err?.botId === s.botId ? err.reason : null),
        h.form
          .class("flex flex-col gap-3")
          .on("submit", Message.SubmittedBotSettings(), { preventDefault: true })
          .children(
            h.label.class("flex flex-col gap-1 text-sm font-medium").children(
              "Name",
              h.input
                .attr("maxlength", "60")
                .class(field)
                .value(s.displayName)
                .on("input", ({ value }) => Message.ChangedBotSetting({ field: "displayName", value })),
            ),
            h.label.class("flex flex-col gap-1 text-sm font-medium").children(
              "In Groups, reply when",
              h.select
                .class(field)
                .on("change", ({ value }) => Message.ChangedBotSetting({ field: "replyIn", value }))
                .children(
                  h.option
                    .attr("value", "mention")
                    .selected(s.replyIn === "mention")
                    .children("Someone @mentions it"),
                  h.option
                    .attr("value", "mention-or-reply")
                    .selected(s.replyIn === "mention-or-reply")
                    .children("@mentioned, or a reply to it"),
                ),
            ),
            Button(h, "primary").attr("type", "submit").children("Save"),
          ),
        h.section.attr("aria-label", "Always allowed").children(
          h.h3.class("mb-1 text-sm font-semibold").children("Always allowed"),
          h.p
            .class("mb-2 text-xs text-[var(--muted)]")
            .children("The Bot does these without asking. Remove one to be asked again."),
          rules.length === 0
            ? h.p.class("text-sm text-[var(--muted)]").children("Nothing yet.")
            : h.ul.class("flex flex-col divide-y divide-[var(--rule)]").children(
                rules.map((r) =>
                  h.li
                    .key(r.id)
                    .class("flex items-center gap-2 py-2")
                    .children(
                      h.span.class("rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs").children(r.tool),
                      h.code.class("min-w-0 flex-1 truncate font-mono text-xs").children(r.pattern ?? "any"),
                      Button(h, "danger")
                        .class("h-7 px-2 text-xs")
                        .attr("aria-label", `Remove rule ${r.tool} ${r.pattern ?? ""}`)
                        .on("click", Message.ClickedRemoveRule({ botId: s.botId, ruleId: r.id }))
                        .children("Remove"),
                    ),
                ),
              ),
        ),
        Button(h, "danger")
          .on("click", Message.ClickedDeleteBot({ botId: s.botId }))
          .children("Delete Bot"),
      )
    }
  }
}

export const SheetView = (h: H, model: Model) => {
  const s = model.ui.sheet
  const full = s?._tag === "GroupSettings"
  return SheetBox(h, {
    label: s ? titleOf(s) : "Dialog",
    open: s !== null,
    onCancel: Message.ClosedSheet(),
    full,
  }).children(s ? [Header(h, titleOf(s), full), body(h, model, s)] : null)
}
