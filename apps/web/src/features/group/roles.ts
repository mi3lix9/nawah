// Group settings' General, Roles, Bans and Invites tabs, a member's role chips and … menu, a room's or Section's
// Permissions tab, and Add room's Private picker (SPEC permissions §A). The same screens as apps/one's
// features/group/roles, drawn with this app's kit; every control the hierarchy forbids is disabled or hidden.
import {
  assignableRoles,
  can,
  canActOn,
  canEditRole,
  groupMentionCandidates,
  knownName,
  myTopPosition,
  type OverwriteState,
  overwriteState,
  overwritesOf,
  ROLE_COLOR_KEYS,
  ROLE_FLAG_GROUPS,
  roleHex,
  rolesOf,
  rolesOfMember,
  rowTime,
  topPositionOf,
} from "@nawah/client"
import { type OverwriteScope, type OverwriteTarget, type Permission, type Role, ROOM_FLAGS } from "@nawah/contracts"
import { Button, Icon, type IconName, Menu, MenuItem } from "@nawah/ui"
import { nameColor } from "@nawah/ui/theme"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Sheet } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { SettingsGroup, SettingsRow } from "../settings/list.ts"
import { PersonAvatar } from "./photo.ts"

type H = Html.H<Message>
type S = Extract<Sheet, { _tag: "GroupSettings" }>
type GroupView = Model["store"]["groups"][string]

/** Each role row's height, so a drag knows how many rows it crossed. */
export const ROLE_ROW = 56

// ---- small parts ---------------------------------------------------------------------------------------------

const roleFill = (role: Pick<Role, "color">) => roleHex(role.color) ?? "var(--rule-strong)"
const roleInkStyle = (role: Pick<Role, "color">) => {
  const hex = roleHex(role.color)
  return hex ? { color: nameColor(hex) } : {}
}

export const RoleDot = (h: H, role: Pick<Role, "color">, size = 10) =>
  h.span
    .attr("aria-hidden", "true")
    .class("inline-block shrink-0 rounded-full")
    .style({ width: `${size}px`, height: `${size}px`, background: roleFill(role) })

/** A role on a member's row: dot and name, with an × to take it away when `remove`. */
export const RoleChip = (
  h: H,
  role: { readonly id: string; readonly name: string; readonly color: string | null },
  remove: Message | null,
) =>
  h.span
    .key(role.id)
    .class(
      "inline-flex h-6 max-w-40 items-center gap-1.5 rounded-full border border-[var(--rule)] bg-[var(--bg)] ps-2 pe-2 text-xs font-medium text-[var(--ink-2)]",
    )
    .children(
      RoleDot(h, role, 8),
      h.span.attr("dir", "auto").class("min-w-0 truncate").children(role.name),
      remove
        ? h.button
            .attrs({ type: "button", "aria-label": t("perm.removeRole", { name: role.name }) })
            .class(
              "-me-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]",
            )
            .on("click", remove)
            .children(Icon(h, "close", 11))
        : null,
    )

/** A drawn switch (shadcn's), as the row's trailing control. */
const Switch = (h: H, label: string, on: boolean, msg: Message, disabled = false) =>
  h.button
    .attrs({ type: "button", role: "switch", "aria-checked": on ? "true" : "false", "aria-label": label })
    .class(
      "relative h-5 w-9 shrink-0 rounded-full transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] disabled:opacity-50",
      on ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]",
    )
    .disabled(disabled)
    .on("click", msg)
    .children(
      h.span.class(
        "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-[inset-inline-start] duration-150",
        on ? "start-[18px]" : "start-0.5",
      ),
    )

const SwitchRow = (
  h: H,
  o: { key: string; label: string; hint?: string; on: boolean; msg: Message; disabled?: boolean },
) =>
  h.li
    .key(o.key)
    .class("flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm")
    .children(
      h.span
        .class("min-w-0 flex-1")
        .children(
          h.span.class("block font-medium").children(o.label),
          o.hint ? h.span.class("block text-xs leading-snug text-[var(--muted)]").children(o.hint) : null,
        ),
      Switch(h, o.label, o.on, o.msg, o.disabled === true),
    )

const Muted = (h: H, text: string) =>
  h.p.attr("role", "status").class("px-1 text-sm text-[var(--muted)]").children(text)

/** A menu that opens under its trigger, with a click-away layer; `items` are already MenuItems. */
const Dropdown = (
  h: H,
  o: { label: string; open: boolean; toggle: Message; trigger: View.Input<Message> },
  ...items: ReadonlyArray<View.Input<Message>>
) =>
  h.div
    .class("relative shrink-0")
    .on("keydown", (k) => (o.open && k.key === "Escape" ? o.toggle : undefined), { preventDefault: true })
    .children(
      o.trigger,
      o.open
        ? [
            h.button
              .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true" })
              .class("fixed inset-0 z-20 cursor-default")
              .on("click", o.toggle),
            Menu(h, o.label)
              .class("absolute end-0 top-full z-30 mt-1 max-h-72 overflow-y-auto")
              .children(...items),
          ]
        : null,
    )

const MenuHeading = (h: H, text: string, rule = false) => [
  rule ? h.div.attr("role", "presentation").class("mx-1 my-1 border-t border-[var(--rule)]") : null,
  h.p.attr("role", "presentation").class("px-2 pt-1 pb-1 text-xs font-medium text-[var(--muted)]").children(text),
]

