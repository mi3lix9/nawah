// Add room's "Private" switch: off, everyone in the Group sees the room; on, only the roles and members picked here
// (and whoever holds Administrator, and me).
import type { GroupView } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Icon, Menu, type MenuItem, Switch } from "../../../ui/index.ts"
import { RoleChip } from "./parts.tsx"
import { useRoles } from "./useRoles.ts"

export interface PrivatePick {
  readonly on: boolean
  readonly roleIds: ReadonlyArray<string>
  readonly memberIds: ReadonlyArray<string>
}
export const noPrivate: PrivatePick = { on: false, roleIds: [], memberIds: [] }

export const PrivatePicker = ({
  view,
  value,
  onChange,
}: {
  view: GroupView
  value: PrivatePick
  onChange: (v: PrivatePick) => void
}) => {
  const session = useSession()
  const roles = useRoles(view.group.id).filter((r) => !r.everyone)
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  useEffect(() => {
    if (value.on && !members) session.call("groups.members", { groupId: view.group.id }).then(setMembers, () => {})
  }, [value.on])
  const nameOf = (id: string) =>
    members?.people.find((p) => p.person.id === id)?.person.displayName ??
    members?.bots.find((b) => b.bot.id === id)?.bot.displayName ??
    id
  const items: Array<MenuItem> = [
    ...roles
      .filter((r) => !value.roleIds.includes(r.id))
      .map((r, i) => ({ value: `role:${r.id}`, label: r.name, ...(i === 0 ? { heading: t("perm.roles") } : {}) })),
    ...view.members
      .filter((m) => m.memberId !== view.me.memberId && !value.memberIds.includes(m.memberId))
      .map((m, i) => ({
        value: `member:${m.memberId}`,
        label: nameOf(m.memberId),
        ...(i === 0 ? { heading: t("membersTitle"), separated: true } : {}),
      })),
  ]
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--rule)] p-3">
      <div className="flex items-center gap-3">
        <Icon name="lock" size={16} className="text-[var(--muted)]" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{t("perm.private")}</span>
          <span className="block text-xs text-[var(--muted)]">{t("perm.privateHint")}</span>
        </span>
        <Switch label={t("perm.private")} checked={value.on} onCheckedChange={(on) => onChange({ ...value, on })} />
      </div>
      {value.on ? (
        <div className="enter-rise flex flex-col gap-2">
          <span className="text-xs font-medium text-[var(--muted)]">{t("perm.whoSees")}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {value.roleIds.map((id) => {
              const r = roles.find((x) => x.id === id)
              return r ? (
                <RoleChip
                  key={id}
                  role={r}
                  onRemove={() => onChange({ ...value, roleIds: value.roleIds.filter((x) => x !== id) })}
                />
              ) : null
            })}
            {value.memberIds.map((id) => (
              <RoleChip
                key={id}
                role={{ id, name: nameOf(id), color: null } as never}
                onRemove={() => onChange({ ...value, memberIds: value.memberIds.filter((x) => x !== id) })}
              />
            ))}
            {items.length > 0 ? (
              <Menu
                label={t("perm.addTarget")}
                items={items}
                onPick={(v) => {
                  const [kind, ...rest] = v.split(":")
                  const id = rest.join(":")
                  onChange(
                    kind === "role"
                      ? { ...value, roleIds: [...value.roleIds, id] }
                      : { ...value, memberIds: [...value.memberIds, id] },
                  )
                }}
                trigger={
                  <button
                    type="button"
                    className="inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-[var(--rule-strong)] px-2 text-xs font-medium text-[var(--accent)] hover:bg-[var(--hover)]"
                  >
                    <Icon name="plus" size={12} />
                    {t("perm.addTarget")}
                  </button>
                }
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
