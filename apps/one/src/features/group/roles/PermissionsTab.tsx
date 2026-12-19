// A room's or Section's Permissions: the roles and members with an overwrite here on the left (a strip on top on a
// phone), and for the picked one an Allow / Inherit / Deny control per room flag. Needs ManageRoles.
import {
  can,
  canEditRole,
  type GroupView,
  myTopPosition,
  overwriteState,
  overwritesOf,
  rolesOf,
  setOverwrites,
  topPositionOf,
  type OverwriteState,
  withOverwriteState,
} from "@nawah/client"
import { type ConversationMembers, type OverwriteScope, type OverwriteTarget, ROOM_FLAGS } from "@nawah/contracts"
import { type ReactNode, useEffect, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, Icon, Menu, type MenuItem, Tabs, useToast } from "../../../ui/index.ts"
import { SettingsGroup } from "../../settings/parts.tsx"
import { flagHint, flagLabel, Muted, RoleDot, TriState } from "./parts.tsx"
import type { ScopeTab } from "../../../app/ui.ts"
import { useRoles } from "./useRoles.ts"

const keyOf = (x: OverwriteTarget) => `${x.kind}:${x.id}`

export const PermissionsTab = ({ view, scope }: { view: GroupView; scope: OverwriteScope }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const roles = useRoles(groupId)
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [extra, setExtra] = useState<ReadonlyArray<OverwriteTarget>>([])
  useEffect(() => {
    session.call("overwrites.get", { scope }).then(
      (list) => session.update((s) => setOverwrites(s, scope, list)),
      (e: Error) => toast(e.message),
    )
    session.call("groups.members", { groupId }).then(setMembers, () => {})
  }, [session, scope.kind, scope.id])
  const rows = overwritesOf(store, scope)
  const everyone = roles.find((r) => r.everyone)
  // @everyone is always listed; then whoever has an overwrite here, and targets just added.
  const targets: Array<OverwriteTarget> = []
  const seen = new Set<string>()
  const add = (x: OverwriteTarget) => {
    if (seen.has(keyOf(x))) return
    seen.add(keyOf(x))
    targets.push(x)
  }
  if (everyone) add({ kind: "role", id: everyone.id })
  for (const r of [...rolesOf(store, groupId)].sort((a, b) => b.position - a.position))
    if (rows.some((o) => o.target.kind === "role" && o.target.id === r.id)) add({ kind: "role", id: r.id })
  for (const o of rows) if (o.target.kind === "member") add(o.target)
  for (const x of extra) add(x)
  const current = targets.find((x) => keyOf(x) === picked) ?? targets[0]
  const nameOf = (x: OverwriteTarget) =>
    x.kind === "role"
      ? (roles.find((r) => r.id === x.id)?.name ?? "")
      : (members?.people.find((p) => p.person.id === x.id)?.person.displayName ??
        members?.bots.find((b) => b.bot.id === x.id)?.bot.displayName ??
        t("perm.someone"))
  const top = myTopPosition(store, groupId)
  const editable = (x: OverwriteTarget) => {
    if (!can(view.myPermissions, "ManageRoles")) return false
    if (x.kind === "role") {
      const r = roles.find((y) => y.id === x.id)
      return r ? canEditRole(store, groupId, r) : false
    }
    return topPositionOf(store, groupId, x.id) < top
  }
  const choices: Array<MenuItem> = [
    ...roles
      .filter((r) => !r.everyone && !seen.has(`role:${r.id}`))
      .sort((a, b) => b.position - a.position)
      .map((r, i) => ({ value: `role:${r.id}`, label: r.name, ...(i === 0 ? { heading: t("perm.roles") } : {}) })),
    ...view.members
      .filter((m) => !seen.has(`member:${m.memberId}`))
      .map((m, i) => ({
        value: `member:${m.memberId}`,
        label: nameOf({ kind: "member", id: m.memberId }),
        ...(i === 0 ? { heading: t("membersTitle"), separated: true } : {}),
      })),
  ]
  const set = (x: OverwriteTarget, flag: (typeof ROOM_FLAGS)[number], state: OverwriteState) => {
    const row = rows.find((o) => keyOf(o.target) === keyOf(x))
    const next = withOverwriteState(row, flag, state)
    // Shown at once; the answer replaces the list.
    session.update((s) =>
      setOverwrites(s, scope, [
        ...rows.filter((o) => keyOf(o.target) !== keyOf(x)),
        ...(next.allow.length || next.deny.length ? [{ scope, target: x, ...next }] : []),
      ]),
    )
    session
      .call("overwrites.set", { scope, target: x, allow: next.allow, deny: next.deny })
      .then((list) => session.update((s) => setOverwrites(s, scope, list)))
      .catch((e: Error) => {
        toast(e.message)
        void session
          .call("overwrites.get", { scope })
          .then((list) => session.update((s) => setOverwrites(s, scope, list)))
      })
  }
  if (!everyone) return <Muted>{t("common.loading")}</Muted>
  const Target = ({ x }: { x: OverwriteTarget }): ReactNode => {
    const on = current && keyOf(current) === keyOf(x)
    const role = x.kind === "role" ? roles.find((r) => r.id === x.id) : undefined
    return (
      <button
        type="button"
        role="tab"
        aria-selected={on === true}
        onClick={() => setPicked(keyOf(x))}
        className={cn(
          "flex h-9 shrink-0 items-center gap-2 rounded-md px-2.5 text-start text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] md:w-full",
          on
            ? "bg-[var(--selected,var(--hover))] font-medium text-[var(--ink)]"
            : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
        )}
      >
        {role ? <RoleDot role={role} /> : <Icon name="user" size={14} className="text-[var(--muted)]" />}
        <span dir="auto" className="min-w-0 truncate">
          {role?.everyone ? "@everyone" : nameOf(x)}
        </span>
      </button>
    )
  }
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-start">
      <div className="flex flex-col gap-2 md:w-52 md:shrink-0">
        <div className="flex items-center gap-1 px-1">
          <h3 className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)]">{t("perm.targets")}</h3>
          {can(view.myPermissions, "ManageRoles") && choices.length > 0 ? (
            <Menu
              label={t("perm.addTarget")}
              items={choices}
              onPick={(v) => {
                const [kind, ...rest] = v.split(":")
                const x = { kind: kind as "role" | "member", id: rest.join(":") }
                setExtra([...extra, x])
                setPicked(keyOf(x))
              }}
              trigger={
                <button
                  type="button"
                  aria-label={t("perm.addTarget")}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                >
                  <Icon name="plus" size={15} />
                </button>
              }
            />
          ) : null}
        </div>
        <div
          role="tablist"
          aria-label={t("perm.targets")}
          className="flex gap-1 overflow-x-auto rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-1 shadow-xs [scrollbar-width:none] md:flex-col md:overflow-visible"
        >
          {targets.map((x) => (
            <Target key={keyOf(x)} x={x} />
          ))}
        </div>
      </div>
      {current ? (
        <div className="min-w-0 flex-1">
          <SettingsGroup
            key={keyOf(current)}
            title={current.kind === "role" && current.id === everyone.id ? "@everyone" : nameOf(current)}
            hint={t("perm.permsHint")}
          >
            {ROOM_FLAGS.map((flag) => {
              const row = rows.find((o) => keyOf(o.target) === keyOf(current))
              return (
                <li key={flag} className="flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{flagLabel(flag)}</span>
                    <span className="block text-xs leading-snug text-[var(--muted)]">{flagHint(flag)}</span>
                  </span>
                  <TriState
                    label={flagLabel(flag)}
                    value={overwriteState(row, flag)}
                    disabled={!editable(current)}
                    onChange={(st) => set(current, flag, st)}
                  />
                </li>
              )
            })}
          </SettingsGroup>
        </div>
      ) : (
        <Muted>{t("perm.pickTarget")}</Muted>
      )}
    </div>
  )
}

