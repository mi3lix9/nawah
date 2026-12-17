import { BotBadge, Button, Icon, IconButton, Sheet as SheetBox } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type Sheet } from "../../app/model.ts"
import { AppRoute, roomHref } from "../../app/route.ts"
import { botDot, botStateWords, orderedRooms, presenceOf, presenceWords } from "../../app/select.ts"
import { BotRunFields } from "../bot/view.ts"
import { SettingsGroup, SettingsRow } from "../settings/list.ts"
import { CommandBox } from "../settings/view.ts"
import { RoomGlyph, RoomIconPicker } from "./header.ts"
import { BotAvatar, GroupAvatar, PersonAvatar, PhotoButtons, PhotoError } from "./photo.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

const field =
  "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

/** `full`: on mobile the sheet is a screen, so Close becomes a Back arrow on the left, like a native screen header. */
/** `back`: a Back arrow before the title, to the sheet this one was opened from. */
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
              "inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] transition hover:bg-[var(--hover)] hover:text-[var(--ink)] max-md:order-first",
            )
            .on("click", Message.ClosedSheet())
            .children(
              h.span.class("md:hidden").children(Icon(h, "back", 22)),
              h.span.class("max-md:hidden").children(Icon(h, "close", 20)),
            )
        : IconButton(h, { label: t("common.close"), icon: "close" }).on("click", Message.ClosedSheet()),
    )

const RoleTag = (h: H, role: "owner" | "admin" | "member" | undefined) =>
  role
    ? h.span
        .class("text-xs font-medium", role === "member" ? "text-[var(--muted)]" : "text-[var(--accent)]")
        .children(t(`role.${role}`))
    : null

