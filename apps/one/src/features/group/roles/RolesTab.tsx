// Group settings › Roles: every role by position (highest first, `@everyone` last), dragged by its handle to
// reorder, and a role's page: name, color, Show separately, Allow anyone to @mention, its flags in three groups,
// and who holds it. Controls the hierarchy forbids are disabled (the server refuses them anyway).
import {
  assignableRoles,
  can,
  canEditRole,
  type GroupView,
  myTopPosition,
  ROLE_FLAG_GROUPS,
  removeRole,
  roleHex,
  setMember,
  setRoles,
  upsertRole,
} from "@nawah/client"
import type { ConversationMembers, Permission, Role } from "@nawah/contracts"
import { Gestures, useGesture } from "one/gestures"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { AlertDialog, Button, cn, Icon, Input, Menu, useToast } from "../../../ui/index.ts"
import { BotAvatar, PersonAvatar } from "../../shell/avatars.tsx"
import { Chevron, SettingsGroup, SettingsRow } from "../../settings/parts.tsx"
import { ColorSwatches, flagHint, flagLabel, Muted, RoleDot, roleInk, SwitchRow } from "./parts.tsx"
import { useRoles } from "./useRoles.ts"

/** Each role row's height, so a drag knows how many rows it crossed. */
const ROW = 56

type Patch = {
  name?: string
  color?: string | null
  permissions?: ReadonlyArray<string>
  mentionable?: boolean
  hoist?: boolean
}

const useRoleActions = (groupId: string) => {
  const session = useSession()
  const toast = useToast()
  const fail = (e: Error) => toast(e.message)
  return {
    update: (role: Role, patch: Patch) => {
      // Shown at once; the answer (or a failure's reload) settles it.
      session.update((s) => upsertRole(s, { ...role, ...patch } as Role))
      return session
        .call("roles.update", { roleId: role.id, ...patch } as never)
        .then((r) => session.update((s) => upsertRole(s, r)))
        .catch((e: Error) => {
          fail(e)
          return session
            .call("roles.list", { groupId: groupId as never })
            .then((roles) => session.update((s) => setRoles(s, groupId, roles)))
        })
    },
    move: (role: Role, position: number) =>
      session
        .call("roles.move", { roleId: role.id, position })
        .then((roles) => session.update((s) => setRoles(s, groupId, roles)), fail),
    create: () =>
      session
        .call("roles.create", {
          groupId: groupId as never,
          name: t("perm.newRole"),
          color: null,
          permissions: [],
          mentionable: false,
          hoist: false,
        })
        .then((r) => (session.update((s) => upsertRole(s, r)), r))
        .catch((e: Error) => (fail(e), null)),
    remove: (role: Role) =>
      session
        .call("roles.delete", { roleId: role.id })
        .then(() => session.update((s) => removeRole(s, groupId, role.id)), fail),
    give: (memberId: string, role: Role, on: boolean) =>
      session
        .call(on ? "roles.assign" : "roles.unassign", {
          groupId: groupId as never,
          memberId: memberId as never,
          roleId: role.id,
        })
        .then((m) => session.update((s) => setMember(s, m)), fail),
  }
}
export type RoleActions = ReturnType<typeof useRoleActions>
export { useRoleActions }

export const RolesTab = ({ view, members }: { view: GroupView; members: ConversationMembers | null }) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const roles = useRoles(groupId)
  const act = useRoleActions(groupId)
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const manage = can(view.myPermissions, "ManageRoles")
  const role = open ? roles.find((r) => r.id === open) : undefined
  if (role) return <RolePage view={view} role={role} members={members} back={() => setOpen(null)} />
  if (roles.length === 0) return <Muted>{t("common.loading")}</Muted>
  const listed = roles.filter((r) => !r.everyone).sort((a, b) => b.position - a.position)
  const everyone = roles.find((r) => r.everyone)
  const top = myTopPosition(store, groupId)
  const count = (r: Role) => view.members.filter((m) => m.roleIds.includes(r.id)).length
  return (
    <>
      <div className="flex items-center gap-2 px-1">
        <p className="min-w-0 flex-1 text-xs leading-snug text-[var(--muted)]">
          {manage ? t("perm.rolesHint") : t("perm.readOnly")}
        </p>
        {manage ? (
          <Button
            variant="primary"
            className="h-8 gap-1.5 px-3"
            disabled={creating}
            onClick={() => {
              setCreating(true)
              void act.create().then((r) => {
                setCreating(false)
                if (r) setOpen(r.id)
              })
            }}
          >
            <Icon name="plus" size={16} />
            {t("perm.newRole")}
          </Button>
        ) : null}
      </div>
      <SettingsGroup label={t("perm.roles")}>
        {listed.map((r, i) => (
          <RoleRow
            key={r.id}
            role={r}
            index={i}
            list={listed}
            count={count(r)}
            draggable={manage && r.position < top}
            top={top}
            onOpen={() => setOpen(r.id)}
            onMove={(position) => void act.move(r, position)}
          />
        ))}
        {everyone ? (
          <RoleRow
            role={everyone}
            index={0}
            list={[everyone]}
            count={0}
            sub={t("perm.everyoneHint")}
            draggable={false}
            top={top}
            onOpen={() => setOpen(everyone.id)}
            onMove={() => {}}
          />
        ) : null}
      </SettingsGroup>
    </>
  )
}