/**
 * A room's or Section's settings: General (the form, with ManageRooms) and Permissions (with ManageRoles). With only
 * one of the two, that one shows alone, so ManageRoles without ManageRooms still reaches the Permissions.
 */
export const ScopeTabs = ({
  view,
  scope,
  initial,
  children,
}: {
  view: GroupView | undefined
  scope: OverwriteScope
  initial?: ScopeTab | undefined
  children: ReactNode
}) => {
  const [tab, setTab] = useState<string>(initial ?? "general")
  if (!view || !can(view.myPermissions, "ManageRoles")) return <>{children}</>
  if (!can(view.myPermissions, "ManageRooms"))
    return (
      <div className="p-4">
        <PermissionsTab view={view} scope={scope} />
      </div>
    )
  return (
    <div className="flex flex-col">
      <div className="px-5 pt-4">
        <Tabs
          label={t("perm.tab.permissions")}
          value={tab}
          onValueChange={setTab}
          className="flex w-full"
          tabs={[
            { value: "general", label: t("perm.tab.general"), icon: "gear" },
            { value: "permissions", label: t("perm.tab.permissions"), icon: "shield" },
          ]}
        />
      </div>
      {tab === "general" ? (
        children
      ) : (
        <div className="p-4">
          <PermissionsTab view={view} scope={scope} />
        </div>
      )}
    </div>
  )
}