const iconTool = (h: H, label: string, icon: IconName) =>
  h.button
    .attrs({ type: "button", "aria-label": label, title: label })
    .class(
      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]",
    )
    .children(Icon(h, icon, 16))

/** A name for a member id: the Group settings' member list, then anything loaded, then "Someone". */
const nameIn = (model: Model, s: S | null, id: string) =>
  s?.members?.people.find((p) => p.person.id === id)?.person.displayName ??
  s?.members?.bots.find((b) => b.bot.id === id)?.bot.displayName ??
  knownName(model.store, id) ??
  t("perm.someone")

// ---- Members: chips and the … menu --------------------------------------------------------------------------

/** The chips under a member's name: their roles, each with × when I may take it away. */
export const MemberChips = (h: H, model: Model, view: GroupView, memberId: string) => {
  const member = view.members.find((m) => m.memberId === memberId)
  if (!member) return null
  const held = rolesOfMember(model.store, view.group.id, member)
  if (held.length === 0) return null
  const giveable = new Set(assignableRoles(model.store, view.group.id).map((r) => r.id as string))
  return h.span
    .class("mt-1.5 flex flex-wrap gap-1")
    .children(
      ...held.map((r) =>
        RoleChip(h, r, giveable.has(r.id) ? Message.ClickedGiveRole({ memberId, roleId: r.id, on: false }) : null),
      ),
    )
}

/** The … at a member row's end: Add role (each role I may give), Remove from Group, Ban. Null when nothing applies. */
export const MemberMenu = (h: H, model: Model, s: S, view: GroupView, memberId: string, name: string) => {
  const member = view.members.find((m) => m.memberId === memberId)
  const toAdd = assignableRoles(model.store, view.group.id).filter((r) => !member?.roleIds.includes(r.id))
  const remove = canActOn(model.store, view.group.id, memberId, "RemoveMembers")
  const ban = canActOn(model.store, view.group.id, memberId, "BanMembers")
  if (toAdd.length === 0 && !remove && !ban) return null
  const open = s.memberMenu === memberId
  const label = t("perm.memberOptions", { name })
  return Dropdown(
    h,
    {
      label,
      open,
      toggle: Message.ToggledMemberMenu({ memberId: open ? null : memberId }),
      trigger: iconTool(h, label, "more")
        .attrs({ "aria-haspopup": "menu", "aria-expanded": open ? "true" : "false" })
        .on("click", Message.ToggledMemberMenu({ memberId: open ? null : memberId })),
    },
    ...(toAdd.length > 0 ? MenuHeading(h, t("perm.addRole")) : []),
    ...toAdd.map((r) =>
      MenuItem(h, { label: r.name })
        .key(r.id)
        .attr("dir", "auto")
        .on("click", Message.ClickedGiveRole({ memberId, roleId: r.id, on: true })),
    ),
    toAdd.length > 0 && (remove || ban)
      ? h.div.attr("role", "presentation").class("mx-1 my-1 border-t border-[var(--rule)]")
      : null,
    remove
      ? MenuItem(h, { label: t("perm.remove"), icon: "logout" }).on(
          "click",
          Message.ClickedRemoveFromGroup({ memberId, name }),
        )
      : null,
    ban
      ? MenuItem(h, { label: t("perm.ban"), icon: "ban", danger: true }).on(
          "click",
          Message.ClickedConfirm({ kind: "ban", id: memberId, name }),
        )
      : null,
  )
}

// ---- Roles ----------------------------------------------------------------------------------------------------

/** The roles below `@everyone`, highest first, as the list shows them. */
export const listedRoles = (model: Model, groupId: string) =>
  rolesOf(model.store, groupId)
    .filter((r) => !r.everyone)
    .sort((a, b) => b.position - a.position)

/** Where a role dragged `by` rows from `index` lands: kept to the roles below mine. Null when it stays. */
export const dropPosition = (list: ReadonlyArray<Role>, index: number, by: number, top: number): number | null => {
  let to = Math.max(0, Math.min(list.length - 1, index + by))
  while (to < index && list[to]!.position >= top) to++
  return to === index ? null : list[to]!.position
}

const RoleRow = (h: H, o: { role: Role; sub: string; draggable: boolean; locked: boolean; dy: number | null }) =>
  h.li
    .key(o.role.id)
    .class(
      "relative flex h-14 items-center border-b border-[var(--rule)] bg-[var(--bg)] last:border-b-0",
      o.dy !== null && "z-10 shadow-[var(--shadow)]",
    )
    .style(o.dy !== null ? { transform: `translateY(${o.dy}px)` } : {})
    .children(
      o.draggable
        ? h.button
            .attrs({ type: "button", "aria-label": t("perm.dragRole", { name: o.role.name }) })
            .class(
              "flex h-full w-9 shrink-0 cursor-grab touch-none items-center justify-center text-[var(--muted)] outline-none hover:text-[var(--ink)] focus-visible:text-[var(--accent)] active:cursor-grabbing",
            )
            .on("pointerdown", ({ y }) => Message.PressedRoleHandle({ roleId: o.role.id, y }))
            .on(
              "keydown",
              (k) =>
                k.key === "ArrowUp" || k.key === "ArrowDown"
                  ? Message.SteppedRole({ roleId: o.role.id, by: k.key === "ArrowUp" ? -1 : 1 })
                  : undefined,
              { preventDefault: true },
            )
            .children(Icon(h, "grip", 16))
        : h.span.class("w-9 shrink-0"),
      h.button
        .attrs({ type: "button" })
        .class(
          "flex h-full min-w-0 flex-1 items-center gap-3 pe-3.5 text-start text-sm transition-colors outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]",
        )
        .on("click", Message.ClickedRole({ roleId: o.role.id }))
        .children(
          RoleDot(h, o.role, 12),
          h.span.class("min-w-0 flex-1").children(
            h.span
              .attr("dir", o.role.everyone ? "ltr" : "auto")
              .class("block truncate font-medium")
              .style(roleInkStyle(o.role))
              .children(o.role.name),
            h.span.class("block truncate text-xs text-[var(--muted)]").children(o.sub),
          ),
          o.locked ? h.span.class("text-[var(--muted)]").children(Icon(h, "lock", 14)) : null,
          h.span.class("text-[var(--muted)] rtl:-scale-x-100").children(Icon(h, "chevronRight", 16)),
        ),
    )