/** One role in the list: a drag handle (when I may move it), its dot, name and member count. */
const RoleRow = ({
  role,
  index,
  list,
  count,
  sub,
  draggable,
  top,
  onOpen,
  onMove,
}: {
  role: Role
  index: number
  list: ReadonlyArray<Role>
  count: number
  /** In place of the member count (`@everyone`'s hint). */
  sub?: string
  draggable: boolean
  top: number
  onOpen: () => void
  onMove: (position: number) => void
}) => {
  const [dy, setDy] = useState<number | null>(null)
  /** The row this one lands on, kept to the roles below mine. */
  const target = (by: number) => {
    let to = Math.max(0, Math.min(list.length - 1, index + by))
    while (to < index && list[to]!.position >= top) to++
    return to
  }
  const drop = (by: number) => {
    const to = target(by)
    if (to !== index) onMove(list[to]!.position)
  }
  const handle = useGesture(
    Gestures.pan({
      enabled: draggable,
      onStart: () => setDy(0),
      onChange: (e) => setDy(e.translation.y),
      onEnd: (e) => {
        setDy(null)
        drop(Math.round(e.translation.y / ROW))
      },
    }),
  )
  return (
    <li
      className={cn(
        "relative flex h-14 items-center border-b border-[var(--rule)] bg-[var(--bg)] last:border-b-0",
        dy !== null && "z-10 shadow-[var(--shadow)]",
      )}
      style={dy !== null ? { transform: `translateY(${dy}px)` } : undefined}
    >
      {draggable ? (
        <button
          ref={handle}
          type="button"
          aria-label={t("perm.dragRole", { name: role.name })}
          style={{ touchAction: "none" }}
          className="flex h-full w-9 shrink-0 cursor-grab items-center justify-center text-[var(--muted)] outline-none hover:text-[var(--ink)] focus-visible:text-[var(--accent)] active:cursor-grabbing"
          onKeyDown={(k) => {
            if (k.key !== "ArrowUp" && k.key !== "ArrowDown") return
            k.preventDefault()
            drop(k.key === "ArrowUp" ? -1 : 1)
          }}
        >
          <Icon name="grip" size={16} />
        </button>
      ) : (
        <span className="w-9 shrink-0" />
      )}
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full min-w-0 flex-1 items-center gap-3 pe-3.5 text-start text-sm transition-colors outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
      >
        <RoleDot role={role} size={12} />
        <span className="min-w-0 flex-1">
          <span
            dir="auto"
            className="block truncate font-medium"
            style={roleHex(role.color) ? { color: roleInk(role) } : undefined}
          >
            {role.name}
          </span>
          <span className="block truncate text-xs text-[var(--muted)]">{sub ?? t("perm.roleCount", { count })}</span>
        </span>
        {role.position >= top && !role.everyone ? <Icon name="lock" size={14} className="text-[var(--muted)]" /> : null}
        <Chevron />
      </button>
    </li>
  )
}

