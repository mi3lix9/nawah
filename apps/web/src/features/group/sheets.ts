import { Avatar, BotBadge, Button, IconButton, Sheet as SheetBox } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type Sheet } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { botDot, botStateWords, presenceOf, presenceWords } from "../../app/select.ts"
import { CommandBox } from "../me/view.ts"
import { GroupAvatar } from "./photo.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const Header = (h: H, title: string) =>
  h.header
    .class("flex items-center justify-between border-b border-[var(--rule)] px-5 py-3")
    .children(
      h.h2.class("text-lg font-semibold").children(title),
      IconButton(h, { label: t("common.close"), icon: "close" }).on("click", Message.ClosedSheet()),
    )

const MemberRow = (
  h: H,
  name: string,
  avatar: View.Input<Message>,
  sub: View.Input<Message>,
  role: "owner" | "admin" | "member" | undefined,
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
          h.span
            .class("flex items-center gap-1.5 font-medium")
            .children(h.span.attr("dir", "auto").children(name), extra ?? null),
          h.span.class("block truncate text-xs text-[var(--muted)]").children(sub),
        ),
      role
        ? h.span
            .class(
              "rounded-md px-1.5 py-0.5 text-xs font-semibold",
              role === "member" ? "text-[var(--muted)]" : "bg-[var(--accent-soft)] text-[var(--accent)]",
            )
            .children(t(`role.${role}`))
        : null,
    )

