// `/cj/<code>`: what an invite link opens, with Join.
import { channelRowById } from "@nawah/client"
import type { ChannelPreview } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { channelHref, navigate, replace, homeHref } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, SkeletonRows } from "../../ui/index.ts"
import { useChannelActions } from "./data.ts"
import { PreviewCard } from "./PreviewCard.tsx"

export const ChannelInvitePane = ({ code }: { code: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = useChannelActions()
  const [p, setP] = useState<ChannelPreview | null | "none">(null)
  useEffect(() => {
    session.call("channels.previewInvite", { code }).then(setP, () => setP("none"))
  }, [session, code])
  if (p === null) return <SkeletonRows rows={3} />
  if (p === "none")
    return (
      <Empty
        alert
        icon="link"
        title={t("channel.inviteGone")}
        action={
          <Button variant="main" onClick={() => void replace(homeHref)}>
            {t("common.backToChats")}
          </Button>
        }
      />
    )
  const open = () => void navigate(channelHref(p.channel.id))
  const mine = channelRowById(store, p.channel.id)?.membership != null
  return (
    <div className="m-auto w-full max-w-105 p-4">
      <PreviewCard
        p={p}
        onJoin={mine ? null : () => act.startJoin(p.channel.id, code)}
        onLook={mine || p.channel.visibility === "public" ? open : null}
      />
    </div>
  )
}