export const RolesTab = (h: H, model: Model, s: S, view: GroupView): View.Input<Message> => {
  const groupId = view.group.id
  const roles = rolesOf(model.store, groupId)
  const open = s.role ? roles.find((r) => r.id === s.role) : undefined
  if (open) return RolePage(h, model, s, view, open)
  if (roles.length === 0) return Muted(h, t("common.loading"))
  const manage = can(view.myPermissions, "ManageRoles")
  const top = myTopPosition(model.store, groupId)
  const listed = listedRoles(model, groupId)
  const everyone = roles.find((r) => r.everyone)
  const count = (r: Role) => view.members.filter((m) => m.roleIds.includes(r.id)).length
  return [
    h.div.class("flex items-center gap-2 px-1").children(
      h.p
        .class("min-w-0 flex-1 text-xs leading-snug text-[var(--muted)]")
        .children(manage ? t("perm.rolesHint") : t("perm.readOnly")),
      manage
        ? Button(h, "primary")
            .class("h-8 gap-1.5 px-3 text-sm")
            .on("click", Message.ClickedNewRole())
            .children(Icon(h, "plus", 16), t("perm.newRole"))
        : null,
    ),
    SettingsGroup(
      h,
      { key: "roles", label: t("perm.roles") },
      ...listed.map((r) =>
        RoleRow(h, {
          role: r,
          sub: t("perm.roleCount", { count: count(r) }),
          draggable: manage && r.position < top,
          locked: r.position >= top,
          dy: s.drag?.roleId === r.id ? s.drag.dy : null,
        }),
      ),
      everyone
        ? RoleRow(h, { role: everyone, sub: t("perm.everyoneHint"), draggable: false, locked: false, dy: null })
        : null,
    ),
    // While a role is dragged, one overlay follows the pointer anywhere on the page.
    s.drag
      ? h.div
          .class("fixed inset-0 z-50 cursor-grabbing touch-none")
          .on("pointermove", ({ y }) => Message.DraggedRole({ y }))
          .on("pointerup", Message.DroppedRole())
          .on("pointercancel", Message.DroppedRole())
      : null,
  ]
}

