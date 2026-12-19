import { RoomGlyph } from "./header.ts"
import { can, isRoomName } from "@nawah/client"
import { isBotMember } from "@nawah/contracts"
import { memberCount } from "../conversation/members.ts"
import { BotBadge, Button, dirOf, Icon, type IconName, locale, Menu, MenuItem } from "@nawah/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type GroupTab, type Model, type Sheet } from "../../app/model.ts"
import { AppRoute, roomHref } from "../../app/route.ts"
import { botDot, botStateWords, orderedRooms, presenceOf, presenceWords } from "../../app/select.ts"
import { SettingsGroup, SettingsRow } from "../settings/list.ts"
import { BotAvatar, GroupAvatar, PersonAvatar, PhotoError, PhotoMenu } from "./photo.ts"
import { t } from "../../i18n.ts"
import { BansTab, ConfirmCard, GeneralTab, InvitesTab, MemberChips, MemberMenu, RolesTab } from "./roles.ts"

type H = Html.H<Message>
type S = Extract<Sheet, { _tag: "GroupSettings" }>
type GroupView = Model["store"]["groups"][string]
type RoomRow = GroupView["rooms"][number]

/** The tab buttons, so arrow keys can move focus to the one they pick. */
export const GroupTabRef = Html.ref("GroupSettings.tab", "button")
/** Inputs that take focus when they open. */
export const GroupNameRef = Html.ref("GroupSettings.name", "input")
export const SectionNameRef = Html.ref("GroupSettings.section", "input")
export const RoomNameRef = Html.ref("GroupSettings.room", "input")

const ALL_TABS: ReadonlyArray<{
  readonly tab: GroupTab
  readonly icon: IconName
  readonly word: () => string
  /** Shown only to members who may use it. */
  readonly shown?: (view: GroupView) => boolean
}> = [
  { tab: "general", icon: "info", word: () => t("perm.tab.general") },
  { tab: "members", icon: "users", word: () => t("membersTitle") },
  { tab: "roles", icon: "shield", word: () => t("perm.tab.roles") },
  { tab: "bans", icon: "ban", word: () => t("perm.tab.bans"), shown: (v) => can(v.myPermissions, "BanMembers") },
  {
    tab: "invites",
    icon: "link",
    word: () => t("perm.tab.invites"),
    shown: (v) => can(v.myPermissions, "CreateInvites"),
  },
  { tab: "rooms", icon: "hash", word: () => t("roomsTitle") },
]

/** The tabs this member sees. */
export const tabsOf = (view: GroupView) => ALL_TABS.filter((x) => !x.shown || x.shown(view))

/** Arrow keys follow the reading direction and wrap; Home and End jump to the ends. */
const keyTab = (TABS: ReturnType<typeof tabsOf>, from: GroupTab, key: string): GroupTab | undefined => {
  const i = TABS.findIndex((x) => x.tab === from)
  const forward = dirOf(locale()) === "rtl" ? "ArrowLeft" : "ArrowRight"
  const backward = forward === "ArrowRight" ? "ArrowLeft" : "ArrowRight"
  const n = TABS.length
  const at =
    key === forward ? (i + 1) % n : key === backward ? (i - 1 + n) % n : key === "Home" ? 0 : key === "End" ? n - 1 : -1
  return at < 0 ? undefined : TABS[at]!.tab
}

/** Escape cancels the inline edit it is in, and stops there: the dialog stays open. */
const escapes = (m: Message) => (k: { readonly key: string }) => (k.key === "Escape" ? m : undefined)

const FIELD =
  "h-8 min-w-0 rounded-md border border-[var(--rule)] bg-[var(--bg)] px-2.5 text-sm text-[var(--ink)] shadow-xs outline-none placeholder:text-[var(--muted)] focus-visible:border-[var(--ink-2)] focus-visible:ring-2 focus-visible:ring-[var(--ring,var(--rule))]"

/** A small square icon button for inline Save / Cancel / … */
const Tool = (h: H, label: string, icon: IconName, o: { readonly submit?: boolean; readonly accent?: boolean } = {}) =>
  h.button
    .attrs({ type: o.submit ? "submit" : "button", "aria-label": label, title: label })
    .class(
      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--hover)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
      o.accent ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--ink)]",
    )
    .children(Icon(h, icon, 16))

