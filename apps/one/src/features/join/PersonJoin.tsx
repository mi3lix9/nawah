// A person's own invite link inside the app: who they are, and the Chat with them. Someone who accepted it before
// signing in goes straight into the Chat.
import { type InviteProblem, inviteProblem } from "@nawah/client"
import type { PersonInvitePreview } from "@nawah/contracts"
import { useCallback, useEffect, useState } from "react"
import { conversationHref, goHome, replace } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Failed } from "../../ui/index.ts"
import { NO_PHOTO, usePhoto } from "../shell/avatars.tsx"
import { DeadInvite, InvitePage, MyInvite, OpeningInvite } from "./InvitePage.tsx"

type Failure = Error & { readonly _tag?: string }

export const PersonJoin = ({ code }: { code: string }) => {
  const session = useSession()
  const [who, setWho] = useState<PersonInvitePreview | null>(null)
  const [problem, setProblem] = useState<InviteProblem | null>(null)
  const [words, setWords] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const photo = usePhoto(who ? { id: who.personId, photoUpdatedAt: who.photoUpdatedAt } : NO_PHOTO)
  const [accepted] = useState(() => getUi().joined?.code === code)

  const load = useCallback(() => {
    setProblem(null)
    return session.call("people.previewInvite", { code }).then(setWho, (e: Failure) => {
      setWords(e.message)
      setProblem(inviteProblem(e))
    })
  }, [session, code])
  const open = useCallback(() => {
    setBusy(true)
    setWords(null)
    return session.call("people.openInvite", { code }).then(
      (chat) => replace(conversationHref(chat.id)),
      (e: Failure) => {
        setBusy(false)
        const why = inviteProblem(e)
        if (why !== "other") return setProblem(why)
        setWords(e.message)
        // My own link, or no connection: the page says which.
        if (accepted) void load()
      },
    )
  }, [session, code, accepted, load])

  useEffect(() => {
    if (getUi().joined !== null) setUi({ joined: null })
    void (accepted ? open() : load())
  }, [load, open, accepted])

  if (problem === "other")
    return <Failed title={t("invite.failedTitle")} {...(words ? { text: words } : {})} onRetry={() => void load()} />
  if (problem) return <DeadInvite info={null} kind="person" problem={problem} onLeave={goHome} />
  if (!who) return <OpeningInvite info={null} />
  const view = { name: who.displayName, color: who.avatarColor, image: photo, count: null, about: null, by: null }
  return who.mine ? (
    <MyInvite info={null} view={view} onLeave={goHome} />
  ) : (
    <InvitePage
      info={null}
      kind="person"
      view={view}
      busy={busy}
      error={words}
      onJoin={() => void open()}
      onLeave={goHome}
    />
  )
}