const RolePage = (h: H, model: Model, s: S, view: GroupView, role: Role) => {
  const groupId = view.group.id
  const manage = can(view.myPermissions, "ManageRoles")
  const editable = manage && canEditRole(model.store, groupId, role)
  const giveable = assignableRoles(model.store, groupId).some((r) => r.id === role.id)
  const mine = view.myPermissions
  const holders = view.members.filter((m) => m.roleIds.includes(role.id))
  const others = view.members.filter((m) => !m.roleIds.includes(role.id))
  const person = (id: string) => s.members?.people.find((p) => p.person.id === id)
  return h.div.class("enter-rise flex flex-col gap-4").children(
    h.div.class("flex items-center gap-2").children(
      Button(h, "ghost")
        .class("h-8 gap-1 px-2 text-sm")
        .on("click", Message.ClickedRole({ roleId: null }))
        .children(Icon(h, "back", 16), t("perm.roles")),
      h.span.class("min-w-0 flex-1"),
      !editable && !role.everyone ? h.span.class("text-xs text-[var(--muted)]").children(t("perm.cantEdit")) : null,
    ),
    h.section.class("flex flex-col gap-4 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs").children(
      h.form
        .class("flex flex-col gap-1.5 text-sm font-medium")
        .on("submit", Message.SubmittedRoleName(), { preventDefault: true })
        .children(
          h.label.attr("for", "role-name").children(t("perm.roleName")),
          h.input
            .attrs({ id: "role-name", maxlength: "32", dir: "auto", autocomplete: "off" })
            .class(
              "h-9 rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm font-normal shadow-xs outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] disabled:opacity-60",
            )
            .disabled(!editable || role.everyone)
            .value(role.everyone ? "@everyone" : (s.roleName ?? role.name))
            .on("input", ({ value }) => Message.ChangedRoleName({ value }))
            .on("blur", Message.SubmittedRoleName()),
        ),
      role.everyone
        ? null
        : h.div.class("flex flex-col gap-2 text-sm font-medium").children(
            h.span.children(t("perm.color")),
            h.div
              .attrs({ role: "radiogroup", "aria-label": t("perm.color") })
              .class("flex flex-wrap items-center gap-2")
              .children(
                ...[null, ...ROLE_COLOR_KEYS].map((key) => {
                  const on = role.color === key || (key === null && roleHex(role.color) === null)
                  return h.button
                    .key(key ?? "default")
                    .attrs({
                      type: "button",
                      role: "radio",
                      "aria-checked": on ? "true" : "false",
                      "aria-label": key ? t(`perm.color.${key}`) : t("perm.colorDefault"),
                    })
                    .class(
                      "inline-flex h-7 w-7 items-center justify-center rounded-full text-white transition-[box-shadow,transform] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 disabled:opacity-50",
                      on && "ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--bg)]",
                    )
                    .style({ background: key ? roleHex(key)! : "var(--rule-strong)" })
                    .disabled(!editable)
                    .on("click", Message.ClickedRoleColor({ color: key }))
                    .children(on ? Icon(h, "check", 14) : null)
                }),
              ),
          ),
    ),
    role.everyone
      ? null
      : SettingsGroup(
          h,
          { key: "options", label: t("perm.hoist") },
          SwitchRow(h, {
            key: "hoist",
            label: t("perm.hoist"),
            hint: t("perm.hoistHint"),
            on: role.hoist,
            disabled: !editable,
            msg: Message.ToggledRoleOption({ option: "hoist", on: !role.hoist }),
          }),
          SwitchRow(h, {
            key: "mentionable",
            label: t("perm.mentionable"),
            hint: t("perm.mentionableHint"),
            on: role.mentionable,
            disabled: !editable,
            msg: Message.ToggledRoleOption({ option: "mentionable", on: !role.mentionable }),
          }),
        ),
    ...ROLE_FLAG_GROUPS.map((g) =>
      SettingsGroup(
        h,
        { key: g.key, title: t(`perm.group.${g.key}`) },
        ...g.flags.map((flag: Permission) => {
          const on = role.permissions.includes(flag)
          return SwitchRow(h, {
            key: flag,
            label: t(`perm.flag.${flag}`),
            hint: t(`perm.hint.${flag}`),
            on,
            // I may only grant what I hold; taking away is fine.
            disabled: !editable || (!on && !mine.includes(flag)),
            msg: Message.ToggledRoleFlag({ flag, on: !on }),
          })
        }),
      ),
    ),
    role.everyone
      ? null
      : SettingsGroup(
          h,
          {
            key: "holders",
            title: `${t("perm.roleMembers")} · ${holders.length}`,
            action:
              giveable && others.length > 0
                ? Dropdown(
                    h,
                    {
                      label: t("perm.addMembers"),
                      open: s.roleMenu === true,
                      toggle: Message.ToggledRoleMenu(),
                      trigger: Button(h, "ghost")
                        .class("h-7 gap-1 px-2 text-sm text-[var(--accent)]")
                        .attrs({ "aria-haspopup": "menu", "aria-expanded": s.roleMenu ? "true" : "false" })
                        .on("click", Message.ToggledRoleMenu())
                        .children(Icon(h, "plus", 14), t("perm.addMembers")),
                    },
                    ...others.map((m) =>
                      MenuItem(h, { label: nameIn(model, s, m.memberId) })
                        .key(m.memberId)
                        .attr("dir", "auto")
                        .on("click", Message.ClickedGiveRole({ memberId: m.memberId, roleId: role.id, on: true })),
                    ),
                  )
                : null,
          },
          ...(holders.length === 0
            ? [h.li.key("none").class("px-3.5 py-3 text-sm text-[var(--muted)]").children(t("perm.noRoleMembers"))]
            : holders.map((m) => {
                const p = person(m.memberId)
                const name = nameIn(model, s, m.memberId)
                return SettingsRow(h, {
                  key: m.memberId,
                  ariaLabel: name,
                  ...(p ? { lead: PersonAvatar(h, model, p.person, { size: 32 }) } : { icon: "bot" as const }),
                  label: h.span.attr("dir", "auto").children(name),
                  trailing: giveable
                    ? iconTool(h, t("perm.removeRole", { name: role.name }), "close").on(
                        "click",
                        Message.ClickedGiveRole({ memberId: m.memberId, roleId: role.id, on: false }),
                      )
                    : null,
                })
              })),
        ),
    editable && !role.everyone
      ? SettingsGroup(
          h,
          { key: "delete", label: t("perm.deleteRole") },
          SettingsRow(h, {
            key: "delete",
            icon: "trash",
            label: t("perm.deleteRole"),
            tone: "danger",
            onClick: Message.ClickedConfirm({ kind: "deleteRole", id: role.id, name: role.name }),
          }),
        )
      : null,
  )
}

// ---- Bans, General, Invites -----------------------------------------------------------------------------------

