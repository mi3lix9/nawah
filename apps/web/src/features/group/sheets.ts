import { Button, Icon, IconButton, Sheet as SheetBox } from "@nawah/ui"
import { confirmBody, EditContactDialog, editContactTitle, PeoplePicker, pickerTitle } from "../privacy/view.ts"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type Sheet } from "../../app/model.ts"
import { can } from "@nawah/client"
import { AppRoute } from "../../app/route.ts"
import { botDot } from "../../app/select.ts"
import { BotSettingsDialog } from "../bot/view.ts"
import { SettingsGroup, SettingsRow } from "../settings/list.ts"
import { PasswordDialog } from "../settings/password.ts"
import { CommandBox } from "../settings/view.ts"
import { StatusPicker } from "../status/view.ts"
import { BotAvatar, PhotoLightbox } from "./photo.ts"
import { GroupSettings } from "./settings.ts"
import { RoomGlyph, RoomIconPicker } from "./header.ts"
import { t } from "../../i18n.ts"
import { DeleteThreadConfirm } from "../thread/threads.ts"
import { PermissionsPanel, PrivatePicker, ScopeTabs, scopeOf } from "./roles.ts"
import { ProfileView } from "../conversation/profile.ts"
import { PageFrame } from "../bot/page.ts"
import { findMessage } from "../conversation/update.ts"
import { MediaViewerBody } from "../content/view.ts"
import { DeleteMessagesConfirm, ForwardPicker } from "../conversation/select.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

/** `full`: on mobile the sheet is a screen, so Close becomes a Back arrow on the left, like a native screen header. */
/** `back`: a Back arrow before the title, to the sheet this one was opened from; on a full mobile screen it is the only arrow. */
const Header = (h: H, title: string, full: boolean, back: Message | null) =>
  h.header
    .class(
      "flex items-center justify-between border-b border-[var(--rule)] px-5 py-3",
      back && "gap-2 ps-2",
      full &&
        "max-md:sticky max-md:top-0 max-md:z-10 max-md:justify-start max-md:gap-2 max-md:bg-[var(--bg)] max-md:px-2",
    )
    .children(
      back
        ? IconButton(h, { label: t("common.back"), icon: "back" })
            .class("rtl:-scale-x-100")
            .on("click", back)
        : null,
      h.h2.class("min-w-0 flex-1 truncate text-lg font-semibold").children(title),
      full
        ? h.button
            .attrs({ type: "button", "aria-label": t("common.close"), title: t("common.close") })
            .class(
              "inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)] max-md:order-first",
              back && "max-md:hidden",
            )
            .on("click", Message.ClosedSheet())
            .children(
              h.span.class("md:hidden").children(Icon(h, "back", 22)),
              h.span.class("max-md:hidden").children(Icon(h, "close", 20)),
            )
        : IconButton(h, { label: t("common.close"), icon: "close" }).on("click", Message.ClosedSheet()),
    )

/** Invite people with a link, or add one of my Bots: one place for both. */
const AddMembers = (h: H, model: Model, s: Extract<Sheet, { _tag: "AddMembers" }>) => {
  const url = s.invite
    ? `${location.origin}${location.pathname}${AppRoute.Join.href({ params: { code: s.invite.code } })}`
    : null
  const members = new Set(model.store.groups[s.groupId]?.members.map((m) => m.memberId as string) ?? [])
  const bots = model.store.bots
  const perms = model.store.groups[s.groupId]?.myPermissions ?? []
  return h.div.class("flex flex-col gap-4 px-3 pt-3 pb-5").children(
    !can(perms, "CreateInvites")
      ? null
      : h.section
          .attr("aria-label", t("group.invite"))
          .children(
            h.h3
              .class("px-3 pb-1 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase")
              .children(t("group.invite")),
            h.div
              .class("rounded-lg bg-[var(--surface)] p-3")
              .children(
                h.p.class("text-sm text-[var(--ink-2)]").children(t("invite.anyone")),
                url
                  ? CommandBox(h, model, url)
                  : h.p.attr("role", "status").class("mt-3 text-sm text-[var(--muted)]").children(t("invite.making")),
              ),
          ),
    !can(perms, "AddBots")
      ? null
      : SettingsGroup(
          h,
          { title: t("group.addBot") },
          bots.length === 0 ? h.li.class("px-3 py-2 text-sm text-[var(--muted)]").children(t("addBot.none")) : null,
          ...bots.map((b) =>
            SettingsRow(h, {
              key: b.bot.id,
              ariaLabel: b.bot.displayName,
              lead: BotAvatar(h, model, b.bot, { size: 36, dot: botDot(model.store, b) }),
              label: h.span.attr("dir", "auto").class("font-medium").children(b.bot.displayName),
              trailing: members.has(b.bot.id)
                ? h.span.class("text-sm text-[var(--muted)]").children(t("addBot.here"))
                : Button(h, "primary")
                    .class("h-8")
                    .on("click", Message.ClickedAddBotTo({ groupId: s.groupId, botId: b.bot.id }))
                    .children(t("common.add")),
            }),
          ),
        ),
  )
}

