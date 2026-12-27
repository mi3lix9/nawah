// An invite link inside the app: its Group, and Join. Someone who accepted it before signing in goes straight in.
import { type InviteFace, type InviteProblem, inviteProblem } from "@nawah/client"
import type { InvitePreview } from "@nawah/contracts"
import { useCallback, useEffect, useState } from "react"
import { goHome, groupHref, replace } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useSession } from "../../session/provider.tsx"
import { Failed } from "../../ui/index.ts"
import { NO_PHOTO, usePhoto } from "../shell/avatars.tsx"
import { DeadInvite, InvitePage, OpeningInvite } from "./InvitePage.tsx"
import { firstRoomHref, joinGroup, onlyGroupHref } from "./links.ts"

type Failure = Error & { readonly _tag?: string }

export const JoinView = ({ code }: { code: string }) => {
  const session = useSession()
  const { inviteView } = useAuth()
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [problem, setProblem] = useState<InviteProblem | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Who sent it is only on the link's public card; the page doesn't wait for it.
  const [by, setBy] = useState<InviteFace | null>(null)
  const photo = usePhoto(preview?.group ?? NO_PHOTO, true)
  // Read once: accepted before signing in, so there is nothing left to ask.
  const [came] = useState(() => (getUi().joined?.code === code ? getUi().joined : null))
  const accepted = came !== null

  const load = useCallback(() => {
    setProblem(null)
    inviteView({ kind: "group", code }).then(
      (v) => v._tag === "Works" && setBy(v.by),
      () => {},
    )
    return session.call("groups.previewInvite", { code }).then(setPreview, (e: Failure) => {
      setWords(e.message)
      setProblem(inviteProblem(e))
    })
  }, [session, code, inviteView])

  const join = useCallback(() => {
    setBusy(true)
    setWords(null)
    return joinGroup(session, code)
      .then((id) => (accepted ? firstRoomHref(session, id) : groupHref(id)))
      .then(replace, (e: Failure) => {
        setBusy(false)
        const why = inviteProblem(e)
        if (came?.signedUp && why === "used-up") return onlyGroupHref(session).then(replace, goHome)
        if (why !== "other") return setProblem(why)
        setWords(e.message)
        // Nothing was looked up yet for an accepted invite: the page comes with what went wrong and its button.
        if (accepted) void load()
      })
  }, [session, code, came, accepted, load])

  useEffect(() => {
    if (getUi().joined !== null) setUi({ joined: null })
    // Signing up may have used up the invite: looking it up beside joining would call it dead.
    void (accepted ? join() : load())
  }, [load, join, accepted])

  if (problem === "other")
    return <Failed title={t("invite.failedTitle")} {...(words ? { text: words } : {})} onRetry={() => void load()} />
  if (problem) return <DeadInvite info={null} kind="group" problem={problem} onLeave={goHome} />
  if (!preview || (accepted && words === null)) return <OpeningInvite info={null} />
  return (
    <InvitePage
      info={null}
      kind="group"
      view={{ name: preview.group.name, color: null, image: photo, count: preview.memberCount, about: null, by }}
      busy={busy}
      error={words}
      onJoin={() => void join()}
      onLeave={goHome}
    />
  )
}