export const BansTab = (h: H, model: Model, s: S, view: GroupView): View.Input<Message> => {
  const bans = model.store.bans[view.group.id]
  if (!bans) return Muted(h, t("common.loading"))
  if (bans.length === 0)
    return h.div
      .class("flex flex-col items-center gap-2 px-4 py-10 text-center text-[var(--muted)]")
      .children(Icon(h, "ban", 28), h.p.class("text-sm").children(t("perm.noBans")))
  const now = Date.now()
  return [
    SettingsGroup(
      h,
      { key: "bans", label: t("perm.tab.bans") },
      ...bans.map((b) => {
        const name = nameIn(model, s, b.memberId)
        return SettingsRow(h, {
          key: b.memberId,
          icon: "ban",
          ariaLabel: name,
          label: h.span.attr("dir", "auto").children(name),
          sub: [
            t("perm.bannedBy", { name: nameIn(model, s, b.by), time: rowTime(b.createdAt, now) }),
            b.reason ? ` · ${b.reason}` : "",
          ].join(""),
          trailing: Button(h, "secondary")
            .class("h-8 px-3 text-sm")
            .on("click", Message.ClickedUnban({ memberId: b.memberId }))
            .children(t("perm.unban")),
        })
      }),
    ),
    s.moreBans
      ? Button(h, "ghost").class("h-9 text-sm").on("click", Message.ClickedMoreBans()).children(t("perm.loadMore"))
      : null,
  ]
}

export const GeneralTab = (h: H, model: Model, s: S, view: GroupView): View.Input<Message> => {
  const owner = s.members?.people.find((p) => p.person.id === view.group.ownerId)
  const mine = (view.group.ownerId as string) === view.me.memberId
  const candidates = (s.members?.people ?? []).filter((p) => p.person.id !== view.group.ownerId)
  const picked = candidates.find((p) => p.person.id === s.owner)
  return [
    SettingsGroup(
      h,
      { key: "owner", title: t("perm.owner") },
      owner
        ? SettingsRow(h, {
            key: "owner",
            lead: PersonAvatar(h, model, owner.person, { size: 36 }),
            label: h.span.attr("dir", "auto").children(owner.person.displayName),
            sub: h.span.attr("dir", "ltr").children(`@${owner.person.handle}`),
          })
        : h.li.key("loading").class("px-3.5 py-3 text-sm text-[var(--muted)]").children(t("common.loading")),
    ),
    mine && candidates.length > 0
      ? SettingsGroup(
          h,
          { key: "transfer", title: t("perm.transfer"), hint: t("perm.transferHint") },
          h.li
            .key("pick")
            .class("flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-end")
            .children(
              h.label.class("flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium").children(
                t("perm.pickOwner"),
                h.select
                  .class(
                    "h-9 rounded-md border border-[var(--rule)] bg-[var(--bg)] px-3 text-sm font-normal shadow-xs outline-none focus-visible:border-[var(--accent)]",
                  )
                  .on("change", ({ value }) => Message.PickedOwner({ personId: value }))
                  .children(
                    h.option.attr("value", "").children("—"),
                    ...candidates.map((p) =>
                      h.option
                        .key(p.person.id)
                        .attrs({ value: p.person.id, selected: p.person.id === s.owner ? "" : undefined })
                        .children(p.person.displayName),
                    ),
                  ),
              ),
              Button(h, "danger")
                .class("h-9 px-4 text-sm")
                .disabled(!picked)
                .on(
                  "click",
                  Message.ClickedConfirm({
                    kind: "transfer",
                    id: s.owner ?? "",
                    name: picked?.person.displayName ?? "",
                  }),
                )
                .children(t("perm.transfer")),
            ),
        )
      : null,
  ]
}

export const InvitesTab = (h: H, _model: Model, s: S, view: GroupView, link: (code: string) => string) =>
  !can(view.myPermissions, "CreateInvites")
    ? Muted(h, t("perm.cantInvite"))
    : h.section
        .attr("aria-label", t("group.invite"))
        .class("rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs")
        .children(
          h.div
            .class("flex items-center gap-3")
            .children(
              h.span
                .class(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]",
                )
                .children(Icon(h, "link", 18)),
              h.div
                .class("min-w-0 flex-1")
                .children(
                  h.p.class("text-sm font-medium").children(t("group.invite")),
                  h.p.class("text-xs text-[var(--muted)]").children(t("perm.invitesHint")),
                ),
            ),
          s.invite
            ? h.input
                .attrs({ readonly: "", "aria-label": t("group.invite"), dir: "ltr" })
                .class(
                  "mt-3 h-9 w-full rounded-md border border-[var(--rule)] bg-[var(--surface-2)] px-3 font-mono text-xs outline-none",
                )
                .value(link(s.invite))
            : h.p.attr("role", "status").class("mt-3 text-sm text-[var(--muted)]").children(t("invite.making")),
        )

/** A confirm over Group settings: Ban, Delete role or Transfer ownership. */
export const ConfirmCard = (h: H, s: S) => {
  const c = s.confirm
  if (!c) return null
  const words =
    c.kind === "ban"
      ? { title: t("perm.banTitle", { name: c.name }), sub: t("perm.banSub"), ok: t("perm.ban") }
      : c.kind === "deleteRole"
        ? { title: t("perm.deleteRoleTitle", { name: c.name }), sub: t("perm.deleteRoleSub"), ok: t("perm.deleteRole") }
        : {
            title: t("perm.transferTitle", { name: c.name }),
            sub: t("perm.transferHint"),
            ok: t("perm.transferConfirm"),
          }
  return h.div
    .class("fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px]")
    .on("keydown", (k) => (k.key === "Escape" ? Message.CancelledConfirm() : undefined), { preventDefault: true })
    .children(
      h.div
        .attrs({ role: "alertdialog", "aria-modal": "true", "aria-label": words.title })
        .class(
          "enter-rise flex w-[min(440px,100%)] flex-col gap-4 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-6 text-[var(--ink)] shadow-[var(--shadow)]",
        )
        .children(
          h.div
            .class("flex flex-col gap-2")
            .children(
              h.h2.attr("dir", "auto").class("text-lg font-semibold").children(words.title),
              h.p.class("text-sm text-[var(--muted)]").children(words.sub),
            ),
          h.div
            .class("flex flex-col gap-2 sm:flex-row-reverse sm:justify-start")
            .children(
              Button(h, "danger").class("h-9 px-4 text-sm").on("click", Message.ConfirmedConfirm()).children(words.ok),
              Button(h, "ghost")
                .class("h-9 px-4 text-sm")
                .on("click", Message.CancelledConfirm())
                .children(t("common.cancel")),
            ),
        ),
    )
}

