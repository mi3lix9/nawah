// The Chats tab: my photo, search and New at the top; then stories, what waits for me, my Folders and the chats, which
// scroll together. Only the rows near the screen are drawn. `rail`: its strip of photos. On a company server the same
// list has the company at the top and its Rooms over the chats, and no Folders and no pins.
import {
  channelActivity,
  chatsChannelRows,
  folderById,
  folderRows,
  homeRowActivity,
  homeRowKey,
  isWorkspace,
  workspaceChats,
} from "@nawah/client"
import type { ChannelRow, HomeRow } from "@nawah/contracts"
import * as UI from "one/ui"
import { useLayoutEffect, useRef, useState } from "react"
import { later } from "../../app/later.tsx"
import { useLayout } from "../../app/layout.ts"
import { STRIP } from "../../app/panes.ts"
import { navigate, openConversationId, settingsHref, useAppRoute } from "../../app/nav.ts"
import { channelOfKind, LIST_KINDS, type ListKind, ofKind } from "../../app/select.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { reducedMotion } from "../../motion/index.ts"
import { StoreGate } from "../../session/gate.tsx"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { sameForChat } from "../../session/rowParts.ts"
import { cn, Button, Empty, Failed, Icon, IconButton, KeepLive, Menu, PageList, SkeletonRows } from "../../ui/index.ts"
import { outOfReach, OWN_VIEW } from "../../ui/outOfReach.ts"
import { ChannelListRow } from "../channels/ChannelListRow.tsx"
import { FolderTabs } from "../folders/FolderTabs.tsx"
import { FirstChats, MoreChats } from "../onboarding/FirstChats.tsx"
import { useNow } from "../stories/data.ts"
import { STORY_ROW_HEIGHT, StoryRow, StoryStack } from "../stories/StoryRow.tsx"
import { MyPhotoButton } from "../settings/AccountSheet.tsx"
import { ChatRow } from "./ChatRow.tsx"
import { Company, RailRooms } from "./Company.tsx"
import { useHomeGroup } from "./home.ts"
import { useMuteClock } from "./clock.ts"
import { FindField } from "./FindField.tsx"
import { useListTopBy } from "./listTop.ts"
import { NeedCard, NeedChip } from "./NeedCard.tsx"
import { PickBar, PickHead } from "./Picking.tsx"
import { RequestsCard } from "./Requests.tsx"
import { withoutRequests } from "./requests.ts"
import { FoldHead, GroupRooms } from "./RoomsSidebar.tsx"
import { closeSwiped } from "./SwipeRow.tsx"
import { ConnectionBar, DndBar } from "./StatusBars.tsx"
import { type Rail, TabHeader } from "./TabHeader.tsx"
import { homeTab } from "./tabs.ts"
import { UnderTabs } from "./UnderTabs.tsx"

const FindPage = later(() => import("./FindPage.tsx").then((m) => m.FindPage))

type ListItem =
  | { readonly _tag: "chat"; readonly row: HomeRow; readonly pinned: boolean }
  | { readonly _tag: "channel"; readonly row: ChannelRow }

/** Pinned chats first, then chats and channels by their newest activity. */
export const mergeChannels = (
  rows: ReadonlyArray<{ readonly row: HomeRow; readonly pinned: boolean }>,
  channels: ReadonlyArray<ChannelRow>,
): ReadonlyArray<ListItem> => {
  const pinned = rows.filter((r) => r.pinned).map((r) => ({ _tag: "chat" as const, ...r }))
  const rest: Array<ListItem & { at: number }> = [
    ...rows.filter((r) => !r.pinned).map((r) => ({ _tag: "chat" as const, ...r, at: homeRowActivity(r.row) })),
    ...channels.map((row) => ({ _tag: "channel" as const, row, at: channelActivity(row) })),
  ]
  return [...pinned, ...rest.sort((a, b) => b.at - a.at)]
}

const keyOf = (i: ListItem) => (i._tag === "channel" ? (i.row.channel.id as string) : homeRowKey(i.row))

/** Which chats show, inside the search field. Lit while one is picked. */
const FilterButton = ({ kind, company }: { kind: ListKind; company: boolean }) => (
  <Menu
    label={t("list.show")}
    items={[
      ...LIST_KINDS.filter((k) => !company || k !== "groups").map((k) => ({
        value: k,
        label: t(`listKind.${k}`),
        checked: k === kind,
      })),
      { value: "select", label: t("list.select"), icon: "check", separated: true },
      ...(company ? [] : [{ value: "folders", label: t("folders.edit"), icon: "folder" as const, leads: true }]),
    ]}
    title={{ lead: <Icon name="filter" size={20} className="text-ink-2" />, name: t("list.show") }}
    onPick={(v) =>
      v === "folders"
        ? void navigate(settingsHref("folders"))
        : setUi(v === "select" ? { picking: [] } : { listKind: v as ListKind })
    }
    trigger={
      <IconButton
        label={kind === "all" ? t("filterChats") : `${t("filterChats")}: ${t(`listKind.${kind}`)}`}
        icon="filter"
        className={kind === "all" ? "" : "bg-accent text-accent-ink"}
      />
    }
  />
)

