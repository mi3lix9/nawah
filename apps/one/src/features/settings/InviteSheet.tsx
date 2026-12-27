// My personal invite link: whoever opens it gets a Chat with me, whatever Privacy says about strangers. A new link stops the old.
import { personInvitePath } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth, useSession } from "../../session/provider.tsx"
import { Button, Confirm, Failed, Icon, Row, RowGroup, Sheet, Skeleton, useToast } from "../../ui/index.ts"
import { absoluteHref } from "../shell/platform"
import { Lead, useOffline } from "./pieces.tsx"

export const InviteSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const session = useSession()
  const { server } = useAuth()
  const toast = useToast()
  const offline = useOffline()
  // Asked for every time: another device may have made a new one, and the old one opens nothing.
  const [code, setCode] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = () => {
    setFailed(false)
    return session.call("people.inviteCode", {}).then(
      (now) => {
        setCode(now)
        return now
      },
      () => {
        setFailed(true)
        return null
      },
    )
  }
  useEffect(() => void load(), [session])
  const linkOf = (c: string) =>
    server?.kind === "real" ? `${server.url}${personInvitePath(c)}` : absoluteHref(personInvitePath(c))
  const link = code === null ? null : linkOf(code)
  const copy = async () => {
    setBusy(true)
    const now = await load()
    setBusy(false)
    if (now === null) return
    const ok = await One.Clipboard.setString(linkOf(now))
    setCopied(ok)
    toast(t(ok ? "invite.copied" : "copyFailed"))
  }
  const renew = () => {
    setBusy(true)
    setCopied(false)
    session
      .call("people.resetInvite", {})
      .then(
        (next) => {
          setCode(next)
          toast(t("invite.renewed"))
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <>
      <Sheet
        open={open}
        onCancel={onClose}
        label={t("me.inviteTitle")}
        title={t("me.inviteTitle")}
        className="md:max-w-110"
        foot={
          failed ? null : (
            <Button variant="main" wide disabled={link === null || busy} onClick={() => void copy()}>
              <Icon name={copied ? "check" : "copy"} size={18} />
              {t("invite.copy")}
            </Button>
          )
        }
      >
        {failed ? (
          <Failed onRetry={() => void load()} />
        ) : (
          <div className="flex flex-col gap-2 px-2 pb-2">
            <Lead className="px-2">{t("invite.lead")}</Lead>
            <div className="mx-1 rounded-control bg-field p-3">
              {link === null ? (
                <div role="status" aria-label={t("common.loading")}>
                  <Skeleton className="h-5 w-4/5" />
                </div>
              ) : (
                <bdi dir="ltr" className="block text-start text-sub break-all text-ink select-text">
                  {link}
                </bdi>
              )}
            </div>
            <RowGroup className="bg-field">
              <Row
                icon="link"
                label={t("invite.renew")}
                sub={t("invite.renewSub")}
                disabled={offline || busy || link === null}
                onClick={() => setAsking(true)}
              />
            </RowGroup>
          </div>
        )}
      </Sheet>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("invite.renewTitle")}
        text={t("invite.renewText")}
        action={t("invite.renew")}
        onConfirm={renew}
      />
    </>
  )
}