// ---- Permissions (room or Section) ----------------------------------------------------------------------------

type ScopeSheet = Extract<Sheet, { _tag: "RoomSettings" | "SectionSettings" }>

const keyOf = (x: OverwriteTarget) => `${x.kind}:${x.id}`
export const parseTarget = (key: string): OverwriteTarget => {
  const [kind, ...rest] = key.split(":")
  return { kind: kind === "member" ? "member" : "role", id: rest.join(":") }
}

/** Who a scope's Permissions tab lists: `@everyone`, whoever has an overwrite here, then targets just added. */
export const scopeTargets = (model: Model, groupId: string, scope: OverwriteScope, extra: ReadonlyArray<string>) => {
  const rows = overwritesOf(model.store, scope)
  const roles = rolesOf(model.store, groupId)
  const out: Array<string> = []
  const add = (k: string) => (out.includes(k) ? undefined : out.push(k))
  const everyone = roles.find((r) => r.everyone)
  if (everyone) add(`role:${everyone.id}`)
  for (const r of [...roles].sort((a, b) => b.position - a.position))
    if (rows.some((o) => o.target.kind === "role" && o.target.id === r.id)) add(`role:${r.id}`)
  for (const o of rows) if (o.target.kind === "member") add(keyOf(o.target))
  for (const k of extra) add(k)
  return out
}

const TRI: ReadonlyArray<{ state: OverwriteState; icon: IconName; word: () => string; on: string }> = [
  { state: "deny", icon: "close", word: () => t("perm.deny"), on: "bg-[var(--danger)] text-white" },
  { state: "inherit", icon: "minus", word: () => t("perm.inherit"), on: "bg-[var(--bg)] text-[var(--ink)] shadow-xs" },
  { state: "allow", icon: "check", word: () => t("perm.allow"), on: "bg-[var(--ok)] text-white" },
]

const TriState = (h: H, o: { label: string; value: OverwriteState; target: string; flag: string; disabled: boolean }) =>
  h.div
    .attrs({ role: "radiogroup", "aria-label": o.label })
    .class("inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--surface-2)] p-0.5")
    .children(
      ...TRI.map((x) =>
        h.button
          .key(x.state)
          .attrs({
            type: "button",
            role: "radio",
            "aria-checked": x.state === o.value ? "true" : "false",
            "aria-label": x.word(),
            title: x.word(),
          })
          .class(
            "inline-flex h-7 w-8 items-center justify-center rounded-md transition-[background-color,color] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50",
            x.state === o.value ? x.on : "text-[var(--muted)] hover:text-[var(--ink)]",
          )
          .disabled(o.disabled)
          .on("click", Message.ClickedOverwrite({ target: o.target, flag: o.flag, state: x.state }))
          .children(Icon(h, x.icon, 14)),
      ),
    )

export const scopeOf = (s: ScopeSheet): OverwriteScope | null =>
  s._tag === "RoomSettings"
    ? { kind: "room", id: s.roomId }
    : s.sectionId === null
      ? null
      : { kind: "section", id: s.sectionId }

/** The General | Permissions switch on top of a room's or Section's settings (shown with ManageRoles). */
export const ScopeTabs = (h: H, s: ScopeSheet) =>
  h.div.class("px-5 pt-4").children(
    h.div
      .attrs({ role: "tablist", "aria-label": t("perm.tab.permissions") })
      .class("flex h-9 w-full items-center rounded-lg bg-[var(--surface-2)] p-1 text-[var(--muted)]")
      .children(
        ...[
          { perms: false, icon: "gear" as const, word: t("perm.tab.general") },
          { perms: true, icon: "shield" as const, word: t("perm.tab.permissions") },
        ].map((x) => {
          const on = (s.perms === true) === x.perms
          return h.button
            .key(String(x.perms))
            .attrs({ type: "button", role: "tab", "aria-selected": on ? "true" : "false" })
            .class(
              "inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
              on
                ? "border-[color-mix(in_srgb,var(--rule)_70%,transparent)] bg-[var(--bg)] text-[var(--ink)] shadow-sm"
                : "border-transparent hover:text-[var(--ink)]",
            )
            .on("click", Message.SelectedScopeTab({ perms: x.perms }))
            .children(Icon(h, x.icon, 15), x.word)
        }),
      ),
  )

