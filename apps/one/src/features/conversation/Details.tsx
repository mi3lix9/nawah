// What the open chat is, in the shell's side pane: a Room with what it holds and who is in it, or a person's profile.
import { can, type ConversationView, type GroupView, knownMembers, MEMBER_CAP, sameId } from "@nawah/client"
import type { RoomWithUnread } from "@nawah/contracts"
import { useMemo, useState } from "react"
import { closeSide, openGroupSettings, openSide, useAddress } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { openSheet, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Empty, KeepLive, PageList, Row, RowGroup, SkeletonRows, type Tile, Tiles } from "../../ui/index.ts"
import { AskMember, type Asked } from "../group/MemberActions.tsx"
import { detailItems, memberItems } from "../group/memberList.ts"
import { MuteSheet, useNotify } from "../group/MuteSheet.tsx"
import { RoomGlyph } from "../group/RoomIcon.tsx"
import { addWords } from "../group/say.ts"
import { useRoles } from "../group/useRoles.ts"
import { Hero, PersonProfile } from "../profile/PersonProfile.tsx"
import { GroupAvatar } from "../shell/avatars.tsx"
import { openFindIn } from "../shell/findState.ts"
import { MemberLine } from "./MembersPanel.tsx"
import { SideHead, SidePage } from "./SidePage.tsx"

const PHOTO = 72

const RoomTop = ({ view, r, conversationId }: { view: GroupView; r: RoomWithUnread; conversationId: string }) => {
  const { store } = useSessionState()
  const { group } = view
  // One Room alone is its Group.
  const single = view.rooms.length === 1
  const notify = useNotify(group.id, single ? undefined : r)
  const [muting, setMuting] = useState(false)
  const people = view.members.length
  const tiles: ReadonlyArray<Tile> = [
    ...(can(view.myPermissions, "CreateInvites") || can(view.myPermissions, "AddBots")
      ? [
          {
            icon: "userPlus" as const,
            label: addWords(store, group.id),
            onClick: () => openSheet({ _tag: "AddMembers", groupId: group.id }),
          },
        ]
      : []),
    ...(notify
      ? [
          {
            icon: notify.muted ? ("bell" as const) : ("bellOff" as const),
            label: t(notify.muted ? "gs.unmute" : "gs.mute"),
            onClick: () => (notify.muted ? notify.mute(null) : setMuting(true)),
          },
        ]
      : []),
    { icon: "search", label: t("details.search"), onClick: () => openFindIn(conversationId) },
  ]
  return (
    <div className="flex flex-col gap-2 px-3">
      <KeepLive />
      <Hero
        photo={
          single ? (
            <GroupAvatar group={group} size={PHOTO} />
          ) : (
            <span className="flex h-18 w-18 items-center justify-center rounded-card bg-accent-soft text-ink-2">
              <RoomGlyph icon={r.room.icon} kind={r.room.kind} size={36} />
            </span>
          )
        }
        name={single ? group.name : r.room.name}
        sub={single ? t("group.members", { count: people }) : <bdi>{group.name}</bdi>}
      />
      {!single && r.room.topic ? (
        <p className="m-0 px-4 pb-2 text-center text-sub wrap-anywhere text-ink-2">
          <bdi>{r.room.topic}</bdi>
        </p>
      ) : null}
      <Tiles tiles={tiles} />
      <RowGroup>
        <Row icon="image" label={t("media.shared")} onClick={() => openSide({ _tag: "media" })} />
        {/* A forum's page is its Posts: nothing is pinned there, and they are its Threads. */}
        {r.room.kind === "forum" ? null : (
          <>
            <Row icon="pin" label={t("talk.pinnedMessages")} onClick={() => openSide({ _tag: "pins" })} />
            <Row icon="thread" label={t("threads.title")} onClick={() => openSide({ _tag: "threads" })} />
          </>
        )}
        <Row icon="gear" label={t("gs.settings")} onClick={() => openGroupSettings(group.id)} />
      </RowGroup>
      <MuteSheet groupId={group.id} room={single ? undefined : r} open={muting} onClose={() => setMuting(false)} />
    </div>
  )
}

const RoomDetails = ({ room }: { room: ConversationView }) => {
  const { store } = useSessionState()
  const { canDock } = useShell()
  const { side } = useAddress()
  const [asked, setAsked] = useState<Asked | null>(null)
  const { id: conversationId, groupId } = room.conversation
  const roles = useRoles(groupId)
  const view = groupId ? store.groups[groupId] : undefined
  const paged = groupId ? store.pageMembers[groupId] : undefined
  // The server gives as many here; a Room can have more.
  const capped = room.members.people.length + room.members.bots.length >= MEMBER_CAP
  const items = useMemo(
    () =>
      detailItems(
        store,
        memberItems(store, room.members, groupId ? knownMembers(store, groupId) : [], roles, "", capped),
        capped,
      ),
    // Of the store it reads only who is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.members, view?.members, paged, capped, roles, store.presence],
  )
  const r = view?.rooms.find((x) => x.room.conversationId === conversationId)
  const close = () => {
    setUi({ memberCard: null, ...(canDock ? { membersOpen: false } : {}) })
    if (side !== null) closeSide()
  }
  return (
    <div data-details="" className="flex min-h-0 flex-1 flex-col">
      <SideHead title={t("details.title")} closeLabel={t("details.close")} onClose={close} />
      {view && r ? (
        <PageList
          items={items}
          itemKey={(x) => x.key}
          estimatedRowHeight={54}
          overscan={4}
          initialRowCount={20}
          header={<RoomTop view={view} r={r} conversationId={conversationId} />}
          end={
            capped ? (
              <p className="m-0 px-6 py-4 text-meta text-muted">{t("gs.firstMembers", { count: MEMBER_CAP })}</p>
            ) : (
              <div className="h-4" />
            )
          }
          renderItem={(x) => (
            <MemberLine x={x} store={store} conversationId={conversationId} over={!canDock} ask={setAsked} />
          )}
        />
      ) : (
        <SkeletonRows rows={5} photo />
      )}
      {groupId ? <AskMember groupId={groupId} asked={asked} onClose={() => setAsked(null)} /> : null}
    </div>
  )
}

const PersonDetails = ({ view }: { view: ConversationView }) => {
  const { store } = useSessionState()
  const p = view.members.people.find((x) => !sameId(x.person.id, store.me?.person.id))
  return (
    <SidePage title={t("profile.title")}>
      <div data-details="" className="flex flex-col px-3 pb-6">
        {p ? <PersonProfile p={p} beside /> : <Empty icon="user" title={t("profile.gone")} />}
      </div>
    </SidePage>
  )
}

export const Details = ({ conversationId }: { conversationId: string }) => {
  const view = useSessionState().store.conversations[conversationId]
  if (!view)
    return (
      <SidePage title={t("details.title")}>
        <SkeletonRows rows={5} photo />
      </SidePage>
    )
  return view.conversation.kind === "room" ? (
    <RoomDetails key={conversationId} room={view} />
  ) : (
    <PersonDetails key={conversationId} view={view} />
  )
}
