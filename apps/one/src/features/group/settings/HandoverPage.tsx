// Group settings › Hand over the Group: its owner picks who owns it next, and is asked once.
import { type GroupView, isHomeGroup } from "@nawah/client"
import { useState } from "react"
import { groupSettingsHref, replace } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Choice, Confirm, Empty, Row, RowGroup, SearchPill, Section, useToast } from "../../../ui/index.ts"
import { reloadGroup } from "../data.ts"
import { addWords } from "../say.ts"
import { MemberFace } from "../MemberFace.tsx"
import type { Member } from "../memberList.ts"
import { Lead, Page, Waiting } from "./Page.tsx"
import { isOwner } from "./pagesList.ts"
import { useMemberRows } from "./PeoplePick.tsx"

const PART = 40

export const HandoverPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [find, setFind] = useState("")
  const [shown, setShown] = useState(PART)
  const [asked, setAsked] = useState<Member | null>(null)
  const { rows, loading, failed, retry, more } = useMemberRows(
    view,
    find,
    (m) => m.kind === "person" && m.id !== view.me.memberId,
  )
  const groupId = view.group.id
  if (!isOwner(view))
    return (
      <Page title={t("gs.handover")}>
        <Empty icon="lock" title={t("gs.onlyOwner")} />
      </Page>
    )
  const hand = () =>
    asked &&
    session.call("groups.transferOwnership", { groupId, personId: asked.id as never }).then(
      () => {
        toast(t("gs.handed"))
        void replace(groupSettingsHref(groupId))
        return reloadGroup(session, groupId)
      },
      (e: Error) => toast(e.message),
    )
  return (
    <Page title={t("gs.handover")}>
      <Lead>{t(isHomeGroup(store, groupId) ? "gs.handoverWorkspace" : "gs.handoverLead")}</Lead>
      {loading ? (
        <Waiting failed={failed} title={t("gs.membersFailed")} retry={retry} />
      ) : rows.length === 0 && find === "" ? (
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
      ) : (
        <>
          <SearchPill label={t("gs.findMember")} value={find} onChange={setFind} />
          {rows.length === 0 ? <Empty icon="search" title={t("gs.nobody")} text={t("gs.tryAnother")} /> : null}
          {rows.length === 0 && !more ? null : (
            <Section title={t("gs.whoTakes")}>
              <Choice
                label={t("gs.whoTakes")}
                value={asked?.id ?? null}
                options={rows.slice(0, shown).map((m) => ({
                  value: m.id,
                  label: m.name,
                  lead: <MemberFace m={m} size={36} plain />,
                }))}
                onPick={(id) => setAsked(rows.find((m) => m.id === id) ?? null)}
              />
              {rows.length > shown || more ? (
                <RowGroup>
                  <Row
                    tone="accent"
                    label={
                      rows.length > shown
                        ? t("gs.showAll", { count: Math.min(PART, rows.length - shown) })
                        : t("gs.showMore")
                    }
                    onClick={() => {
                      setShown(shown + PART)
                      if (rows.length < shown + PART) more?.()
                    }}
                  />
                </RowGroup>
              ) : null}
            </Section>
          )}
        </>
      )}
      <HandConfirm asked={asked} onClose={() => setAsked(null)} onConfirm={() => void hand()} />
    </Page>
  )
}

const HandConfirm = ({
  asked,
  onClose,
  onConfirm,
}: {
  asked: Member | null
  onClose: () => void
  onConfirm: () => void
}) => (
  <Confirm
    open={asked !== null}
    onClose={onClose}
    title={t("gs.handTitle", { name: iso(asked?.name ?? "") })}
    text={t("gs.handText")}
    action={t("gs.handDo")}
    danger={false}
    onConfirm={onConfirm}
  />
)
