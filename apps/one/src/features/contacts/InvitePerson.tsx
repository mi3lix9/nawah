// My own link: whoever opens it lands in a chat with me.
import { personInvitePath } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Sheet } from "../../ui/index.ts"
import { InviteLink } from "../channels/InviteLink.tsx"

export const InvitePerson = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const session = useSession()
  return (
    <Sheet open={open} onCancel={onClose} label={t("con.someone")} title={t("con.someone")} className="md:max-w-110">
      <div className="flex flex-col gap-2 px-3 pb-3 [--bubble:var(--field)]">
        <p className="m-0 px-3 pb-1 text-sub text-ink-2">{t("con.linkLead")}</p>
        <InviteLink
          id="me"
          load={() => session.call("people.inviteCode", {})}
          reset={() => session.call("people.resetInvite", {})}
          pathOf={personInvitePath}
          resetLabel={t("con.linkNew")}
          resetText={t("con.linkNewText")}
        />
      </div>
    </Sheet>
  )
}