const RoleTag = (h: H, role: "owner" | "admin" | "member" | undefined) =>
  role
    ? h.span
        .class(
          "rounded-md px-1.5 py-0.5 text-xs font-medium",
          role === "member"
            ? "text-[var(--muted)]"
            : "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]",
        )
        .children(t(`role.${role}`))
    : null

const matches = (q: string, ...words: ReadonlyArray<string>) =>
  q === "" || words.some((w) => w.toLowerCase().includes(q))

const Members = (h: H, model: Model, s: S) => {
  const view = model.store.groups[s.groupId]!
  const roleOf = (id: string) => view.members.find((m) => m.memberId === id)?.role
  const q = (s.query ?? "").trim().toLowerCase()
  if (!s.members)
    return h.p.attr("role", "status").class("px-3 text-sm text-[var(--muted)]").children(t("common.loading"))
  const people = s.members.people.filter((p) => matches(q, p.person.displayName, p.person.handle))
  const bots = s.members.bots.filter((b) => matches(q, b.bot.displayName, b.bot.handle))
  return [
    h.label
      .class(
        "flex h-9 items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 text-[var(--muted)] shadow-xs focus-within:border-[var(--ink-2)] focus-within:ring-2 focus-within:ring-[var(--ring,var(--rule))]",
      )
      .children(
        Icon(h, "search", 16),
        h.input
          .attrs({ type: "search", "aria-label": t("searchMembers"), placeholder: t("searchMembers"), dir: "auto" })
          .class("min-w-0 flex-1 bg-transparent text-sm text-[var(--ink)] outline-none")
          .value(s.query ?? "")
          .on("input", ({ value }) => Message.ChangedMemberSearch({ value })),
      ),
    people.length === 0 && bots.length === 0
      ? h.p
          .attr("role", "status")
          .class("px-3 text-sm text-[var(--muted)]")
          .children(t("noMembersMatch", { query: s.query ?? "" }))
      : null,
    people.length > 0
      ? SettingsGroup(
          h,
          { key: "people", title: `${t("new.people")} · ${people.length}`, label: t("membersTitle") },
          ...people.map((p) =>
            MemberLine(h, {
              key: p.person.id,
              name: p.person.displayName,
              lead: PersonAvatar(h, model, p.person, { size: 36, dot: presenceOf(model.store, p) }),
              label: [
                h.span.attr("dir", "auto").class("min-w-0 truncate").children(p.person.displayName),
                roleOf(p.person.id) === "owner" ? RoleTag(h, "owner") : null,
              ],
              sub: [
                h.span.attr("dir", "ltr").children(`@${p.person.handle}`),
                ` · ${presenceWords(presenceOf(model.store, p))}`,
              ],
              chips: MemberChips(h, model, view, p.person.id),
              menu: MemberMenu(h, model, s, view, p.person.id, p.person.displayName),
            }),
          ),
        )
      : null,
    bots.length > 0
      ? SettingsGroup(
          h,
          { key: "bots", title: `${t("bots")} · ${bots.length}` },
          ...bots.map((b) =>
            MemberLine(h, {
              key: b.bot.id,
              name: b.bot.displayName,
              lead: BotAvatar(h, model, b.bot, { size: 36, dot: botDot(model.store, b) }),
              label: [h.span.attr("dir", "auto").class("min-w-0 truncate").children(b.bot.displayName), BotBadge(h)],
              sub: [
                h.span.attr("dir", "ltr").children(`@${b.bot.handle}`),
                ` · ${botStateWords(b.status.state, b.status.detail)}`,
              ],
              chips: MemberChips(h, model, view, b.bot.id),
              menu: MemberMenu(h, model, s, view, b.bot.id, b.bot.displayName),
            }),
          ),
        )
      : null,
    // Leaving is about membership, so it closes the member list (WhatsApp's "Exit group"). Owners can't leave.
    view.me.role !== "owner"
      ? SettingsGroup(
          h,
          { key: "leave", label: t("group.leave") },
          SettingsRow(h, {
            key: "leave",
            icon: "logout",
            label: t("group.leave"),
            ariaLabel: t("group.leave"),
            sub: t("leaveHint"),
            tone: "danger",
            onClick: Message.ClickedLeave({ groupId: view.group.id }),
          }),
        )
      : null,
  ]
}

