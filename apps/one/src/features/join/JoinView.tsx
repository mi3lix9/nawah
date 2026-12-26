// An invite link inside the app: its Group, and Join. Someone who accepted it before signing in goes straight in.
import { type InviteProblem, inviteProblem } from "@nawah/client"
import type { InvitePreview } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { useCallback, useEffect, useState } from "react"
import { goHome, groupHref, replace } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Failed } from "../../ui/index.ts"
import { DeadInvite, InvitePage, OpeningInvite } from "./InvitePage.tsx"

type Failure = Error & { readonly _tag?: string }

/** Joins and gives the Group's id; someone who is in it already (signing up with the invite joined them) just gets it. */
export const joinGroup = (session: Pick<Session, "call">, code: string): Promise<string> =>
  session.call("groups.join", { code }).then(
    (group) => group.id,
    (e: Failure) => {
      if (e._tag !== "Conflict") throw e
      return session.call("groups.previewInvite", { code }).then((p) => p.group.id)
    },
  )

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
    return joinGroup(session, code).then(
      (id) => replace(groupHref(id)),
      (e: Failure) => {
        setBusy(false)
        const why = inviteProblem(e)
        // Signing up can use up an invite: they are in, and their one Group is in the chats.
        if (accepted && why === "used" && getUi().firstRun !== null) return goHome()
        if (why === "other") return setWords(e.message)
        setProblem(why)
      },
    )
  }, [session, code, accepted])

  useEffect(() => {
    if (getUi().joined !== null) setUi({ joined: null })
    void load()
    if (accepted) void join()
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
