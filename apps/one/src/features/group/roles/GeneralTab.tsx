// Group settings › General: who owns the Group, (owner only) handing it to another person after a confirm, and
// (ManageGroup) where system messages show.
import { can, type GroupView } from "@nawah/client"
import type { ConversationMembers } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { AlertDialog, Select, useToast } from "../../../ui/index.ts"
import { PersonAvatar } from "../../shell/avatars.tsx"
import { SettingsGroup, SettingsRow } from "../../settings/parts.tsx"
import { reloadGroup } from "../data.ts"
import { NoticeSettings } from "./NoticeSettings.tsx"

export const GeneralTab = ({ view, members }: { view: GroupView; members: ConversationMembers | null }) => {
  const session = useSession()
  const toast = useToast()
  const [pick, setPick] = useState("")
  const [confirm, setConfirm] = useState(false)
  const owner = members?.people.find((p) => p.person.id === view.group.ownerId)
  const mine = (view.group.ownerId as string) === view.me.memberId
  const candidates = (members?.people ?? []).filter((p) => p.person.id !== view.group.ownerId)
  const picked = candidates.find((p) => p.person.id === pick)
  const transfer = () =>
    session.call("groups.transferOwnership", { groupId: view.group.id, personId: pick as never }).then(
      () => {
        setPick("")
        void reloadGroup(session, view.group.id)
      },
      (e: Error) => toast(e.message),
    )
  return (
    <>
      <SettingsGroup title={t("perm.owner")}>
        {owner ? (
          <SettingsRow
            lead={<PersonAvatar person={owner.person} size={36} />}
            label={<span dir="auto">{owner.person.displayName}</span>}
            sub={<span dir="ltr">@{owner.person.handle}</span>}
          />
        ) : (
          <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("common.loading")}</li>
        )}
      </SettingsGroup>
      {mine && candidates.length > 0 ? (
        <SettingsGroup title={t("perm.transfer")} hint={t("perm.transferHint")}>
          <li className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Select
                label={t("perm.pickOwner")}
                value={pick}
                options={[
                  { value: "", label: "—" },
                  ...candidates.map((p) => ({ value: p.person.id as string, label: p.person.displayName })),
                ]}
                onPick={setPick}
              />
            </div>
            <button
              type="button"
              disabled={!picked}
              onClick={() => setConfirm(true)}
              className="inline-flex h-9 items-center justify-center rounded-md border border-[var(--rule)] px-4 text-sm font-medium text-[var(--danger)] shadow-xs transition hover:bg-[var(--danger-soft)] disabled:opacity-50"
            >
              {t("perm.transfer")}
            </button>
          </li>
        </SettingsGroup>
      ) : null}
      {can(view.myPermissions, "ManageGroup") ? <NoticeSettings view={view} /> : null}
      <AlertDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("perm.transferTitle", { name: picked?.person.displayName ?? "" })}
        description={t("perm.transferHint")}
        confirmLabel={t("perm.transferConfirm")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => void transfer()}
      />
    </>
  )
}