/** A member in Group settings: avatar, name (and Owner or BOT), presence, role chips, and the … menu. */
const MemberLine = (
  h: H,
  o: {
    readonly key: string
    readonly name: string
    readonly lead: View.Input<Message>
    readonly label: View.Input<Message>
    readonly sub: View.Input<Message>
    readonly chips: View.Input<Message>
    readonly menu: View.Input<Message>
  },
) =>
  h.li
    .key(o.key)
    .attr("aria-label", o.name)
    .class("flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm")
    .children(
      o.lead,
      h.span
        .class("min-w-0 flex-1")
        .children(
          h.span.class("flex min-w-0 items-center gap-1.5 font-medium").children(o.label),
          h.span.class("block truncate text-xs text-[var(--muted)]").children(o.sub),
          o.chips,
        ),
      o.menu,
    )

/** A card like SettingsGroup, but rows may open a menu, so nothing clips; rows round their own corners. */
const RoomsCard = (
  h: H,
  o: {
    readonly key: string
    readonly title?: string | undefined
    readonly label: string
    readonly action?: View.Input<Message>
  },
  ...rows: ReadonlyArray<View.Input<Message>>
) =>
  h.section
    .key(o.key)
    .attr("aria-label", o.label)
    .children(
      o.title
        ? h.div
            .class("flex items-center gap-1 px-1 pb-2")
            .children(
              h.h3
                .attr("dir", "auto")
                .class("min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)]")
                .children(o.title),
              o.action ?? null,
            )
        : null,
      h.ul
        .class(
          "rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs [&>li]:border-b [&>li]:border-[var(--rule)] [&>li:last-child]:border-b-0 [&>li:first-child]:rounded-t-xl [&>li:last-child]:rounded-b-xl [&>li>*]:rounded-[inherit]",
        )
        .children(...rows),
    )

/** Where a room lands one step up or down among its Section's rooms: between the next two positions. */
const stepPosition = (siblings: ReadonlyArray<RoomRow>, i: number, by: -1 | 1): number | null => {
  const a = siblings[i + by]
  if (!a) return null
  const b = siblings[i + 2 * by]
  return b ? (a.room.position + b.room.position) / 2 : a.room.position + by
}

const RoomMenu = (h: H, view: GroupView, s: S, siblings: ReadonlyArray<RoomRow>, i: number) => {
  const room = siblings[i]!.room
  const open = s.roomMenu === room.id
  const move = (sectionId: string | null, position: number) =>
    Message.ClickedMoveRoom({ roomId: room.id, sectionId, position })
  const endOf = (sectionId: string | null) =>
    Math.max(-1, ...view.rooms.filter((r) => r.room.sectionId === sectionId).map((r) => r.room.position)) + 1
  const up = stepPosition(siblings, i, -1)
  const down = stepPosition(siblings, i, 1)
  const targets = [
    ...(room.sectionId !== null ? [{ id: null as string | null, name: t("noSection") }] : []),
    ...[...view.sections]
      .sort((a, b) => a.position - b.position)
      .filter((x) => x.id !== room.sectionId)
      .map((x) => ({ id: x.id as string | null, name: x.name })),
  ]
  const close = Message.ToggledRoomMenu({ roomId: null })
  return (
    h.div
      .class("relative shrink-0 pe-1.5")
      // On the wrapper, so Escape on the … button (still focused after the click) closes the menu too.
      .on("keydown", (k) => (open ? escapes(close)(k) : undefined), { preventDefault: true })
      .children(
        Tool(h, t("roomOptions", { name: room.name }), "more")
          .attrs({ "aria-haspopup": "menu", "aria-expanded": open ? "true" : "false" })
          .class(!open && "md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100")
          .on("click", Message.ToggledRoomMenu({ roomId: open ? null : room.id })),
        open
          ? [
              h.button
                .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true" })
                .class("fixed inset-0 z-20 cursor-default")
                .on("click", Message.ToggledRoomMenu({ roomId: null })),
              Menu(h, t("roomOptions", { name: room.name }))
                .class("absolute end-1.5 top-full mt-1")
                .children(
                  MenuItem(h, { label: t("roomEditTitle"), icon: "edit" }).on(
                    "click",
                    Message.ClickedEditRoom({ roomId: room.id }),
                  ),
                  MenuItem(h, { label: t("roomSettings"), icon: "gear" }).on(
                    "click",
                    Message.ClickedRoomSettings({ roomId: room.id }),
                  ),
                  up !== null ? MenuItem(h, { label: t("moveUp") }).on("click", move(room.sectionId, up)) : null,
                  down !== null ? MenuItem(h, { label: t("moveDown") }).on("click", move(room.sectionId, down)) : null,
                  ...(targets.length > 0
                    ? [
                        h.div.attr("role", "presentation").class("mx-1 my-1 border-t border-[var(--rule)]"),
                        h.p
                          .attr("role", "presentation")
                          .class("px-2 pt-1 pb-1 text-xs font-medium text-[var(--muted)]")
                          .children(t("moveToSection")),
                        ...targets.map((x) =>
                          MenuItem(h, { label: x.name })
                            .key(x.id ?? "none")
                            .attr("dir", "auto")
                            .on("click", move(x.id, endOf(x.id))),
                        ),
                      ]
                    : []),
                  // The last room stays: a Group always has one.
                  view.rooms.length > 1
                    ? [
                        h.div.attr("role", "presentation").class("mx-1 my-1 border-t border-[var(--rule)]"),
                        MenuItem(h, { label: t("deleteRoom"), icon: "trash", danger: true }).on(
                          "click",
                          Message.ClickedDeleteRoom({ roomId: room.id }),
                        ),
                      ]
                    : null,
                ),
            ]
          : null,
      )
  )
}

