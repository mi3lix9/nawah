// "Invite someone", a page of New Chat: my personal link. Whoever opens it lands in a chat with me.
import { personInvitePath } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth, useSession } from "../../session/provider.tsx"
import { Button, Confirm, Failed, Icon, Skeleton, useToast } from "../../ui/index.ts"
import { absoluteHref } from "../shell/platform.ts"
import { canShare, shareLink } from "./shareLink"

export const InvitePage = () => {
  const session = useSession()
  const { server } = useAuth()
  const toast = useToast()
  const [code, setCode] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [turn, setTurn] = useState(0)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    let live = true
    setFailed(false)
    session.call("people.inviteCode", {}).then(
      (c) => live && setCode(c),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [session, turn])
  if (failed) return <Failed title={t("invite.failed")} onRetry={() => setTurn((n) => n + 1)} />
  const path = code === null ? "" : personInvitePath(code)
  // Native has no address of its own: the link is the server's.
  const link = code === null ? "" : server?.kind === "real" ? `${server.url}${path}` : absoluteHref(path)
  const copy = () =>
    void One.Clipboard.setString(link).then((ok) => toast(ok === false ? t("copyFailed") : t("common.copied")))
  return (
    <div className="flex shrink-0 flex-col gap-3 px-3 pb-4">
      <p className="m-0 px-1 text-sub text-ink-2">{t("invite.lead")}</p>
      <div className="flex flex-col gap-3 rounded-card bg-bubble p-4">
        {code === null ? (
          <div role="status" aria-label={t("common.loading")} className="flex min-h-hit items-center">
            <Skeleton className="h-4 w-full" />
          </div>
        ) : (
          <p
            dir="ltr"
            aria-label={t("invite.link")}
            className="m-0 text-center text-body font-semibold wrap-anywhere select-text"
          >
            {link.replace(/^https?:\/\//, "")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="main" className="flex-1" disabled={code === null} onClick={copy}>
            <Icon name="copy" size={20} />
            {t("invite.copy")}
          </Button>
          {canShare() ? (
            <Button className="flex-1" disabled={code === null} onClick={() => void shareLink(link).catch(() => {})}>
              <Icon name="forward" size={20} />
              {t("invite.share")}
            </Button>
          ) : null}
        </div>
      </div>
      <Button
        variant="ghost"
        className="self-center text-accent-text"
        disabled={code === null}
        onClick={() => setAsking(true)}
      >
        {t("invite.reset")}
      </Button>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("invite.resetTitle")}
        text={t("invite.resetText")}
        action={t("invite.reset")}
        onConfirm={() =>
          void session.call("people.resetInvite", {}).then(
            (c) => {
              setCode(c)
              toast(t("invite.resetDone"))
            },
            (e: Error) => toast(e.message),
          )
        }
      />
    </div>
  )
}