export const PermissionsPanel = (h: H, model: Model, s: ScopeSheet) => {
  const scope = scopeOf(s)
  const view = model.store.groups[s.groupId]
  if (!scope || !view) return null
  const roles = rolesOf(model.store, s.groupId)
  const everyone = roles.find((r) => r.everyone)
  if (!everyone) return h.div.class("p-5").children(Muted(h, t("common.loading")))
  const rows = overwritesOf(model.store, scope)
  const targets = scopeTargets(model, s.groupId, scope, s.extraTargets ?? [])
  const current = targets.includes(s.target ?? "") ? s.target! : targets[0]!
  const top = myTopPosition(model.store, s.groupId)
  const nameOf = (k: string) => {
    const x = parseTarget(k)
    return x.kind === "role"
      ? x.id === everyone.id
        ? "@everyone"
        : (roles.find((r) => r.id === x.id)?.name ?? "")
      : (knownName(model.store, x.id) ?? t("perm.someone"))
  }
  const editable = (k: string) => {
    if (!can(view.myPermissions, "ManageRoles")) return false
    const x = parseTarget(k)
    if (x.kind === "member") return topPositionOf(model.store, s.groupId, x.id) < top
    const r = roles.find((y) => y.id === x.id)
    return r ? canEditRole(model.store, s.groupId, r) : false
  }
  const addRoles = roles
    .filter((r) => !r.everyone && !targets.includes(`role:${r.id}`))
    .sort((a, b) => b.position - a.position)
  const addMembers = view.members.filter((m) => !targets.includes(`member:${m.memberId}`))
  const row = rows.find((o) => keyOf(o.target) === current)
  return h.div.class("flex flex-col gap-3 p-4 md:flex-row md:items-start").children(
    h.div.class("flex flex-col gap-2 md:w-52 md:shrink-0").children(
      h.div.class("flex items-center gap-1 px-1").children(
        h.h3.class("min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)]").children(t("perm.targets")),
        can(view.myPermissions, "ManageRoles") && addRoles.length + addMembers.length > 0
          ? Dropdown(
              h,
              {
                label: t("perm.addTarget"),
                open: s.targetMenu === true,
                toggle: Message.ToggledTargetMenu(),
                trigger: iconTool(h, t("perm.addTarget"), "plus")
                  .attrs({ "aria-haspopup": "menu", "aria-expanded": s.targetMenu ? "true" : "false" })
                  .on("click", Message.ToggledTargetMenu()),
              },
              ...(addRoles.length > 0 ? MenuHeading(h, t("perm.roles")) : []),
              ...addRoles.map((r) =>
                MenuItem(h, { label: r.name })
                  .key(r.id)
                  .attr("dir", "auto")
                  .on("click", Message.AddedTarget({ target: `role:${r.id}` })),
              ),
              ...(addMembers.length > 0 ? MenuHeading(h, t("membersTitle"), addRoles.length > 0) : []),
              ...addMembers.map((m) =>
                MenuItem(h, { label: nameOf(`member:${m.memberId}`) })
                  .key(m.memberId)
                  .attr("dir", "auto")
                  .on("click", Message.AddedTarget({ target: `member:${m.memberId}` })),
              ),
            )
          : null,
      ),
      h.div
        .attrs({ role: "tablist", "aria-label": t("perm.targets") })
        .class(
          "flex gap-1 overflow-x-auto rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-1 shadow-xs [scrollbar-width:none] md:flex-col md:overflow-visible",
        )
        .children(
          ...targets.map((k) => {
            const x = parseTarget(k)
            const role = x.kind === "role" ? roles.find((r) => r.id === x.id) : undefined
            const on = k === current
            return h.button
              .key(k)
              .attrs({ type: "button", role: "tab", "aria-selected": on ? "true" : "false" })
              .class(
                "flex h-9 shrink-0 items-center gap-2 rounded-md px-2.5 text-start text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] md:w-full",
                on
                  ? "bg-[var(--selected,var(--hover))] font-medium text-[var(--ink)]"
                  : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
              )
              .on("click", Message.PickedTarget({ target: k }))
              .children(
                role ? RoleDot(h, role) : h.span.class("text-[var(--muted)]").children(Icon(h, "user", 14)),
                h.span.attr("dir", "auto").class("min-w-0 truncate").children(nameOf(k)),
              )
          }),
        ),
    ),
    h.div.class("min-w-0 flex-1").children(
      SettingsGroup(
        h,
        { key: current, title: nameOf(current), hint: t("perm.permsHint") },
        ...ROOM_FLAGS.map((flag) =>
          h.li
            .key(flag)
            .class("flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm")
            .children(
              h.span
                .class("min-w-0 flex-1")
                .children(
                  h.span.class("block font-medium").children(t(`perm.flag.${flag}`)),
                  h.span.class("block text-xs leading-snug text-[var(--muted)]").children(t(`perm.hint.${flag}`)),
                ),
              TriState(h, {
                label: t(`perm.flag.${flag}`),
                value: overwriteState(row, flag),
                target: current,
                flag,
                disabled: !editable(current),
              }),
            ),
        ),
      ),
    ),
  )
}

// ---- Add room: Private ----------------------------------------------------------------------------------------

type AddRoomSheet = Extract<Sheet, { _tag: "AddRoom" }>