const SectionSelect = (h: H, model: Model, groupId: string, value: string, pick: (value: string) => Message) =>
  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
    t("addRoom.section"),
    h.select
      .class(field)
      .on("change", ({ value }) => pick(value))
      .children(
        h.option
          .attr("value", "")
          .selected(value === "")
          .children(t("addRoom.noSection")),
        (model.store.groups[groupId]?.sections ?? []).map((sec) =>
          h.option
            .attr("value", sec.id)
            .selected(value === sec.id)
            .children(sec.name),
        ),
      ),
  )

const RoomSettings = (h: H, model: Model, s: Extract<Sheet, { _tag: "RoomSettings" }>) =>
  h.form
    .attr("aria-label", t("roomSettings"))
    .class("flex flex-col gap-4 p-5")
    .on("submit", Message.SubmittedRoomSettings(), { preventDefault: true })
    .children(
      h.label.class("flex flex-col gap-1 text-sm font-medium").children(
        t("addRoom.name"),
        h.input
          .attrs({ maxlength: "40", dir: "ltr" })
          .class(field)
          .value(s.name)
          .on("input", ({ value }) => Message.ChangedRoomSetting({ field: "name", value })),
      ),
      h.label.class("flex flex-col gap-1 text-sm font-medium").children(
        t("roomTopic"),
        h.input
          .attrs({ maxlength: "250", dir: "auto" })
          .class(field)
          .value(s.topic)
          .on("input", ({ value }) => Message.ChangedRoomSetting({ field: "topic", value })),
      ),
      RoomIconPicker(h, s.icon, (value) => Message.ChangedRoomSetting({ field: "icon", value })),
      SectionSelect(h, model, s.groupId, s.sectionId, (value) =>
        Message.ChangedRoomSetting({ field: "sectionId", value }),
      ),
      Button(h, "primary")
        .attr("type", "submit")
        .disabled(s.name === "" || model.ui.busy.includes(Busy.saveRoom))
        .children(t("common.save")),
      // The last room stays: a Group always has one.
      (model.store.groups[s.groupId]?.rooms.length ?? 0) <= 1
        ? null
        : h.div.class("flex flex-col gap-1 border-t border-[var(--rule)] pt-4").children(
            Button(h, "danger")
              .attr("type", "button")
              .disabled(model.ui.busy.includes(Busy.saveRoom))
              .on("click", Message.ClickedDeleteRoom({ roomId: s.roomId }))
              .children(Icon(h, "trash", 16), t("deleteRoom")),
            h.p.class("text-xs text-[var(--muted)]").children(t("deleteRoomHint")),
          ),
    )

const DeleteRoomConfirm = (h: H, model: Model, s: Extract<Sheet, { _tag: "DeleteRoom" }>) =>
  h.div.class("flex flex-col gap-4 p-5").children(
    h.p
      .attr("dir", "auto")
      .class("text-sm text-[var(--ink-2)]")
      .children(t("deleteRoomBody", { name: s.name })),
    h.div.class("flex justify-end gap-2").children(
      Button(h, "ghost").on("click", Message.ClosedSheet()).children(t("common.cancel")),
      Button(h, "danger")
        .disabled(model.ui.busy.includes(Busy.saveRoom))
        .on("click", Message.ConfirmedDeleteRoom())
        .children(Icon(h, "trash", 16), t("deleteRoom")),
    ),
  )