const RoomEditRow = (h: H, model: Model, s: S, r: RoomRow) => {
  const edit = s.roomEdit!
  const busy = model.ui.busy.includes(Busy.saveRooms)
  const unchanged = edit.name === r.room.name && edit.topic.trim() === (r.room.topic ?? "")
  return h.li.key(r.room.id).children(
    h.form
      .attr("aria-label", t("roomEditTitle"))
      .class("flex flex-wrap items-center gap-2 bg-[var(--surface-2)]/50 px-3.5 py-2.5")
      .on("submit", Message.SubmittedRoomEdit(), { preventDefault: true })
      .on("keydown", escapes(Message.CancelledRoomEdit()), { preventDefault: true })
      .children(
        h.span.class("text-[var(--muted)]").children(RoomGlyph(h, r.room.icon, 16)),
        h.input
          .ref(RoomNameRef)
          .attrs({ "aria-label": t("roomName"), maxlength: "40", dir: "ltr", autocomplete: "off" })
          .class(FIELD, "w-36 flex-none")
          .value(edit.name)
          .on("input", ({ value }) => Message.ChangedRoomEdit({ field: "name", value })),
        h.input
          .attrs({ "aria-label": t("roomTopic"), placeholder: t("roomTopic"), maxlength: "250", dir: "auto" })
          .class(FIELD, "flex-1 basis-40")
          .value(edit.topic)
          .on("input", ({ value }) => Message.ChangedRoomEdit({ field: "topic", value })),
        h.span.class("flex items-center").children(
          Tool(h, t("saveRoom"), "check", { submit: true, accent: true })
            .attr("aria-busy", busy ? "true" : undefined)
            .disabled(!isRoomName(edit.name) || unchanged || busy),
          Tool(h, t("common.cancel"), "close").on("click", Message.CancelledRoomEdit()),
        ),
      ),
  )
}

const RoomLink = (h: H, view: GroupView, s: S, siblings: ReadonlyArray<RoomRow>, i: number, canEdit: boolean) => {
  const r = siblings[i]!
  return h.li
    .key(r.room.id)
    .class("group relative flex items-center transition-colors hover:bg-[var(--hover)] focus-within:bg-[var(--hover)]")
    .children(
      h.a
        .attrs({ href: roomHref(view.group.id, r.room.id), "aria-label": `#${r.room.name}` })
        .class("flex min-h-12 min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-sm focus-visible:outline-none")
        .children(
          h.span
            .class("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]")
            .children(RoomGlyph(h, r.room.icon, 16)),
          h.span
            .class("min-w-0 flex-1")
            .children(
              h.span.attr("dir", "auto").class("block truncate font-medium").children(r.room.name),
              r.room.topic
                ? h.span.attr("dir", "auto").class("block truncate text-xs text-[var(--muted)]").children(r.room.topic)
                : null,
            ),
        ),
      canEdit ? RoomMenu(h, view, s, siblings, i) : null,
    )
}

