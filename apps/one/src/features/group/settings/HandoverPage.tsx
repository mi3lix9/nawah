// Group settings › Hand over the Group: its owner picks who owns it next, and is asked once.
import { type GroupView, isHomeGroup } from "@nawah/client"
import { useState } from "react"
import { groupSettingsHref, replace } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Empty, useToast } from "../../../ui/index.ts"
import { reloadGroup } from "../data.ts"
import { addWords } from "../say.ts"
import { MemberFace } from "../MemberFace.tsx"
import { HandPick } from "./HandPick.tsx"
import { Lead, Page } from "./Page.tsx"
import { isOwner } from "./pagesList.ts"
import { useMemberRows } from "./PeoplePick.tsx"

/** `next`: where it leads when the Group has its new owner, for a page that sent me here. */
export const HandoverPage = ({ view, title, next }: { view: GroupView; title?: string; next?: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [find, setFind] = useState("")
  const { rows, loading, failed, retry, more } = useMemberRows(
    view,
    find,
    (m) => m.kind === "person" && m.id !== view.me.memberId,
  )
  const groupId = view.group.id
  const page = { title: title ?? t("gs.handover"), nested: next !== undefined }
  if (!isOwner(view))
    return (
      <Page {...page}>
        <Empty icon="lock" title={t("gs.onlyOwner")} />
      </Page>
    )
  const hand = (personId: string) =>
    session.call("groups.transferOwnership", { groupId, personId: personId as never }).then(
      () => {
        toast(t("gs.handed"))
        void replace(next ?? groupSettingsHref(groupId))
        return reloadGroup(session, groupId)
      },
      (e: Error) => toast(e.message),
    )
  return (
    <Page {...page}>
      <Lead>{t(isHomeGroup(store, groupId) ? "gs.handoverWorkspace" : "gs.handoverLead")}</Lead>
      <HandPick
        find={find}
        onFind={setFind}
        heirs={rows.map((m) => ({ id: m.id, name: m.name, face: <MemberFace m={m} size={36} plain /> }))}
        loading={loading}
        failed={failed}
        retry={retry}
        more={more}
        nobody={
          <Empty
            icon="users"
            title={t("gs.nobodyElse")}
            text={t("gs.nobodyElseText")}
            action={
              <Button variant="main" onClick={() => openSheet({ _tag: "AddMembers", groupId })}>
                {addWords(store, groupId)}
              </Button>
            }
          />
        }
        words={{ failed: t("gs.membersFailed"), confirm: t("gs.handText") }}
        onHand={(m) => void hand(m.id)}
      />
    </Page>
  )
}
