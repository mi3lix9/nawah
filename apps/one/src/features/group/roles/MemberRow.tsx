// A member in Group settings › Members: avatar, name, presence, their role chips (× to take one away), and a … menu
// with Add role, Remove from Group and Ban, each shown only where I may (hierarchy included).
import { assignableRoles, canActOn, type GroupView, rolesOfMember } from "@nawah/client"
import type { GroupMember } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { AlertDialog, Icon, Menu, type MenuItem, useToast } from "../../../ui/index.ts"
import { reloadGroup } from "../data.ts"
import { bannedNames } from "./BansTab.tsx"
import { RoleChip } from "./parts.tsx"
import { useRoleActions } from "./RolesTab.tsx"

export const MemberRow = ({
  view,
  memberId,
  name,
  lead,
  label,
  sub,
  tag,
}: {
  view: GroupView
  memberId: string
  name: string
  lead: ReactNode
  label: ReactNode
  sub: ReactNode
  /** Owner, shown as before (it isn't a role). */
  tag?: ReactNode
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const act = useRoleActions(view.group.id)
  const [ban, setBan] = useState(false)
  const member = view.members.find((m) => m.memberId === memberId) as GroupMember | undefined
  const held = member ? rolesOfMember(store, view.group.id, member) : []
  const giveable = assignableRoles(store, view.group.id)
  const canGive = new Set(giveable.map((r) => r.id as string))
  const toAdd = giveable.filter((r) => !member?.roleIds.includes(r.id))
  const remove = canActOn(store, view.group.id, memberId, "RemoveMembers")
  const banOk = canActOn(store, view.group.id, memberId, "BanMembers")
  const items: Array<MenuItem> = [
    ...toAdd.map((r, i) => ({
      value: `role:${r.id}`,
      label: r.name,
      ...(i === 0 ? { heading: t("perm.addRole") } : {}),
    })),
    ...(remove
      ? [{ value: "remove", label: t("perm.remove"), icon: "logout" as const, separated: toAdd.length > 0 }]
      : []),
    ...(banOk
      ? [
          {
            value: "ban",
            label: t("perm.ban"),
            icon: "ban" as const,
            danger: true,
            separated: !remove && toAdd.length > 0,
          },
        ]
      : []),
  ]
  const pick = (v: string) => {
    if (v === "remove") openSheet({ _tag: "RemoveMember", groupId: view.group.id, memberId, name })
    else if (v === "ban") setBan(true)
    else {
      const role = toAdd.find((r) => `role:${r.id}` === v)
      if (role) void act.give(memberId, role, true)
    }
  }
  const doBan = () => {
    bannedNames.set(memberId, name)
    session.call("groups.ban", { groupId: view.group.id, memberId: memberId as never, reason: null }).then(
      () => reloadGroup(session, view.group.id),
      (e: Error) => toast(e.message),
    )
  }
  return (
    <li className="flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm">
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 font-medium">
          <span className="min-w-0 truncate">{label}</span>
          {tag}
        </span>
        <span className="block truncate text-xs text-[var(--muted)]">{sub}</span>
        {held.length > 0 ? (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {held.map((r) => (
              <RoleChip
                key={r.id}
                role={r}
                onRemove={canGive.has(r.id) ? () => void act.give(memberId, r, false) : undefined}
              />
            ))}
          </span>
        ) : null}
      </span>
      {items.length > 0 ? (
        <Menu
          label={t("perm.memberOptions", { name })}
          items={items}
          onPick={pick}
          trigger={
            <button
              type="button"
              aria-label={t("perm.memberOptions", { name })}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              <Icon name="more" size={16} />
            </button>
          }
        />
      ) : null}
      <AlertDialog
        open={ban}
        onOpenChange={setBan}
        title={t("perm.banTitle", { name })}
        description={t("perm.banSub")}
        confirmLabel={t("perm.ban")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={doBan}
      />
    </li>
  )
}