const GroupSettings = (h: H, model: Model, s: Extract<Sheet, { _tag: "GroupSettings" }>) => {
  const view = model.store.groups[s.groupId]
  if (!view) return h.p.attr("role", "status").class("p-5 text-sm text-[var(--muted)]").children(t("common.loading"))
  const groupId = view.group.id
  const canEdit = view.me.role !== "member"
  const roleOf = (id: string) => view.members.find((m) => m.memberId === id)?.role
  const name = s.name.trim()
  const hasPhoto = view.group.photoUpdatedAt !== null
  const count = s.members ? s.members.people.length + s.members.bots.length : view.members.length
  const online = s.members?.people.filter((p) => presenceOf(model.store, p) === "online").length ?? 0
  const photo = GroupAvatar(h, model, view.group, 80, t("groupPhoto", { name: view.group.name }))
  const rooms = orderedRooms(view)
  return h.div.class("flex flex-col gap-4 bg-[var(--bg)] px-3 pt-3 pb-5 max-md:min-h-[calc(100dvh-61px)]").children(
    h.section
      .attr("aria-label", t("photo"))
      .class("flex flex-col items-center gap-0.5 text-center")
      .children(
        canEdit
          ? h.label
              .attr("title", t("settings.changePhoto"))
              .class(
                "group relative cursor-pointer rounded-[22px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)]",
              )
              .children(
                photo,
                h.span
                  .attr("aria-hidden", "true")
                  .class(
                    "absolute -end-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--bg)] bg-[var(--accent)] text-[var(--accent-ink)] transition group-hover:scale-110",
                  )
                  .children(Icon(h, "edit", 13)),
                h.input
                  .attrs({ type: "file", accept: "image/*", "aria-label": t("settings.changePhoto") })
                  .class("sr-only")
                  .value("")
                  .on("change", ({ files }) => Message.PickedGroupPhoto({ files })),
              )
          : photo,
        h.p.attr("dir", "auto").class("mt-2 text-lg font-semibold").children(view.group.name),
        h.p
          .class("text-sm text-[var(--muted)]")
          .children(
            [t("group.members", { count }), online > 0 ? t("onlineCount", { count: online }) : null]
              .filter(Boolean)
              .join(" · "),
          ),
        canEdit && hasPhoto
          ? h.button
              .attr("type", "button")
              .class("text-xs font-medium text-[var(--muted)] hover:text-[var(--danger)]")
              .on("click", Message.ClickedRemovePhoto())
              .children(t("settings.removePhoto"))
          : null,
      ),
    PhotoError(h, s.error),
    canEdit
      ? h.form
          .attr("aria-label", t("new.name"))
          .class("flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-1.5")
          .on("submit", Message.SubmittedGroupName(), { preventDefault: true })
          .children(
            h.label.class("flex min-w-0 flex-1 flex-col").children(
              h.span.class("text-xs font-medium text-[var(--accent)]").children(t("new.groupName")),
              h.input
                .attrs({ "aria-label": t("new.groupName"), maxlength: "80", dir: "auto" })
                .class("h-7 w-full bg-transparent text-[15px] outline-none")
                .value(s.name)
                .on("input", ({ value }) => Message.ChangedGroupName({ value })),
            ),
            Button(h, "primary")
              .attrs({ type: "submit", "aria-label": t("settings.saveName") })
              .class("h-8 px-3")
              .disabled(
                name === "" || name.length > 80 || name === view.group.name || model.ui.busy.includes(Busy.saveGroup),
              )
              .children(t("common.save")),
          )
      : null,
    // Rooms with no section first, then each section: the sidebar's order.
    [{ id: null, name: t("roomsTitle") }, ...view.sections].map((sec) => {
      const inSection = rooms.filter((r) => r.room.sectionId === sec.id)
      if (sec.id === null && inSection.length === 0 && view.sections.length > 0) return null
      return SettingsGroup(
        h,
        {
          key: sec.id ?? "rooms",
          title: sec.name,
          action:
            canEdit && sec.id !== null
              ? h.button
                  .attrs({ type: "button", "aria-label": t("editSection", { name: sec.name }) })
                  .class("rounded-full p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]")
                  .on("click", Message.ClickedSectionSettings({ groupId, sectionId: sec.id }))
                  .children(Icon(h, "edit", 13))
              : null,
        },
        ...inSection.map((r) =>
          SettingsRow(h, {
            key: r.room.id,
            lead: h.span
              .class("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]")
              .children(RoomGlyph(h, r.room.icon, 16)),
            label: h.span.attr("dir", "auto").children(r.room.name),
            sub: r.room.topic ?? undefined,
            // Owner and admins edit a room here; the rooms sidebar opens it.
            ...(canEdit
              ? { onClick: Message.ClickedRoomSettings({ roomId: r.room.id }), chevron: true }
              : { href: roomHref(groupId, r.room.id) }),
            ariaLabel: canEdit ? t("editRoom", { name: r.room.name }) : `#${r.room.name}`,
          }),
        ),
        inSection.length === 0 ? h.li.class("px-3 py-2 text-sm text-[var(--muted)]").children("—") : null,
      )
    }),
    canEdit
      ? SettingsGroup(
          h,
          { label: t("roomsTitle"), key: "room-actions" },
          SettingsRow(h, {
            key: "add-room",
            icon: "plus",
            label: t("group.addRoom"),
            tone: "accent",
            onClick: Message.ClickedAddRoom({ groupId }),
          }),
          SettingsRow(h, {
            key: "add-section",
            icon: "plus",
            label: t("addSection"),
            tone: "accent",
            onClick: Message.ClickedSectionSettings({ groupId, sectionId: null }),
          }),
        )
      : null,
    SettingsGroup(
      h,
      { title: t("group.members", { count }), label: t("membersTitle") },
      SettingsRow(h, {
        key: "add-members",
        icon: "plus",
        label: t("addMembers"),
        tone: "accent",
        onClick: Message.ClickedAddMembers({ groupId }),
      }),
      !s.members
        ? h.li.attr("role", "status").class("px-3 py-2 text-sm text-[var(--muted)]").children(t("common.loading"))
        : null,
      ...(s.members?.people ?? []).map((p) =>
        SettingsRow(h, {
          key: p.person.id,
          ariaLabel: p.person.displayName,
          lead: PersonAvatar(h, model, p.person, { size: 36, dot: presenceOf(model.store, p) }),
          label: h.span.attr("dir", "auto").class("font-medium").children(p.person.displayName),
          sub: [
            h.span.attr("dir", "ltr").children(`@${p.person.handle}`),
            ` · ${presenceWords(presenceOf(model.store, p))}`,
          ],
          trailing: RoleTag(h, roleOf(p.person.id)),
        }),
      ),
      ...(s.members?.bots ?? []).map((b) =>
        SettingsRow(h, {
          key: b.bot.id,
          ariaLabel: b.bot.displayName,
          lead: BotAvatar(h, model, b.bot, { size: 36, dot: botDot(model.store, b) }),
          label: h.span
            .class("flex items-center gap-1.5 font-medium")
            .children(h.span.attr("dir", "auto").children(b.bot.displayName), BotBadge(h)),
          sub: [
            h.span.attr("dir", "ltr").children(`@${b.bot.handle}`),
            ` · ${botStateWords(b.status.state, b.status.detail)}`,
          ],
          trailing: RoleTag(h, roleOf(b.bot.id)),
        }),
      ),
    ),
    view.me.role !== "owner"
      ? SettingsGroup(
          h,
          { label: t("group.leave") },
          SettingsRow(h, {
            key: "leave",
            icon: "logout",
            label: t("group.leave"),
            tone: "danger",
            onClick: Message.ClickedLeave({ groupId }),
          }),
        )
      : null,
  )
}

