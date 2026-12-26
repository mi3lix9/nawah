import type { GroupView } from "@nawah/client"
import { t } from "../../../i18n.ts"
import { InviteCard } from "../InviteCard.tsx"
import { Page } from "./Page.tsx"

/** Group settings › Invite link. The links others made go under it once the server lists them. */
export const InvitePage = ({ view }: { view: GroupView }) => (
  <Page title={t("gs.inviteLink")}>
    <InviteCard groupId={view.group.id} />
  </Page>
)
