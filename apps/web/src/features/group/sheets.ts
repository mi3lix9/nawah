import { Avatar, BotBadge, Button, IconButton, Sheet as SheetBox } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type Sheet } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { botDot, botStateWords, presenceOf, presenceWords } from "../../app/select.ts"
import { CommandBox } from "../settings/view.ts"
import { GroupAvatar, PersonAvatar } from "./photo.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const Header = (h: H, title: string) =>
  h.header
    .class("flex items-center justify-between border-b border-[var(--rule)] px-5 py-3")
    .children(
      h.h2.class("text-lg font-semibold").children(title),
      IconButton(h, { label: "Close", icon: "close" }).on("click", Message.ClosedSheet()),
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
    .class("flex items-center gap-3 py-1.5")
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
            .class(
              "rounded-md px-1.5 py-0.5 text-xs font-semibold",
              role === "Member" ? "text-[var(--muted)]" : "bg-[var(--accent-soft)] text-[var(--accent)]",
            )
            .children(role)
        : null,
    )

const GroupSettings = (h: H, model: Model, s: Extract<Sheet, { _tag: "GroupSettings" }>) => {
  const view = model.store.groups[s.groupId]
  if (!view) return h.p.attr("role", "status").class("p-5 text-sm text-[var(--muted)]").children("Loading…")
  const canEdit = view.me.role !== "member"
  const roleOf = (id: string) => {
    const role = view.members.find((m) => m.memberId === id)?.role
    return role ? roleWords[role] : undefined
  }
  const name = s.name.trim()
  const hasPhoto = view.group.photoUpdatedAt !== null
  return h.div.class("flex flex-col gap-5 p-5").children(
    h.section
      .attr("aria-label", "Photo")
      .class("flex items-center gap-4")
      .children(
        GroupAvatar(h, model, view.group, 72, `${view.group.name} photo`),
        canEdit
          ? h.div.class("flex flex-wrap gap-2").children(
              h.label
                .class(
                  "inline-flex h-9 cursor-pointer items-center rounded-full border border-[var(--rule-strong)] px-4 text-sm font-semibold hover:bg-[var(--hover)] focus-within:outline-2 focus-within:outline-[var(--accent)]",
                )
                .children(
                  "Change photo",
                  h.input
                    .attrs({ type: "file", accept: "image/*" })
                    .class("sr-only")
                    .value("")
                    .on("change", ({ files }) => Message.PickedGroupPhoto({ files })),
                ),
              hasPhoto
                ? Button(h, "ghost").class("h-9").on("click", Message.ClickedRemovePhoto()).children("Remove photo")
                : null,
            )
          : null,
      ),
    s.error ? h.p.attr("role", "alert").class("rounded-xl bg-[var(--warn-soft)] p-3 text-sm").children(s.error) : null,
    canEdit
      ? h.form
          .class("flex items-end gap-2")
          .on("submit", Message.SubmittedGroupName(), { preventDefault: true })
          .children(
            h.label.class("flex flex-1 flex-col gap-1 text-sm font-medium").children(
              "Name",
              h.input
                .attrs({ "aria-label": "Group name", maxlength: "80" })
                .class(field)
                .value(s.name)
                .on("input", ({ value }) => Message.ChangedGroupName({ value })),
            ),
            Button(h, "primary")
              .attrs({ type: "submit", "aria-label": "Save name" })
              .disabled(
                name === "" || name.length > 80 || name === view.group.name || model.ui.busy.includes(Busy.saveGroup),
              )
              .children("Save"),
          )
      : h.div.children(
          h.p.class("text-sm font-medium text-[var(--muted)]").children("Name"),
          h.p.class("text-[17px] font-semibold").children(view.group.name),
        ),
    h.section.attr("aria-label", "Members").children(
      h.h3.class("mb-1 text-sm font-semibold").children("Members"),
      !s.members
        ? h.p.attr("role", "status").class("text-sm text-[var(--muted)]").children("Loading…")
        : h.ul.class("flex flex-col").children(
            s.members.people.map((p) =>
              MemberRow(
                h,
                p.person.displayName,
                PersonAvatar(h, model, p.person, {
                  name: p.person.displayName,
                  color: p.person.avatarColor,
                  size: 36,
                  dot: presenceOf(model.store, p),
                }),
                `@${p.person.handle} · ${presenceWords(presenceOf(model.store, p))}`,
                roleOf(p.person.id),
              ),
            ),
            s.members.bots.map((b) =>
              MemberRow(
                h,
                b.bot.displayName,
                Avatar(h, {
                  name: b.bot.displayName,
                  color: "#4f46e5",
                  bot: true,
                  size: 36,
                  dot: botDot(model.store, b),
                }),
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
                    Avatar(h, {
                      name: b.bot.displayName,
                      color: "#4f46e5",
                      bot: true,
                      size: 36,
                      dot: botDot(model.store, b),
                    }),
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
      return h.div.class("flex flex-col gap-4 p-5").children(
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
  return SheetBox(h, { label: s ? titleOf(s) : "Dialog", open: s !== null, onCancel: Message.ClosedSheet() }).children(
    s ? [Header(h, titleOf(s)), body(h, model, s)] : null,
  )
}
