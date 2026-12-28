import type { Channel } from "@nawah/contracts"
import { channelInviteHref } from "../../../app/nav.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Icon } from "../../../ui/index.ts"
import { InviteLink } from "../InviteLink.tsx"
import { SidePage } from "../SidePage.tsx"

export const InvitePage = ({ channel }: { channel: Channel }) => {
  const session = useSession()
  return (
    <SidePage title={t("ch.invitePeople")} deep>
      <div className="flex flex-col items-center gap-2 px-4 pb-3 text-center">
        <Icon name="userPlus" size={36} className="text-accent-text" />
        <p className="m-0 text-body text-balance wrap-anywhere">{t("ch.inviteText", { name: iso(channel.name) })}</p>
      </div>
      <InviteLink
        id={channel.id}
        load={() => session.call("channels.inviteCode", { channelId: channel.id })}
        reset={() => session.call("channels.resetInvite", { channelId: channel.id })}
        pathOf={channelInviteHref}
        resetLabel={t("channel.resetLink")}
        resetText={t("ch.newLinkText")}
      />
    </SidePage>
  )
}
