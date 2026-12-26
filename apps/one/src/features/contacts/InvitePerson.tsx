// My own link: whoever opens it lands in a chat with me.
import { personInvitePath } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Confirm, Failed, Row, RowGroup, Sheet, useToast } from "../../ui/index.ts"
import { InviteBox } from "../channels/InviteBox.tsx"

export const InvitePerson = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const session = useSession()
  const toast = useToast()
  const [code, setCode] = useState<string | null | "failed">(null)
  const [tries, setTries] = useState(0)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    let live = true
    setCode(null)
    session.call("people.inviteCode", {}).then(
      (c) => live && setCode(c),
      () => live && setCode("failed"),
    )
    return () => {
      live = false
    }
  }, [session, tries])
  const ready = code !== null && code !== "failed"
  return (
    <Sheet open={open} onCancel={onClose} label={t("con.someone")} title={t("con.someone")} className="md:max-w-110">
      <div className="flex flex-col gap-2 px-3 pb-3 [--bubble:var(--field)]">
        <p className="m-0 px-3 pb-1 text-sub text-ink-2">{t("con.linkLead")}</p>
        {code === "failed" ? (
          <Failed title={t("ch.noLink")} onRetry={() => setTries((n) => n + 1)} />
        ) : (
          <>
            <InviteBox path={ready ? personInvitePath(code) : null} />
            <RowGroup>
              <Row
                icon="ban"
                label={t("con.linkNew")}
                sub={t("ch.newLinkSub")}
                disabled={!ready}
                onClick={() => setAsking(true)}
              />
            </RowGroup>
          </>
        )}
      </div>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("ch.newLinkTitle")}
        text={t("con.linkNewText")}
        action={t("ch.newLinkDo")}
        onConfirm={() =>
          void session.call("people.resetInvite", {}).then(
            (c) => {
              setCode(c)
              toast(t("ch.newLinkDone"))
            },
            (e: Error) => toast(e.message),
          )
        }
      />
    </Sheet>
  )
}