const GroupSettings = (h: H, model: Model, s: Extract<Sheet, { _tag: "GroupSettings" }>) => {
  const view = model.store.groups[s.groupId]
  if (!view) return h.p.attr("role", "status").class("p-5 text-sm text-[var(--muted)]").children(t("common.loading"))
  const canEdit = view.me.role !== "member"
  const roleOf = (id: string) => view.members.find((m) => m.memberId === id)?.role
  const name = s.name.trim()
  const hasPhoto = view.group.photoUpdatedAt !== null
  return h.div.class("flex flex-col gap-5 p-5").children(
    h.section
      .attr("aria-label", t("photo"))
      .class("flex items-center gap-4")
      .children(
        GroupAvatar(h, model, view.group, 72, t("groupPhoto", { name: view.group.name })),
        canEdit
          ? h.div.class("flex flex-wrap gap-2").children(
              h.label
                .class(
                  "inline-flex h-9 cursor-pointer items-center rounded-full border border-[var(--rule-strong)] px-4 text-sm font-semibold hover:bg-[var(--hover)] focus-within:outline-2 focus-within:outline-[var(--accent)]",
                )
                .children(
                  t("settings.changePhoto"),
                  h.input
                    .attrs({ type: "file", accept: "image/*" })
                    .class("sr-only")
                    .value("")
                    .on("change", ({ files }) => Message.PickedGroupPhoto({ files })),
                ),
              hasPhoto
                ? Button(h, "ghost")
                    .class("h-9")
                    .on("click", Message.ClickedRemovePhoto())
                    .children(t("settings.removePhoto"))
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
              t("new.name"),
              h.input
                .attrs({ "aria-label": t("new.groupName"), maxlength: "80", dir: "auto" })
                .class(field)
                .value(s.name)
                .on("input", ({ value }) => Message.ChangedGroupName({ value })),
            ),
            Button(h, "primary")
              .attrs({ type: "submit", "aria-label": t("settings.saveName") })
              .disabled(
                name === "" || name.length > 80 || name === view.group.name || model.ui.busy.includes(Busy.saveGroup),
              )
              .children(t("common.save")),
          )
      : h.div.children(
          h.p.class("text-sm font-medium text-[var(--muted)]").children(t("new.name")),
          h.p.attr("dir", "auto").class("text-[17px] font-semibold").children(view.group.name),
        ),
    h.section.attr("aria-label", t("membersTitle")).children(
      h.h3.class("mb-1 text-sm font-semibold").children(t("membersTitle")),
      !s.members
        ? h.p.attr("role", "status").class("text-sm text-[var(--muted)]").children(t("common.loading"))
        : h.ul.class("flex flex-col").children(
            s.members.people.map((p) =>
              MemberRow(
                h,
                p.person.displayName,
                Avatar(h, {
                  name: p.person.displayName,
                  color: p.person.avatarColor,
                  size: 36,
                  dot: presenceOf(model.store, p),
                }),
                [
                  h.span.attr("dir", "ltr").children(`@${p.person.handle}`),
                  ` · ${presenceWords(presenceOf(model.store, p))}`,
                ],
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
                [
                  h.span.attr("dir", "ltr").children(`@${b.bot.handle}`),
                  ` · ${botStateWords(b.status.state, b.status.detail)}`,
                ],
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
    ? t("group.invite")
    : s._tag === "AddRoom"
      ? t("group.addRoom")
      : s._tag === "AddBot"
        ? t("group.addBot")
        : s._tag === "GroupSettings"
          ? t("settings.title")
          : s._tag === "ConfirmRevoke"
            ? t("me.revokeTitle", { name: s.name })
            : t("title.botSettings")

const body = (h: H, model: Model, s: Sheet) => {
  switch (s._tag) {
    case "ConfirmRevoke":
      return h.div.class("flex flex-col gap-4 p-5").children(
        h.p.class("text-sm text-[var(--ink-2)]").children(t("me.revokeBody")),
        h.div.class("flex justify-end gap-2").children(
          Button(h, "ghost").on("click", Message.ClosedSheet()).children(t("common.cancel")),
          Button(h, "danger")
            .on("click", Message.ConfirmedRevoke({ connectorId: s.connectorId }))
            .children(t("me.revoke")),
        ),
      )
    case "Invite": {
      const url = s.invite
        ? `${location.origin}${location.pathname}${AppRoute.Join.href({ params: { code: s.invite.code } })}`
        : null
      return h.div
        .class("p-5")
        .children(
          h.p.class("text-sm text-[var(--ink-2)]").children(t("invite.anyone")),
          url
            ? CommandBox(h, model, url)
            : h.p.attr("role", "status").class("mt-3 text-sm text-[var(--muted)]").children(t("invite.making")),
        )
    }
    case "AddRoom": {
      const view = model.store.groups[s.groupId]
      return h.form
        .class("flex flex-col gap-3 p-5")
        .on("submit", Message.SubmittedRoom(), { preventDefault: true })
        .children(
          h.label.class("flex flex-col gap-1 text-sm font-medium").children(
            t("addRoom.name"),
            h.input
              .attrs({ placeholder: t("addRoom.placeholder"), maxlength: "40" })
              .class(field)
              .value(s.name)
              .on("input", ({ value }) => Message.ChangedRoomField({ field: "name", value })),
          ),
          h.label.class("flex flex-col gap-1 text-sm font-medium").children(
            t("addRoom.section"),
            h.select
              .class(field)
              .on("change", ({ value }) => Message.ChangedRoomField({ field: "sectionId", value }))
              .children(
                h.option
                  .attr("value", "")
                  .selected(s.sectionId === "")
                  .children(t("addRoom.noSection")),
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
            .children(t("group.addRoom")),
        )
    }
    case "AddBot": {
      const members = new Set(model.store.groups[s.groupId]?.members.map((m) => m.memberId as string) ?? [])
      const bots = model.store.bots
      return h.div.class("p-5").children(
        bots.length === 0
          ? h.p.class("text-sm text-[var(--muted)]").children(t("addBot.none"))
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
                    h.span.attr("dir", "auto").class("flex-1 font-medium").children(b.bot.displayName),
                    members.has(b.bot.id)
                      ? h.span.class("text-sm text-[var(--muted)]").children(t("addBot.here"))
                      : Button(h, "primary")
                          .class("h-8")
                          .on("click", Message.ClickedAddBotTo({ groupId: s.groupId, botId: b.bot.id }))
                          .children(t("common.add")),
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
              t("new.name"),
              h.input
                .attrs({ maxlength: "60", dir: "auto" })
                .class(field)
                .value(s.displayName)
                .on("input", ({ value }) => Message.ChangedBotSetting({ field: "displayName", value })),
            ),
            h.label.class("flex flex-col gap-1 text-sm font-medium").children(
              t("new.replyWhen"),
              h.select
                .class(field)
                .on("change", ({ value }) => Message.ChangedBotSetting({ field: "replyIn", value }))
                .children(
                  h.option
                    .attr("value", "mention")
                    .selected(s.replyIn === "mention")
                    .children(t("new.replyMention")),
                  h.option
                    .attr("value", "mention-or-reply")
                    .selected(s.replyIn === "mention-or-reply")
                    .children(t("new.replyMentionOrReply")),
                ),
            ),
            Button(h, "primary").attr("type", "submit").children(t("common.save")),
          ),
        h.section.attr("aria-label", t("approval.alwaysAllowed")).children(
          h.h3.class("mb-1 text-sm font-semibold").children(t("approval.alwaysAllowed")),
          h.p.class("mb-2 text-xs text-[var(--muted)]").children(t("botSettings.alwaysHint")),
          rules.length === 0
            ? h.p.class("text-sm text-[var(--muted)]").children(t("botSettings.nothing"))
            : h.ul.class("flex flex-col divide-y divide-[var(--rule)]").children(
                rules.map((r) =>
                  h.li
                    .key(r.id)
                    .class("flex items-center gap-2 py-2")
                    .children(
                      h.span.class("rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs").children(r.tool),
                      r.pattern
                        ? h.code
                            .attr("dir", "ltr")
                            .class("min-w-0 flex-1 truncate text-start font-mono text-xs")
                            .children(r.pattern)
                        : h.span.class("min-w-0 flex-1 text-xs text-[var(--muted)]").children(t("botSettings.any")),
                      Button(h, "danger")
                        .class("h-7 px-2 text-xs")
                        .attr(
                          "aria-label",
                          t("botSettings.removeRule", { tool: r.tool, pattern: r.pattern ?? "" }).trim(),
                        )
                        .on("click", Message.ClickedRemoveRule({ botId: s.botId, ruleId: r.id }))
                        .children(t("common.remove")),
                    ),
                ),
              ),
        ),
        Button(h, "danger")
          .on("click", Message.ClickedDeleteBot({ botId: s.botId }))
          .children(t("botSettings.delete")),
      )
    }
  }
}

export const SheetView = (h: H, model: Model) => {
  const s = model.ui.sheet
  return SheetBox(h, {
    label: s ? titleOf(s) : t("dialog"),
    open: s !== null,
    onCancel: Message.ClosedSheet(),
  }).children(s ? [Header(h, titleOf(s)), body(h, model, s)] : null)
}
