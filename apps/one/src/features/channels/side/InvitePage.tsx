import type { Channel } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { channelInviteHref } from "../../../app/nav.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Confirm, Failed, Icon, Row, RowGroup, useToast } from "../../../ui/index.ts"
import { InviteBox } from "../InviteBox.tsx"
import { SidePage } from "../SidePage.tsx"

export const InvitePage = ({ channel }: { channel: Channel }) => {
  const session = useSession()
  const toast = useToast()
  const [code, setCode] = useState<string | null | "failed">(null)
  const [tries, setTries] = useState(0)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    let live = true
    setCode(null)
    session.call("channels.inviteCode", { channelId: channel.id }).then(
      (c) => live && setCode(c),
      () => live && setCode("failed"),
    )
    return () => {
      live = false
    }
  }, [session, channel.id, tries])
  const href = code && code !== "failed" ? channelInviteHref(code) : null
  return (
    <SidePage title={t("ch.invitePeople")} deep>
      <div className="flex flex-col items-center gap-2 px-4 pb-3 text-center">
        <Icon name="userPlus" size={36} className="text-accent-text" />
        <p className="m-0 text-body wrap-anywhere">{t("ch.inviteText", { name: iso(channel.name) })}</p>
      </div>
      {code === "failed" ? (
        <Failed title={t("ch.noLink")} onRetry={() => setTries((n) => n + 1)} />
      ) : (
        <>
          <InviteBox path={href} />
          <RowGroup>
            <Row
              icon="ban"
              label={t("channel.resetLink")}
              sub={t("ch.newLinkSub")}
              disabled={!href}
              onClick={() => setAsking(true)}
            />
          </RowGroup>
        </>
      )}
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("ch.newLinkTitle")}
        text={t("ch.newLinkText")}
        action={t("ch.newLinkDo")}
        onConfirm={() =>
          void session.call("channels.resetInvite", { channelId: channel.id }).then(
            (c) => {
              setCode(c)
              toast(t("ch.newLinkDone"))
            },
            (e: Error) => toast(e.message),
          )
        }
      />
    </SidePage>
  )
}