/** A role's page: what it's called and looks like, what it may do, and who holds it. */
const RolePage = ({
  view,
  role,
  members,
  back,
}: {
  view: GroupView
  role: Role
  members: ConversationMembers | null
  back: () => void
}) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const act = useRoleActions(groupId)
  const [name, setName] = useState(role.name)
  const [confirm, setConfirm] = useState(false)
  const manage = can(view.myPermissions, "ManageRoles")
  const editable = manage && canEditRole(store, groupId, role)
  const giveable = assignableRoles(store, groupId).some((r) => r.id === role.id)
  const mine = view.myPermissions
  const saveName = () => {
    const n = name.trim()
    if (n && n !== role.name && n.length <= 32) void act.update(role, { name: n })
    else setName(role.name)
  }
  const toggle = (flag: Permission, on: boolean) =>
    void act.update(role, {
      permissions: on ? [...role.permissions, flag] : role.permissions.filter((p) => p !== flag),
    })
  const holders = view.members.filter((m) => m.roleIds.includes(role.id))
  const others = view.members.filter((m) => !m.roleIds.includes(role.id))
  const person = (id: string) => members?.people.find((p) => p.person.id === id)
  const bot = (id: string) => members?.bots.find((b) => b.bot.id === id)
  const nameOf = (id: string) => person(id)?.person.displayName ?? bot(id)?.bot.displayName ?? t("perm.someone")
  return (
    <div className="flex flex-col gap-4 enter-rise">
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="h-8 gap-1 px-2" onClick={back}>
          <Icon name="chevronLeft" size={16} className="rtl:-scale-x-100" />
          {t("perm.roles")}
        </Button>
        <span className="min-w-0 flex-1" />
        {!editable && !role.everyone ? <span className="text-xs text-[var(--muted)]">{t("perm.cantEdit")}</span> : null}
      </div>
      <section className="flex flex-col gap-4 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("perm.roleName")}
          <Input
            value={role.everyone ? "@everyone" : name}
            maxLength={32}
            dir="auto"
            disabled={!editable || role.everyone}
            onChange={(e) => setName(e.currentTarget.value)}
            onBlur={saveName}
            onKeyDown={(k) => {
              if (k.key === "Enter") saveName()
            }}
          />
        </label>
        {!role.everyone ? (
          <div className="flex flex-col gap-2 text-sm font-medium">
            {t("perm.color")}
            <ColorSwatches
              value={role.color}
              disabled={!editable}
              onPick={(color) => void act.update(role, { color })}
            />
          </div>
        ) : null}
      </section>
      {!role.everyone ? (
        <SettingsGroup label={t("perm.hoist")}>
          <SwitchRow
            label={t("perm.hoist")}
            hint={t("perm.hoistHint")}
            checked={role.hoist}
            disabled={!editable}
            onChange={(hoist) => void act.update(role, { hoist })}
          />
          <SwitchRow
            label={t("perm.mentionable")}
            hint={t("perm.mentionableHint")}
            checked={role.mentionable}
            disabled={!editable}
            onChange={(mentionable) => void act.update(role, { mentionable })}
          />
        </SettingsGroup>
      ) : null}
      {ROLE_FLAG_GROUPS.map((g) => (
        <SettingsGroup key={g.key} title={t(`perm.group.${g.key}`)}>
          {g.flags.map((flag) => (
            <SwitchRow
              key={flag}
              label={flagLabel(flag)}
              hint={flagHint(flag)}
              checked={role.permissions.includes(flag)}
              // I may only grant what I hold; taking away is fine.
              disabled={!editable || (!role.permissions.includes(flag) && !mine.includes(flag))}
              onChange={(on) => toggle(flag, on)}
            />
          ))}
        </SettingsGroup>
      ))}
      {!role.everyone ? (
        <SettingsGroup
          title={`${t("perm.roleMembers")} · ${holders.length}`}
          action={
            giveable && others.length > 0 ? (
              <Menu
                label={t("perm.addMembers")}
                items={others.map((m) => ({ value: m.memberId, label: nameOf(m.memberId) }))}
                onPick={(id) => void act.give(id, role, true)}
                trigger={
                  <Button variant="ghost" className="h-7 gap-1 px-2 text-[var(--accent)]">
                    <Icon name="plus" size={14} />
                    {t("perm.addMembers")}
                  </Button>
                }
              />
            ) : null
          }
        >
          {holders.length === 0 ? (
            <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("perm.noRoleMembers")}</li>
          ) : null}
          {holders.map((m) => {
            const p = person(m.memberId)
            const b = bot(m.memberId)
            return (
              <SettingsRow
                key={m.memberId}
                ariaLabel={nameOf(m.memberId)}
                lead={
                  p ? <PersonAvatar person={p.person} size={32} /> : b ? <BotAvatar bot={b.bot} size={32} /> : undefined
                }
                label={<span dir="auto">{nameOf(m.memberId)}</span>}
                trailing={
                  giveable ? (
                    <button
                      type="button"
                      aria-label={t("perm.removeRole", { name: role.name })}
                      onClick={() => void act.give(m.memberId, role, false)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                    >
                      <Icon name="close" size={16} />
                    </button>
                  ) : null
                }
              />
            )
          })}
        </SettingsGroup>
      ) : null}
      {editable && !role.everyone ? (
        <SettingsGroup label={t("perm.deleteRole")}>
          <SettingsRow icon="trash" label={t("perm.deleteRole")} tone="danger" onClick={() => setConfirm(true)} />
        </SettingsGroup>
      ) : null}
      <AlertDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("perm.deleteRoleTitle", { name: role.name })}
        description={t("perm.deleteRoleSub")}
        confirmLabel={t("perm.deleteRole")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => {
          back()
          void act.remove(role)
        }}
      />
    </div>
  )
}
