// An invite link inside the app: its Group, and Join. Someone who accepted it before signing in goes straight in.
import { type InviteProblem, inviteProblem } from "@nawah/client"
import type { InvitePreview } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { useCallback, useEffect, useState } from "react"
import { goHome, groupHref, replace } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Failed } from "../../ui/index.ts"
import { DeadInvite, InvitePage, OpeningInvite } from "./InvitePage.tsx"
import { firstRoomHref, joinGroup, onlyGroupHref } from "./links.ts"

type Failure = Error & { readonly _tag?: string }

export const JoinView = ({ code }: { code: string }) => {
  const session = useSession()
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [problem, setProblem] = useState<InviteProblem | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Read once: accepted before signing in, so there is nothing left to ask.
  const [accepted] = useState(() => getUi().joined === code)

  const load = useCallback(() => {
    setProblem(null)
    return session.call("groups.previewInvite", { code }).then(setPreview, (e: Failure) => {
      setWords(e.message)
      setProblem(inviteProblem(e))
    })
  }, [session, code])

  const join = useCallback(() => {
    setBusy(true)
    setWords(null)
    return joinGroup(session, code)
      .then((id) => (accepted ? firstRoomHref(session, id) : groupHref(id)))
      .then(replace, (e: Failure) => {
        setBusy(false)
        const why = inviteProblem(e)
        if (accepted && why === "used" && getUi().firstRun !== null) return onlyGroupHref(session).then(replace, goHome)
        if (why !== "other") return setProblem(why)
        setWords(e.message)
        // Nothing was looked up yet for an accepted invite: the page comes with what went wrong and its button.
        if (accepted) void load()
      })
  }, [session, code, accepted, load])

  useEffect(() => {
    if (getUi().joined !== null) setUi({ joined: null })
    // Signing up may have used up the invite: looking it up beside joining would call it dead.
    void (accepted ? join() : load())
  }, [load, join, accepted])

  if (problem === "other")
    return <Failed title={t("invite.failedTitle")} {...(words ? { text: words } : {})} onRetry={() => void load()} />
  if (problem) return <DeadInvite info={null} problem={problem} onLeave={goHome} />
  if (!preview || (accepted && words === null)) return <OpeningInvite info={null} />
  return (
    <InvitePage
      info={null}
      kind="group"
      name={preview.group.name}
      color={colorFor(preview.group.name)}
      image={null}
      count={preview.memberCount}
      about={null}
      busy={busy}
      error={words}
      onJoin={() => void join()}
      onLeave={goHome}
    />
  )
}