/** Invite people with a link, or add one of my Bots: one place for both. */
const AddMembers = (h: H, model: Model, s: Extract<Sheet, { _tag: "AddMembers" }>) => {
  const url = s.invite
    ? `${location.origin}${location.pathname}${AppRoute.Join.href({ params: { code: s.invite.code } })}`
    : null
  const members = new Set(model.store.groups[s.groupId]?.members.map((m) => m.memberId as string) ?? [])
  const bots = model.store.bots
  return h.div.class("flex flex-col gap-4 px-3 pt-3 pb-5").children(
    h.section
      .attr("aria-label", t("group.invite"))
      .children(
        h.h3
          .class("px-3 pb-1 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase")
          .children(t("group.invite")),
        h.div
          .class("rounded-xl bg-[var(--surface)] p-3")
          .children(
            h.p.class("text-sm text-[var(--ink-2)]").children(t("invite.anyone")),
            url
              ? CommandBox(h, model, url)
              : h.p.attr("role", "status").class("mt-3 text-sm text-[var(--muted)]").children(t("invite.making")),
          ),
      ),
    SettingsGroup(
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

const titleOf = (s: Sheet) =>
  s._tag === "RoomSettings"
    ? `#${s.name}`
    : s._tag === "SectionSettings"
      ? s.sectionId === null
        ? t("newSection")
        : t("section")
      : s._tag === "AddMembers"
        ? t("addMembers")
        : s._tag === "AddRoom"
          ? t("group.addRoom")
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
    case "AddMembers":
      return AddMembers(h, model, s)
    case "RoomSettings":
      return RoomSettings(h, model, s)
    case "SectionSettings":
      return SectionSettings(h, model, s)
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
          Button(h, "primary")
            .attr("type", "submit")
            .disabled(s.name === "" || model.ui.busy.includes(Busy.createRoom))
            .children(t("group.addRoom")),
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
              .attr("aria-label", t("photo"))
              .class("flex items-center gap-4")
              .children(
                BotAvatar(h, model, bot, { size: 72, alt: t("groupPhoto", { name: bot.displayName }) }),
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
            BotRunFields(h, model, {
              connectorId: bot?.connectorId ?? "",
              runtimeMode: s.runtimeMode,
              model: s.model,
              change: (field, value) => Message.ChangedBotSetting({ field, value }),
            }),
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

/** Room and section editors go back to Group settings. */
const back = (s: Sheet) =>
  s._tag === "RoomSettings" || s._tag === "SectionSettings"
    ? Message.ClickedGroupSettings({ groupId: s.groupId })
    : null

export const SheetView = (h: H, model: Model) => {
  const s = model.ui.sheet
  const full = s?._tag === "GroupSettings"
  return SheetBox(h, {
    label: s ? titleOf(s) : t("dialog"),
    open: s !== null,
    onCancel: Message.ClosedSheet(),
    full,
  }).children(s ? [Header(h, titleOf(s), full, back(s)), body(h, model, s)] : null)
}