const NewButton = () => (
  <IconButton label={t("newWhat")} icon="compose" className="-me-1 text-ink" onClick={() => setUi({ newOpen: true })} />
)

const showAll = () => setUi({ listKind: "all", folderId: null })

export const HomeList = ({ rail }: { rail: Rail }) => {
  const list = useRef<UI.VirtualListHandle>(null)
  useListTopBy("chats", () => void list.current?.scrollTo({ y: 0, animated: !reducedMotion() }))
  const session = useSession()
  const { store: whole, chats } = useSessionState()
  // Who asks to chat waits in a card of their own, and isn't counted among my chats.
  const store = withoutRequests(whole)
  const company = isWorkspace(store)
  const view = useHomeGroup()
  const [folded, setFolded] = useState(false)
  const route = useAppRoute()
  const { size, panes, height } = useLayout()
  const single = panes === 1
  const short = size === "short"
  const rowHeight = short ? 52 : single ? 72 : 66
  const finding = useUi((u) => u.find !== null)
  const picking = useUi((u) => u.picking)
  const asked = useUi((u) => u.listKind)
  const kind = company && asked === "groups" ? "all" : asked
  const picked = useUi((u) => u.folderId)
  const firstRun = useUi((u) => u.firstRun)
  /** How far down the list is: past the stories their stack stands in the header, and much further a way back up. */
  const [far, setFar] = useState(0)
  const tick = useNow()
  const now = Math.max(tick, useMuteClock(store.home))
  // A Folder deleted elsewhere falls back to All chats. The strip has no Folders: it shows all.
  const folderId = rail || company ? null : (folderById(store, picked)?.id ?? null)
  /** Everyone's chats; the company's own Group stands over them, as its Rooms. */
  const mine = company ? workspaceChats(store).map((row) => ({ row, pinned: false })) : folderRows(store, folderId, now)
  const rows = mine.filter(({ row }) => rail || ofKind(row, kind))
  const channels = picking ? [] : chatsChannelRows(store, folderId, now).filter((r) => rail || channelOfKind(r, kind))
  const all = mergeChannels(rows, channels)
  const shut = company && folded && !rail && !picking
  const items = shut ? [] : all
  const open = openConversationId(route, store, single)
  const isActive = (row: HomeRow) =>
    row.type === "group"
      ? (route._tag === "Group" || route._tag === "Room" || route._tag === "GroupChannel") &&
        route.groupId === row.group.id
      : open === row.conversation.id
  const me = store.me
  const plain = !rail && !picking
  const few = plain && !company && store.home.length <= 1
  const nav = useRef<HTMLElement | null>(null)
  const some = items.length > 0
  // The rows' own box is the list; what stands over them isn't in it. (Web: One draws that box and gives it no role.)
  useLayoutEffect(() => {
    const box = nav.current?.querySelector?.("[data-one-list-key]")?.parentElement
    if (!some || !box?.setAttribute) return
    box.setAttribute("role", "list")
    return () => box.removeAttribute("role")
  }, [some, chats])

  const top = plain ? (
    <>
      {short || store.home.length === 0 ? null : <StoryRow folded={false} />}
      {short ? null : <NeedCard />}
      <RequestsCard now={now} />
      {/* In a low window it stands in the Folder tabs' row, where there is one. */}
      {(few || company) && short ? (
        <div className="flex px-3">
          <NeedChip />
        </div>
      ) : null}
      {few || company ? null : (
        <FolderTabs
          store={store}
          folderId={folderId}
          unread={kind === "unread"}
          now={now}
          before={short ? <NeedChip /> : null}
        />
      )}
      {company && view ? (
        <div className={single ? "px-1" : undefined}>
          <GroupRooms view={view} />
          <div className="px-2 pt-2">
            <FoldHead name={t("tabs.chats")} folded={folded} toggle={() => setFolded((f) => !f)} />
          </div>
        </div>
      ) : null}
      {kind === "all" || (kind === "unread" && !company) ? null : (
        <div className="mx-3 mb-2 flex min-h-hit items-center rounded-control bg-field ps-4 text-sub text-ink-2">
          <span role="status" className="min-w-0 flex-1">
            {t("list.showing", { kind: t(`listKind.${kind}`) })}
          </span>
          <Button variant="ghost" className="text-accent-text" onClick={showAll}>
            {t("list.showAll")}
          </Button>
        </div>
      )}
    </>
  ) : rail && company && view ? (
    <RailRooms view={view} open={open} />
  ) : null

  const empty =
    chats === "failed" && rail ? (
      // The strip has no room for words. It clips the list, which is laid out at its full width.
      <div className="flex justify-center py-2" style={{ width: STRIP }}>
        <IconButton label={t("list.retry")} icon="offline" onClick={session.reload} />
      </div>
    ) : chats === "failed" ? (
      <Failed title={t("list.failed")} text={t("list.failedText")} onRetry={session.reload} />
    ) : shut ? null : company && mine.length === 0 ? (
      <p className="rail-fade m-0 px-4 py-2 text-sub text-muted">{t("ws.noChats")}</p>
    ) : store.home.length === 0 ? (
      // With one pane the ways to someone are here; beside a list they are the page.
      single && me ? (
        <FirstChats />
      ) : (
        <p className="m-0 px-6 py-10 text-center text-sub text-muted">{t("first.here")}</p>
      )
    ) : (
      <Empty
        icon="filter"
        title={t("list.nothing")}
        text={t("list.nothingText")}
        action={
          <Button variant="main" onClick={showAll}>
            {t("list.showAll")}
          </Button>
        }
      />
    )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {picking && !rail ? (
        <PickHead count={picking.length} />
      ) : (
        <TabHeader
          titled={company}
          title={company && view ? <Company view={view} /> : homeTab(store).label}
          rail={rail}
          lead={finding || company ? null : <MyPhotoButton />}
          action={
            finding ? null : (
              <>
                <StoryStack shown={store.home.length > 0 && (short || far > STORY_ROW_HEIGHT)} />
                {company ? <MyPhotoButton /> : null}
                <NewButton />
              </>
            )
          }
        >
          <FindField trailing={<FilterButton kind={kind} company={company} />} />
        </TabHeader>
      )}
      {finding ? <FindPage now={now} /> : null}
      {/* Under the search the list stays, with its place. */}
      <div
        className={cn(OWN_VIEW, finding ? "invisible absolute inset-0 opacity-0" : "flex min-h-0 flex-1 flex-col")}
        {...outOfReach(finding)}
      >
        {rail ? null : <DndBar />}
        {rail ? null : <ConnectionBar />}
        {chats === "loading" ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            <SkeletonRows rows={9} photo label={t("list.loading")} />
          </div>
        ) : (
          <nav ref={nav} aria-label={homeTab(store).label} className="flex min-h-0 flex-1 flex-col">
            <PageList
              ref={list}
              items={items}
              itemKey={keyOf}
              estimatedRowHeight={rowHeight}
              overscan={6}
              // What fits under the search and the stories; the others come once those are there.
              initialRowCount={Math.min(14, Math.ceil(Math.max(0, height - 160) / rowHeight))}
              header={
                <>
                  <KeepLive />
                  {top}
                </>
              }
              empty={empty}
              end={
                <>
                  {plain &&
                  !company &&
                  kind === "all" &&
                  folderId === null &&
                  firstRun !== null &&
                  firstRun === me?.person.id ? (
                    <MoreChats />
                  ) : few && store.home.length === 1 ? (
                    <div className="flex flex-col items-center gap-1 p-6 text-center text-sub text-muted">
                      {t("list.oneHint")}
                      <Button variant="ghost" className="text-accent-text" onClick={() => setUi({ newOpen: true })}>
                        {t("list.another")}
                      </Button>
                    </div>
                  ) : (
                    <div className="h-3" />
                  )}
                  <UnderTabs />
                </>
              }
              style={{ scrollbarWidth: single ? "none" : "thin" }}
              onScrollOffsetChange={(y) => {
                closeSwiped()
                // Only the two edges matter: no drawing for every step.
                const at = y > 900 ? 900 : y > STORY_ROW_HEIGHT ? STORY_ROW_HEIGHT + 1 : 0
                if (at !== far) setFar(at)
              }}
              // Only the rows near the screen exist: each says which one it is, of how many.
              renderItem={(item, i) => (
                <div role="listitem" aria-setsize={items.length} aria-posinset={i + 1}>
                  {item._tag === "channel" ? (
                    <ChannelListRow
                      row={item.row}
                      from="chats"
                      badge
                      active={route._tag === "Channel" && route.channelId === item.row.channel.id}
                    />
                  ) : (
                    <StoreGate of={item.row} same={sameForChat}>
                      <ChatRow
                        row={item.row}
                        active={isActive(item.row)}
                        pinned={item.pinned}
                        folderId={folderId}
                        now={now}
                        touch={!rail}
                        picked={picking && !rail ? picking.includes(homeRowKey(item.row)) : null}
                      />
                    </StoreGate>
                  )}
                </div>
              )}
            />
          </nav>
        )}
        {far >= 900 && plain ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              className="pointer-events-auto bg-bg shadow-(--shadow)"
              onClick={() => void list.current?.scrollTo({ y: 0, animated: !reducedMotion() })}
            >
              <Icon name="chevronDown" size={18} className="rotate-180" />
              {t("list.toTop")}
            </Button>
          </div>
        ) : null}
        {picking && !rail ? <PickBar rows={store.home} picked={picking} folderId={folderId} now={now} /> : null}
      </div>
    </div>
  )
}