const AddSectionRow = (h: H, model: Model, s: S) => {
  const name = (s.newSection ?? "").trim()
  const busy = model.ui.busy.includes(Busy.saveRooms)
  return s.newSection == null
    ? SettingsRow(h, {
        key: "add-section",
        icon: "plus",
        label: t("addSection"),
        tone: "accent",
        onClick: Message.ClickedAddSection(),
      })
    : h.li.key("add-section").children(
        h.form
          .attr("aria-label", t("addSection"))
          .class("flex items-center gap-2 px-3.5 py-2.5")
          .on("submit", Message.SubmittedNewSection(), { preventDefault: true })
          .on("keydown", escapes(Message.CancelledSection()), { preventDefault: true })
          .children(
            h.span
              .class(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]",
              )
              .children(Icon(h, "plus", 16)),
            h.input
              .ref(SectionNameRef)
              .attrs({
                "aria-label": t("sectionName"),
                placeholder: t("sectionName"),
                maxlength: "40",
                dir: "auto",
                autocomplete: "off",
              })
              .class(FIELD, "flex-1")
              .value(s.newSection)
              .on("input", ({ value }) => Message.ChangedNewSection({ value })),
            Tool(h, t("saveSection"), "check", { submit: true, accent: true })
              .attr("aria-busy", busy ? "true" : undefined)
              .disabled(name === "" || busy),
            Tool(h, t("common.cancel"), "close").on("click", Message.CancelledSection()),
          ),
      )
}

/** Rooms under their Sections, in sidebar order; rooms with no Section first. Owner and admins add, edit and move. */
const Rooms = (h: H, model: Model, s: S, canEdit: boolean) => {
  const view = model.store.groups[s.groupId]!
  const rooms = orderedRooms(view)
  const sections = [
    { id: null as string | null, name: null as string | null },
    ...[...view.sections].sort((a, b) => a.position - b.position).map((x) => ({ id: x.id as string, name: x.name })),
  ]
  const groups = sections
    .map((sec) => ({ sec, rooms: rooms.filter((r) => r.room.sectionId === sec.id) }))
    // An empty Section shows to those who can fill it; the no-Section bucket only with rooms in it.
    .filter((g) => g.rooms.length > 0 || (canEdit && g.sec.id !== null))
  return [
    ...groups.map(({ sec, rooms }) =>
      RoomsCard(
        h,
        {
          key: sec.id ?? "none",
          title: sec.name ? `${sec.name} · ${rooms.length}` : undefined,
          label: sec.name ?? t("roomsTitle"),
          // Rename or delete a Section in its own dialog.
          action:
            canEdit && sec.id !== null && sec.name !== null
              ? h.button
                  .attrs({
                    type: "button",
                    "aria-label": t("editSection", { name: sec.name }),
                    title: t("editSection", { name: sec.name }),
                  })
                  .class("rounded-md p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]")
                  .on("click", Message.ClickedSectionSettings({ groupId: view.group.id, sectionId: sec.id }))
                  .children(Icon(h, "edit", 13))
              : null,
        },
        ...(rooms.length === 0
          ? [h.li.key("empty").class("px-3.5 py-3 text-sm text-[var(--muted)]").children(t("emptySection"))]
          : rooms.map((r, i): View.Input<Message> =>
              s.roomEdit?.roomId === r.room.id ? RoomEditRow(h, model, s, r) : RoomLink(h, view, s, rooms, i, canEdit),
            )),
      ),
    ),
    canEdit
      ? RoomsCard(
          h,
          { key: "add", label: t("group.addRoom") },
          SettingsRow(h, {
            key: "add-room",
            icon: "plus",
            label: t("group.addRoom"),
            tone: "accent",
            onClick: Message.ClickedAddRoom({ groupId: view.group.id }),
          }),
          AddSectionRow(h, model, s),
        )
      : null,
  ]
}

