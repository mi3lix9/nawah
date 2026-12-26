// My personal invite link: whoever opens it gets a Chat with me, whatever Privacy says about strangers. A new link stops the old.
import { personInvitePath } from "@nawah/contracts"
import { One } from "one"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useAuth, useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Confirm, Failed, Icon, Row, RowGroup, Sheet, Skeleton, useToast } from "../../ui/index.ts"
import { absoluteHref } from "../shell/platform"
import { useLoad } from "./load.ts"
import { Lead, useOffline } from "./pieces.tsx"

/** Asked for once an account; `people.resetInvite` changes it. */
const codes = new WeakMap<Session, string>()
const loadCode = async (session: Session) => {
  codes.set(session, await session.call("people.inviteCode", {}))
}

export const InviteSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const session = useSession()
  const { server } = useAuth()
  const toast = useToast()
  const offline = useOffline()
  const { state, retry } = useLoad("invite", loadCode)
  // A new one, made here; until then the one that was loaded.
  const [made, setMade] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const code = state === "ready" ? (made ?? codes.get(session) ?? null) : null
  const path = code === null ? null : personInvitePath(code)
  const link = path === null ? null : server?.kind === "real" ? `${server.url}${path}` : absoluteHref(path)
  const renew = () => {
    setBusy(true)
    setCopied(false)
    session
      .call("people.resetInvite", {})
      .then(
        (next) => {
          codes.set(session, next)
          setMade(next)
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
        label={t("invite.title")}
        title={t("invite.title")}
        className="md:max-w-110"
        foot={
          state === "failed" ? null : (
            <Button
              variant="main"
              wide
              disabled={link === null || busy}
              onClick={() =>
                link &&
                void One.Clipboard.setString(link).then((ok) => {
                  setCopied(ok)
                  toast(t(ok ? "invite.copied" : "copyFailed"))
                })
              }
            >
              <Icon name={copied ? "check" : "copy"} size={18} />
              {t("invite.copy")}
            </Button>
          )
        }
      >
        {state === "failed" ? (
          <Failed onRetry={retry} />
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
