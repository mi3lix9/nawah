// Group settings › Members: everyone, by role and by who is here, found by name; a press opens the one.
import { type GroupView, knownMembers } from "@nawah/client"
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
  PageList,
  Row,
  RowGroup,
  SearchPill,
  SkeletonRows,
} from "../../../ui/index.ts"
import { headWords, MemberFace, useMemberLine } from "../MemberFace.tsx"
import { ListCard, ListHead } from "../ListCard.tsx"
import { isMe, type Member, type MemberItem, memberItems, pageItems } from "../memberList.ts"
import { isLarge, useMemberPages, useMembers } from "../members.ts"
import { addWord, addWords } from "../say.ts"
import { RoleTag } from "../RoleTag.tsx"
import { useRoles } from "../useRoles.ts"
import { MemberSheet } from "./MemberSheet.tsx"
import { allowed, ListPage, Offline } from "./Page.tsx"

const tagOf = (m: Member) =>
  m.kind === "bot" ? { tag: <BotTag /> } : m.tagged && m.role !== "member" ? { tag: <RoleTag role={m.role} /> } : {}

/** Drawn once for as long as it says the same: the list moves its window at every few rows. */
const Item = memo(({ x, onOpen }: { x: MemberItem; onOpen: (m: Member) => void }) => {
  const { store } = useSessionState()
  const line = useMemberLine()
  return x.kind === "head" ? (
    <ListHead>{headWords(x)}</ListHead>
  ) : (
    <ListCard first={x.first} last={x.last}>
      <Row
        lead={<MemberFace m={x.m} />}
        label={<bdi>{x.m.name}</bdi>}
        {...tagOf(x.m)}
        sub={line(x.m)}
        value={isMe(store, x.m) ? t("gs.you") : ""}
        onClick={() => onOpen(x.m)}
      />
    </ListCard>
  )
})

export const MembersPage = ({ view }: { view: GroupView }) => {
  const { store } = useSessionState()
  const roles = useRoles(view.group.id)
  const all = useMembers(view)
  const [find, setFind] = useState("")
  const [open, setOpen] = useState<Member | null>(null)
  const large = isLarge(view)
  const pages = useMemberPages(view, find, large)
  const { failed, retry } = large ? pages : all
  const members = large ? (pages.found?.people ?? null) : all.members
  const items = useMemo(
    () =>
      members === null
        ? []
        : large
          ? pageItems(store, members, knownMembers(store, view.group.id), pages.found!.order, pages.found!.total)
          : memberItems(store, members, view.members, roles, find),
    // Of the store it reads only who is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      members,
      pages.found,
      large,
      view.members,
      store.pageMembers[view.group.id],
      roles,
      large ? "" : find,
      store.presence,
    ],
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
          <Button variant="main" className="text-choice max-[359px]:px-3" onClick={invite}>
            <Icon name="userPlus" size={18} />
            {addWord(store, view.group.id)}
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
          {...(invites ? { action: <Button onClick={invite}>{addWords(store, view.group.id)}</Button> } : {})}
        />
      ) : (
        <PageList
          items={items}
          itemKey={(x) => x.key}
          estimatedRowHeight={58}
          overscan={4}
          initialRowCount={20}
          onEndReached={large ? pages.loadMore : () => {}}
          keyboardDismissMode="on-drag"
          header={<KeepLive />}
          footer={<div className="h-8" />}
          renderItem={(x) => <Item x={x} onOpen={setOpen} />}
        />
      )}
      <MemberSheet view={view} member={open} onClose={() => setOpen(null)} />
    </ListPage>
  )
}
