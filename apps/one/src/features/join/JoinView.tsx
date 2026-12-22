// Port of apps/web/src/features/join/view.ts (+ PreviewInvite / Join in apps/web/src/app/commands.ts): an invite
// link's Group, and Join.
import type { InvitePreview } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { intlTag } from "@nawah/ui/i18n"
import { Link } from "one"
import { useEffect, useState } from "react"
import { goHome, groupHref, homeHref, navigate } from "../../app/nav.ts"
import { ScreenTitle } from "../../app/ScreenTitle.tsx"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Avatar, Button, useToast } from "../../ui/index.ts"

export const JoinView = ({ code }: { code: string }) => {
  const session = useSession()
  const toast = useToast()
  const [state, setState] = useState<{ preview: InvitePreview | null; error: string | null }>({
    preview: null,
    error: null,
  })
  const [busy, setBusy] = useState(false)

  // Signing in or up here already joined (AuthView): straight to the Group, or home when the invite is used up by now.
  const [joined] = useState(() => getUi().joined)
  useEffect(() => {
    if (joined === null) return
    setUi({ joined: null })
    session
      .call("groups.previewInvite", { code: joined })
      .then((p) => void navigate(groupHref(p.group.id)))
      .catch(goHome)
  }, [session, joined])

  useEffect(() => {
    let live = true
    setState({ preview: null, error: null })
    session.call("groups.previewInvite", { code }).then(
      (preview) => live && setState({ preview, error: null }),
      (e: Error) => live && setState({ preview: null, error: e.message }),
    )
    return () => {
      live = false
    }
  }, [session, code])

  const join = () => {
    setBusy(true)
    session.call("groups.join", { code }).then(
      (group) => void navigate(groupHref(group.id)),
      (e: Error) => {
        setBusy(false)
        toast(e.message)
      },
    )
  }

  const { preview, error } = state
  return (
    <section aria-label={t("joinGroup")} className="relative flex flex-1 items-center justify-center p-5">
      <ScreenTitle title={t("joinGroup")} />
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-[var(--rule)] p-6 text-center">
        {error && joined === null ? (
          <>
            <h1 className="text-xl font-bold">{t("join.broken")}</h1>
            <p role="alert" className="text-sm text-[var(--muted)]">
              {error}
            </p>
            <Link href={homeHref} className="text-sm font-semibold text-[var(--accent)]">
              {t("common.backToChats")}
            </Link>
          </>
        ) : !preview || joined !== null ? (
          <p role="status" className="text-sm text-[var(--muted)]">
            {t("join.loading")}
          </p>
        ) : (
          <>
            <Avatar name={preview.group.name} color={colorFor(preview.group.name)} shape="square" size={72} />
            <p className="text-sm text-[var(--muted)]">{t("join.invited")}</p>
            <h1 dir="auto" className="text-2xl font-bold">
              {preview.group.name}
            </h1>
            <p className="text-sm text-[var(--muted)]">
              {t("inviteMeta", {
                members: t("group.members", { count: preview.memberCount }),
                date: new Date(preview.expiresAt).toLocaleDateString(intlTag()),
              })}
            </p>
            <Button variant="primary" className="mt-2 w-full" disabled={busy} onClick={join}>
              {t("join.join")}
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