/** The Group name, or (renaming) an input with Save and Cancel in its place. */
const NameLine = (h: H, model: Model, s: S, view: GroupView, canEdit: boolean) => {
  if (canEdit && s.renaming) {
    const name = s.name.trim()
    const busy = model.ui.busy.includes(Busy.saveGroup)
    return h.form
      .attr("aria-label", t("renameGroup"))
      .class("flex items-center gap-1")
      .on("submit", Message.SubmittedGroupName(), { preventDefault: true })
      .on("keydown", escapes(Message.CancelledGroupRename()), { preventDefault: true })
      .children(
        h.input
          .ref(GroupNameRef)
          .attrs({ "aria-label": t("new.groupName"), maxlength: "80", dir: "auto", autocomplete: "off" })
          .class(FIELD, "h-9 flex-1 text-base font-semibold")
          .value(s.name)
          .on("input", ({ value }) => Message.ChangedGroupName({ value })),
        Tool(h, t("settings.saveName"), "check", { submit: true, accent: true })
          .attr("aria-busy", busy ? "true" : undefined)
          .disabled(name === "" || name.length > 80 || name === view.group.name || busy),
        Tool(h, t("common.cancel"), "close").on("click", Message.CancelledGroupRename()),
      )
  }
  return h.div
    .class("flex min-w-0 items-center gap-1")
    .children(
      h.p.attr("dir", "auto").class("truncate text-lg leading-tight font-semibold").children(view.group.name),
      canEdit ? Tool(h, t("renameGroup"), "edit").class("h-7 w-7").on("click", Message.ClickedRenameGroup()) : null,
    )
}

/**
 * Group settings: a compact profile (photo, name with a pen to rename, counts, Add people or Bots) over two
 * shadcn-style tabs. Members ends with Leave Group; Rooms lists rooms by Section, and owner and admins
 * add rooms and Sections, edit and move rooms there.
 */