const RemoveMemberConfirm = (h: H, model: Model, s: Extract<Sheet, { _tag: "RemoveMember" }>) =>
  h.div.class("flex flex-col gap-4 p-5").children(
    h.p
      .attr("dir", "auto")
      .class("text-sm text-[var(--ink-2)]")
      .children(t("members.removeBody", { name: s.name })),
    h.div.class("flex justify-end gap-2").children(
      Button(h, "ghost").on("click", Message.ClosedSheet()).children(t("common.cancel")),
      Button(h, "danger")
        .disabled(model.ui.busy.includes(Busy.removeMember))
        .on("click", Message.ConfirmedRemoveMember())
        .children(Icon(h, "logout", 16), t("members.remove")),
    ),
  )

const SectionSettings = (h: H, model: Model, s: Extract<Sheet, { _tag: "SectionSettings" }>) => {
  const busy = model.ui.busy.includes(Busy.saveSection)
  return h.form
    .class("flex flex-col gap-4 p-5")
    .on("submit", Message.SubmittedSection(), { preventDefault: true })
    .children(
      h.label.class("flex flex-col gap-1 text-sm font-medium").children(
        t("sectionName"),
        h.input
          .attrs({ maxlength: "40", dir: "auto", placeholder: t("newSection") })
          .class(field)
          .value(s.name)
          .on("input", ({ value }) => Message.ChangedSectionName({ value })),
      ),
      Button(h, "primary")
        .attr("type", "submit")
        .disabled(s.name.trim() === "" || busy)
        .children(s.sectionId === null ? t("addSection") : t("common.save")),
      s.sectionId === null
        ? null
        : h.div.class("flex flex-col gap-1 border-t border-[var(--rule)] pt-4").children(
            Button(h, "danger")
              .attr("type", "button")
              .disabled(busy)
              .on("click", Message.ClickedDeleteSection())
              .children(Icon(h, "trash", 16), t("deleteSection")),
            h.p.class("text-xs text-[var(--muted)]").children(t("deleteSectionHint")),
          ),
    )
}

const titleOf = (s: Sheet): string =>
  s._tag === "EditContact"
    ? editContactTitle(s)
    : s._tag === "ConfirmRemoveContact"
      ? t("contacts.removeName", { name: s.name })
      : s._tag === "ConfirmBlock"
        ? t(s.block ? "blocked.blockName" : "blocked.unblockName", { name: s.name })
        : s._tag === "PickPeople"
          ? pickerTitle(s)
          : oldTitleOf(s)

const oldTitleOf = (s: Sheet) =>
  s._tag === "RoomSettings"
    ? `#${s.name}`
    : s._tag === "SectionSettings"
      ? s.sectionId === null
        ? t("newSection")
        : t("section")
      : s._tag === "Status"
        ? t("setStatus")
        : s._tag === "AddMembers"
          ? t("addMembers")
          : s._tag === "AddRoom"
            ? t("group.addRoom")
            : s._tag === "GroupSettings"
              ? t("settings.title")
              : s._tag === "ConfirmRevoke"
                ? t("me.revokeTitle", { name: s.name })
                : s._tag === "DeleteThread"
                  ? t("threads.delete")
                  : s._tag === "ChangePassword"
                    ? t("mySettings.changePassword")
                    : s._tag === "PhotoView"
                      ? s.name
                      : s._tag === "MediaViewer"
                        ? t("viewer.title")
                        : s._tag === "HtmlPage"
                          ? s.title
                          : s._tag === "Profile"
                            ? t("profile.title")
                            : s._tag === "DeleteMessages"
                              ? t("select.deleteTitle", { count: s.ids.length })
                              : s._tag === "Forward"
                                ? t("select.forwardTo")
                                : s._tag === "DeleteRoom"
                                  ? t("deleteRoom")
                                  : s._tag === "RemoveMember"
                                    ? t("members.remove")
                                    : t("title.botSettings")