export const PrivatePicker = (h: H, model: Model, s: AddRoomSheet) => {
  const view = model.store.groups[s.groupId]
  if (!view) return null
  const on = s.private === true
  const roles = rolesOf(model.store, s.groupId).filter((r) => !r.everyone)
  const roleIds = s.roleIds ?? []
  const memberIds = s.memberIds ?? []
  const name = (id: string) => knownName(model.store, id) ?? t("perm.someone")
  const addRoles = roles.filter((r) => !roleIds.includes(r.id))
  const addMembers = view.members.filter((m) => m.memberId !== view.me.memberId && !memberIds.includes(m.memberId))
  return h.div.class("flex flex-col gap-3 rounded-lg border border-[var(--rule)] p-3").children(
    h.div
      .class("flex items-center gap-3")
      .children(
        h.span.class("text-[var(--muted)]").children(Icon(h, "lock", 16)),
        h.span
          .class("min-w-0 flex-1")
          .children(
            h.span.class("block text-sm font-medium").children(t("perm.private")),
            h.span.class("block text-xs text-[var(--muted)]").children(t("perm.privateHint")),
          ),
        Switch(h, t("perm.private"), on, Message.ToggledPrivateRoom({ on: !on })),
      ),
    on
      ? h.div.class("enter-rise flex flex-col gap-2").children(
          h.span.class("text-xs font-medium text-[var(--muted)]").children(t("perm.whoSees")),
          h.div.class("flex flex-wrap items-center gap-1.5").children(
            ...roleIds.flatMap((id) => {
              const r = roles.find((x) => x.id === id)
              return r ? [RoleChip(h, r, Message.PickedPrivate({ target: `role:${id}`, on: false }))] : []
            }),
            ...memberIds.map((id) =>
              RoleChip(
                h,
                { id, name: name(id), color: null },
                Message.PickedPrivate({ target: `member:${id}`, on: false }),
              ),
            ),
            addRoles.length + addMembers.length > 0
              ? // Opens upward: the sheet's Add room button sits right under it.
                h.div
                  .class(
                    "[&_[role=menu]]:start-0 [&_[role=menu]]:end-auto [&_[role=menu]]:top-auto [&_[role=menu]]:bottom-full [&_[role=menu]]:mt-0 [&_[role=menu]]:mb-1",
                  )
                  .children(
                    Dropdown(
                      h,
                      {
                        label: t("perm.addTarget"),
                        open: s.privateMenu === true,
                        toggle: Message.ToggledPrivateMenu(),
                        trigger: h.button
                          .attrs({ type: "button", "aria-haspopup": "menu" })
                          .class(
                            "inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-[var(--rule-strong)] px-2 text-xs font-medium text-[var(--accent)] hover:bg-[var(--hover)]",
                          )
                          .on("click", Message.ToggledPrivateMenu())
                          .children(Icon(h, "plus", 12), t("perm.addTarget")),
                      },
                      ...(addRoles.length > 0 ? MenuHeading(h, t("perm.roles")) : []),
                      ...addRoles.map((r) =>
                        MenuItem(h, { label: r.name })
                          .key(r.id)
                          .on("click", Message.PickedPrivate({ target: `role:${r.id}`, on: true })),
                      ),
                      ...(addMembers.length > 0 ? MenuHeading(h, t("membersTitle"), addRoles.length > 0) : []),
                      ...addMembers.map((m) =>
                        MenuItem(h, { label: name(m.memberId) })
                          .key(m.memberId)
                          .on("click", Message.PickedPrivate({ target: `member:${m.memberId}`, on: true })),
                      ),
                    ),
                  )
              : null,
          ),
        )
      : null,
  )
}

// ---- the composer: @everyone, @room and roles -----------------------------------------------------------------

/** The room a conversation is, with its Group; undefined for a Chat. */
const roomOfConversation = (model: Model, conversationId: string) => {
  for (const view of Object.values(model.store.groups)) {
    const room = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (room) return { groupId: view.group.id as string, roomId: room.room.id as string }
  }
  return undefined
}

/** What the @mention picker offers above people and Bots in a room (at most 6). */
export const groupMentionRows = (model: Model, conversationId: string, query: string) => {
  const room = roomOfConversation(model, conversationId)
  return room ? groupMentionCandidates(model.store, room.groupId, room.roomId, query).slice(0, 6) : []
}

/** The picker's rows for them, before the people; `index` is the highlighted row of the whole list. */
export const GroupMentionOptions = (
  h: H,
  rows: ReturnType<typeof groupMentionRows>,
  index: number,
  pick: (handle: string) => Message,
) =>
  rows.map((g, i) =>
    h.li.key(`g:${g.kind}:${g.name}`).children(
      h.button
        .attrs({ type: "button", role: "option", "aria-selected": i === index ? "true" : "false" })
        .class(
          "flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm",
          i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
        )
        .on("mousedown", Message.Ignored(), { preventDefault: true })
        .on("click", pick(g.name))
        .children(
          h.span
            .class("flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)]")
            .children(g.role ? RoleDot(h, g.role) : Icon(h, g.kind === "room" ? "hash" : "users", 14)),
          h.span
            .attr("dir", "auto")
            .class("font-medium")
            .style(g.role ? roleInkStyle(g.role) : {})
            .children(`@${g.name}`),
          h.span
            .class("ms-auto truncate text-xs text-[var(--muted)]")
            .children(
              t(
                g.kind === "role"
                  ? "perm.mention.role"
                  : g.kind === "room"
                    ? "perm.mention.room"
                    : "perm.mention.everyone",
              ),
            ),
        ),
    ),
  )
