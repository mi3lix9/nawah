// Whose personal invite link was pasted: who it is, a chat with them, and a place in my Contacts.
import { isContact, setContact } from "@nawah/client"
import type { PersonInvitePreview } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Failed, SkeletonRows, useToast } from "../../ui/index.ts"
import { PersonAvatar } from "../shell/avatars.tsx"

export const LinkedPerson = ({ code }: { code: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [p, setP] = useState<PersonInvitePreview | null | "dead" | "failed">(null)
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState<"chat" | "add" | null>(null)
  useEffect(() => {
    let live = true
    setP(null)
    session.call("people.previewInvite", { code }).then(
      (x) => live && setP(x),
      (e: { _tag?: string }) => live && setP(e._tag === "NotFound" ? "dead" : "failed"),
    )
    return () => {
      live = false
    }
  }, [session, code, tries])
  if (p === null) return <SkeletonRows rows={1} photo />
  if (p === "failed") return <Failed onRetry={() => setTries((n) => n + 1)} />
  if (p === "dead") return <Empty alert icon="link" title={t("con.linkDead")} text={t("con.linkDeadText")} />
  if (p.mine)
    return (
      <Empty
        icon="link"
        title={t("con.linkMine")}
        text={t("con.linkMineText")}
        action={<Button onClick={() => openSheet({ _tag: "InvitePerson" })}>{t("con.someone")}</Button>}
      />
    )
  const run = (what: "chat" | "add", work: () => Promise<void>) => {
    setBusy(what)
    void work()
      .catch((e: Error) => toast(e.message))
      .finally(() => setBusy(null))
  }
  return (
    <div data-invited-by={p.personId} className="flex flex-col items-center gap-2 p-4 text-center">
      <PersonAvatar
        person={{
          id: p.personId,
          displayName: p.displayName,
          avatarColor: p.avatarColor,
          photoUpdatedAt: p.photoUpdatedAt,
        }}
        size={72}
      />
      <h3 dir="auto" className="m-0 max-w-full text-center text-title leading-tight font-bold wrap-anywhere">
        {p.displayName}
      </h3>
      <p className="m-0 text-sub text-muted">{t("con.linkFrom")}</p>
      <div className="flex w-full flex-col gap-2 pt-2">
        <Button
          variant="main"
          wide
          busy={busy === "chat"}
          onClick={() =>
            run("chat", async () => {
              const c = await session.call("people.openInvite", { code })
              openSheet(null)
              void navigate(conversationHref(c.id))
            })
          }
        >
          {t("prof.message")}
        </Button>
        {isContact(store, p.personId) ? null : (
          <Button
            wide
            busy={busy === "add"}
            onClick={() =>
              run("add", async () => {
                const added = await session.call("contacts.add", { personId: p.personId })
                session.update((s) => setContact(s, added))
                toast(t("con.added", { name: iso(p.displayName) }))
              })
            }
          >
            {t("contacts.add")}
          </Button>
        )}
      </div>
    </div>
  )
}
