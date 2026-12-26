// Group settings › Members: everyone, by role and by who is here, found by name; a press opens the one.
import type { GroupView } from "@nawah/client"
import * as UI from "one/ui"
import { memo, useMemo, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import {
  BotTag,
  Button,
  Empty,
  Failed,
  Icon,
  KeepLive,
  Row,
  RowGroup,
  SearchPill,
  SkeletonRows,
} from "../../../ui/index.ts"
import { headWords, MemberFace, useMemberLine } from "../MemberFace.tsx"
import { ListCard, ListHead } from "../ListCard.tsx"
import { isMe, type MemberItem, memberItems } from "../memberList.ts"
import { useMembers } from "../members.ts"
import { useRoles } from "../useRoles.ts"
import { MemberSheet } from "./MemberSheet.tsx"
import { allowed, ListPage, Offline } from "./Page.tsx"

/** Drawn once for as long as it says the same: the list moves its window at every few rows. */
const Item = memo(({ x, onOpen }: { x: MemberItem; onOpen: (id: string) => void }) => {
  const { store } = useSessionState()
  const line = useMemberLine()
  return x.kind === "head" ? (
    <ListHead>{headWords(x)}</ListHead>
  ) : (
    <ListCard first={x.first} last={x.last}>
      <Row
        lead={<MemberFace m={x.m} />}
        label={<bdi>{x.m.name}</bdi>}
        {...(x.m.kind === "bot" ? { tag: <BotTag /> } : {})}
        sub={line(x.m)}
        value={isMe(store, x.m) ? t("gs.you") : ""}
        onClick={() => onOpen(x.m.id)}
      />
    </ListCard>
  )
})

export const MembersPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const roles = useRoles(view.group.id)
  const { members, failed, retry } = useMembers(view)
  const [find, setFind] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const items = useMemo(
    () => (members ? memberItems(store, members, view.members, roles, find) : []),
    // Of the store it reads only who is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [members, view.members, roles, find, store.presence],
  )
  const invites = allowed(view, "CreateInvites") || allowed(view, "AddBots")
  const invite = () => openSheet({ _tag: "AddMembers", groupId: view.group.id })
  const search = (
    <div className="mx-auto w-full max-w-column px-3 pb-1">
      <SearchPill label={t("gs.findMember")} value={find} onChange={setFind} />
    </div>
  )
  return (
    <ListPage
      title={t("gs.members")}
      end={
        invites ? (
          <Button variant="main" onClick={invite}>
            <Icon name="userPlus" size={18} />
            {t("gs.inviteShort")}
          </Button>
        ) : null
      }
    >
      {search}
      <div className="mx-auto w-full max-w-column px-3">
        <Offline />
      </div>
      {members === null ? (
        failed ? (
          <Failed title={t("gs.membersFailed")} onRetry={retry} />
        ) : (
          <div className="mx-auto w-full max-w-column px-3">
            <RowGroup>
              <SkeletonRows photo rows={8} label={t("gs.membersLoading")} />
            </RowGroup>
          </div>
        )
      ) : items.length === 0 ? (
        <Empty
          icon="search"
          title={t("gs.nobody")}
          text={t("gs.nobodyText")}
          {...(invites ? { action: <Button onClick={invite}>{t("gs.invite")}</Button> } : {})}
        />
      ) : (
        <UI.VirtualList
          items={items}
          itemKey={(x) => x.key}
          estimatedRowHeight={58}
          overscan={4}
          initialRowCount={20}
          keyboardDismissMode="on-drag"
          style={{ flex: 1 }}
          header={<KeepLive />}
          footer={<div className="h-8" />}
          renderItem={(x) => <Item x={x} onOpen={setOpen} />}
        />
      )}
      <MemberSheet view={view} memberId={open} onClose={() => setOpen(null)} />
    </ListPage>
  )
}