const body = (h: H, model: Model, s: Sheet) => {
  switch (s._tag) {
    case "Status":
      return StatusPicker(h, model)
    case "DeleteThread":
      return DeleteThreadConfirm(h, s.rootId)
    case "DeleteMessages":
      return DeleteMessagesConfirm(h, s.ids)
    case "Forward":
      return ForwardPicker(h, model, s)
    case "ChangePassword":
      return PasswordDialog(h, model)
    case "PhotoView":
      return PhotoLightbox(h, model, s.key, s.name)
    case "MediaViewer":
      return MediaViewerBody(h, model, s.messageId, s.index, s.zoom)
    case "Profile":
      return ProfileView(h, model, s.id)
    case "HtmlPage": {
      const m = findMessage(model, s.messageId)
      return m?.kind === "bot-html" ? PageFrame(h, model, m, true) : null
    }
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
    case "AddMembers":
      return AddMembers(h, model, s)
    case "EditContact":
      return EditContactDialog(h, model, s)
    case "ConfirmRemoveContact":
      return confirmBody(h, t("contacts.removeBody"), t("contacts.remove"), Message.ConfirmedRemoveContact())
    case "ConfirmBlock":
      return confirmBody(
        h,
        t(s.block ? "blocked.blockBody" : "blocked.unblockBody", { name: s.name }),
        t(s.block ? "blocked.block" : "blocked.unblock"),
        Message.ConfirmedBlock(),
      )
    case "PickPeople":
      return PeoplePicker(h, model, s)
    case "RoomSettings":
    case "SectionSettings": {
      const form = s._tag === "RoomSettings" ? RoomSettings(h, model, s) : SectionSettings(h, model, s)
      const view = model.store.groups[s.groupId]
      // With ManageRoles, a room's or Section's settings have General and Permissions.
      if (!view || !can(view.myPermissions, "ManageRoles") || scopeOf(s) === null) return form
      return h.div.children(ScopeTabs(h, s), s.perms ? PermissionsPanel(h, model, s) : form)
    }
    case "DeleteRoom":
      return DeleteRoomConfirm(h, model, s)
    case "RemoveMember":
      return RemoveMemberConfirm(h, model, s)
    case "AddRoom": {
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
          RoomIconPicker(h, s.icon, (value) => Message.ChangedRoomField({ field: "icon", value })),
          SectionSelect(h, model, s.groupId, s.sectionId, (value) =>
            Message.ChangedRoomField({ field: "sectionId", value }),
          ),
          PrivatePicker(h, model, s),
          Button(h, "primary")
            .attr("type", "submit")
            .disabled(s.name === "" || model.ui.busy.includes(Busy.createRoom))
            .children(t("group.addRoom")),
        )
    }
    case "GroupSettings":
      return GroupSettings(h, model, s)
    case "BotSettings":
      return BotSettingsDialog(h, model, s)
  }
}

/** Room and section editors opened from Group settings go back to it; opened elsewhere, Back closes them. */
const back = (s: Sheet) =>
  (s._tag === "RoomSettings" || s._tag === "SectionSettings") && s.fromGroup
    ? Message.ClickedGroupSettings({ groupId: s.groupId })
    : null

export const SheetView = (h: H, model: Model) => {
  const s = model.ui.sheet
  const full =
    s?._tag === "GroupSettings" ||
    s?._tag === "HtmlPage" ||
    s?._tag === "RoomSettings" ||
    s?._tag === "SectionSettings" ||
    s?._tag === "MediaViewer"
  return SheetBox(h, {
    label: s ? titleOf(s) : t("dialog"),
    open: s !== null,
    onCancel: Message.ClosedSheet(),
    full,
  })
    .class(s?._tag === "ChangePassword" && "md:max-w-md")
    .class(
      (s?._tag === "DeleteThread" ||
        s?._tag === "DeleteRoom" ||
        s?._tag === "RemoveMember" ||
        s?._tag === "DeleteMessages" ||
        s?._tag === "EditContact" ||
        s?._tag === "ConfirmRemoveContact" ||
        s?._tag === "ConfirmBlock") &&
        "md:max-w-md",
    )
    .class((s?._tag === "Forward" || s?._tag === "PickPeople") && "md:max-w-[440px]")
    .class(s?._tag === "Status" && "md:max-w-[440px]")
    .class(s?._tag === "Profile" && "md:max-w-[420px]")
    .class(s?._tag === "BotSettings" && "md:max-h-[calc(100dvh-48px)]")
    .class(s?._tag === "GroupSettings" && "md:h-[min(720px,85vh)] md:w-[min(720px,calc(100vw-48px))]")
    .class(
      s?._tag === "MediaViewer" &&
        "flex-col overflow-hidden border-0 bg-black text-white open:flex md:h-[calc(100dvh-48px)] md:max-h-none md:w-[calc(100vw-48px)] md:max-w-none [&>header]:border-white/10 [&>header]:bg-black [&>header_button]:text-white",
    )
    .class(
      s?._tag === "HtmlPage" &&
        "flex-col overflow-hidden open:flex md:h-[calc(100dvh-48px)] md:max-h-none md:w-[calc(100vw-48px)] md:max-w-none",
    )
    .children(s ? [Header(h, titleOf(s), full, back(s)), body(h, model, s)] : null)
}
