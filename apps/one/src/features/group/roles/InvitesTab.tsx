// Group settings › Invites: a fresh link anyone can join with (a week, no use limit). Needs CreateInvites.
import { can, type GroupView } from "@nawah/client"
import { useEffect, useState } from "react"
import { joinHref } from "../../../app/nav.ts"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Icon, useToast } from "../../../ui/index.ts"
import { appOrigin } from "../origin.ts"
import { CommandBox } from "../sheets.tsx"
import { Muted } from "./parts.tsx"

export const InvitesTab = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const toast = useToast()
  const allowed = can(view.myPermissions, "CreateInvites")
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    if (!allowed) return
    let live = true
    session
      .call("groups.createInvite", { groupId: view.group.id, expiresInMs: 7 * 86_400_000, maxUses: null })
      .then((invite) => live && setCode(invite.code))
      .catch((e: Error) => live && toast(e.message))
    return () => {
      live = false
    }
  }, [session, view.group.id, allowed])
  if (!allowed) return <Muted>{t("perm.cantInvite")}</Muted>
  return (
    <section
      aria-label={t("group.invite")}
      className="rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]">
          <Icon name="link" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t("group.invite")}</p>
          <p className="text-xs text-[var(--muted)]">{t("perm.invitesHint")}</p>
        </div>
      </div>
      {code ? (
        <CommandBox text={`${appOrigin()}${joinHref(code)}`} label={t("group.invite")} />
      ) : (
        <p role="status" className="mt-3 text-sm text-[var(--muted)]">
          {t("invite.making")}
        </p>
      )}
    </section>
  )
}