export const GroupSettings = (h: H, model: Model, s: S) => {
  const view = model.store.groups[s.groupId]
  if (!view) return h.p.attr("role", "status").class("p-5 text-sm text-[var(--muted)]").children(t("common.loading"))
  const groupId = view.group.id
  const canEdit = can(view.myPermissions, "ManageGroup")
  const manageRooms = can(view.myPermissions, "ManageRooms")
  const TABS = tabsOf(view)
  // A tab I lost the right to (a role changed while open), or the retired "settings", shows Members.
  const tab: GroupTab = TABS.some((x) => x.tab === s.tab) ? (s.tab as GroupTab) : "members"
  const count = s.members ? s.members.people.length + s.members.bots.length : view.members.length
  const bots = s.members ? s.members.bots.length : view.members.filter((m) => isBotMember(m.memberId)).length
  const online = s.members?.people.filter((p) => presenceOf(model.store, p) === "online").length ?? 0
  const photo = GroupAvatar(h, model, view.group, 64, t("groupPhoto", { name: view.group.name }))
  const hasPhoto = view.group.photoUpdatedAt !== null
  return h.div.class("flex flex-col bg-[var(--bg)] min-h-[calc(100%-61px)]").children(
    h.section
      .attr("aria-label", t("photo"))
      .class("flex flex-wrap items-center gap-x-4 gap-y-3 px-5 pt-4 pb-4")
      .children(
        canEdit
          ? // The shared photo menu: its hover overlay squared to the Group photo's corners, and the menu opened
            // beside the photo (over the name, a popover's place) rather than down across the tabs.
            h.div
              .class(
                "[&_button>span.inset-0]:rounded-[18px] [&>div>button]:rounded-[18px] [&_[role=menu]]:start-full [&_[role=menu]]:top-0 [&_[role=menu]]:mt-0 [&_[role=menu]]:ms-3 [&_[role=menu]]:z-30",
              )
              .on("keydown", (k) => (model.ui.photoMenu ? escapes(Message.ClosedPhotoMenu())(k) : undefined), {
                preventDefault: true,
              })
              .children(
                PhotoMenu(h, {
                  avatar: photo,
                  open: model.ui.photoMenu,
                  toggle: Message.ToggledPhotoMenu(),
                  close: Message.ClosedPhotoMenu(),
                  pick: (files) => Message.PickedGroupPhoto({ files }),
                  view: hasPhoto ? Message.ClickedViewGroupPhoto({ groupId }) : null,
                  remove: hasPhoto ? Message.ClickedRemovePhoto() : null,
                }),
              )
          : h.span.class("shrink-0").children(photo),
        h.div
          .class("min-w-0 flex-1")
          .children(
            NameLine(h, model, s, view, canEdit),
            h.p
              .class("mt-0.5 truncate text-sm text-[var(--muted)]")
              .children(
                [
                  memberCount(count - bots, bots),
                  online > 0 ? t("onlineCount", { count: online }) : null,
                  t("roomsCount", { count: view.rooms.length }),
                ]
                  .filter(Boolean)
                  .join(" · "),
              ),
          ),
        can(view.myPermissions, "CreateInvites") || can(view.myPermissions, "AddBots")
          ? Button(h, "secondary")
              .class("h-8 gap-1.5 px-3 text-sm max-sm:w-full max-sm:justify-center")
              .on("click", Message.ClickedAddMembers({ groupId }))
              .children(Icon(h, "plus", 16), t("addMembers"))
          : null,
      ),
    s.error ? h.div.class("px-5 pb-3").children(PhotoError(h, s.error)) : null,
    h.div
      .class(
        "overflow-x-auto bg-[var(--bg)] px-5 pb-3 [scrollbar-width:none] max-md:sticky max-md:top-[61px] max-md:z-10",
      )
      .children(
        h.div
          .attrs({ role: "tablist", "aria-label": t("groupTabs") })
          .class("inline-flex h-9 items-center rounded-lg bg-[var(--surface-2)] p-1 text-[var(--muted)]")
          .children(
            TABS.map((x) => {
              const on = x.tab === tab
              return h.button
                .key(x.tab)
                .ref(GroupTabRef.at(x.tab))
                .attrs({
                  type: "button",
                  role: "tab",
                  id: `group-tab-${x.tab}`,
                  "aria-selected": on ? "true" : "false",
                  "aria-controls": "group-tab-panel",
                  tabindex: on ? "0" : "-1",
                })
                .class(
                  "inline-flex h-7 items-center gap-1.5 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                  on
                    ? "border-[color-mix(in_srgb,var(--rule)_70%,transparent)] bg-[var(--bg)] text-[var(--ink)] shadow-sm"
                    : "border-transparent hover:text-[var(--ink)]",
                )
                .on("click", Message.SelectedGroupTab({ tab: x.tab, focus: false }))
                .on(
                  "keydown",
                  (k) => {
                    const next = keyTab(TABS, x.tab, k.key)
                    return next ? Message.SelectedGroupTab({ tab: next, focus: true }) : undefined
                  },
                  { preventDefault: true },
                )
                .children(
                  Icon(h, x.icon, 15),
                  x.word(),
                  x.tab === "members"
                    ? h.span
                        .attr("aria-hidden", "true")
                        .class(
                          "rounded-full bg-[color-mix(in_srgb,var(--ink)_8%,transparent)] px-1.5 text-xs leading-5 tabular-nums",
                        )
                        .children(String(count))
                    : null,
                )
            }),
          ),
      ),
    h.div
      .attrs({ role: "tabpanel", id: "group-tab-panel", "aria-labelledby": `group-tab-${tab}` })
      .class("flex flex-1 flex-col gap-4 bg-[var(--surface-2)]/40 px-3 pt-4 pb-5 md:px-4")
      .children(
        tab === "general"
          ? GeneralTab(h, model, s, view)
          : tab === "members"
            ? Members(h, model, s)
            : tab === "roles"
              ? RolesTab(h, model, s, view)
              : tab === "bans"
                ? BansTab(h, model, s, view)
                : tab === "invites"
                  ? InvitesTab(
                      h,
                      model,
                      s,
                      view,
                      (code) => `${location.origin}${location.pathname}${AppRoute.Join.href({ params: { code } })}`,
                    )
                  : Rooms(h, model, s, manageRooms),
      ),
    ConfirmCard(h, s),
  )
}
