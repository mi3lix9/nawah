// The Chats tab: my photo, search and New at the top; then stories, what waits for me, my Folders and the chats, which
// scroll together. Only the rows near the screen are drawn. `rail`: its strip of photos.
import {
  channelActivity,
  chatsChannelRows,
  folderById,
  folderRows,
  homeRowActivity,
  homeRowKey,
  presenceOf,
} from "@nawah/client"
import type { ChannelRow, HomeRow } from "@nawah/contracts"
import * as UI from "one/ui"
import { useMemo, useRef, useState } from "react"
import { useLayout } from "../../app/layout.ts"
import { openConversationId, useAppRoute } from "../../app/nav.ts"
import { channelOfKind, LIST_KINDS, type ListKind, myStatus, ofKind } from "../../app/select.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { reducedMotion } from "../../motion/index.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Failed, Icon, IconButton, KeepLive, Menu, SkeletonRows } from "../../ui/index.ts"
import { ChannelListRow } from "../channels/ChannelListRow.tsx"
import { FolderTabs } from "../folders/FolderTabs.tsx"
import { FirstChats, MoreChats } from "../onboarding/FirstChats.tsx"
import { useNow } from "../stories/data.ts"
import { STORY_ROW_HEIGHT, StoryRow, StoryStack } from "../stories/StoryRow.tsx"
import { AccountButton } from "./AccountMenu.tsx"
import { ChatRow } from "./ChatRow.tsx"
import { useMuteClock } from "./clock.ts"
import { FindPage } from "./FindPage.tsx"
import { FindField } from "./FindField.tsx"
import { useListTopBy } from "./listTop.ts"
import { NeedCard, NeedChip } from "./NeedCard.tsx"
import { PickBar, PickHead } from "./Picking.tsx"
import { RequestsCard } from "./Requests.tsx"
import { asksMe, requestsOf } from "./requests.ts"
import { closeSwiped } from "./SwipeRow.tsx"
import { ConnectionBar, DndBar } from "./StatusBars.tsx"
import { type Rail, TabHeader } from "./TabHeader.tsx"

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
const FilterButton = ({ kind }: { kind: ListKind }) => (
  <Menu
    label={t("list.show")}
    items={[
      ...LIST_KINDS.map((k) => ({ value: k, label: t(`listKind.${k}`), checked: k === kind })),
      { value: "select", label: t("list.select"), icon: "check", separated: true },
    ]}
    onPick={(v) => setUi(v === "select" ? { picking: [] } : { listKind: v as ListKind })}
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
  const store = useMemo(
    () => (requestsOf(whole).length === 0 ? whole : { ...whole, home: whole.home.filter((r) => !asksMe(whole, r)) }),
    [whole],
  )
  const route = useAppRoute()
  const { size, panes } = useLayout()
  const single = panes === 1
  const short = size === "short"
  const finding = useUi((u) => u.find !== null)
  const picking = useUi((u) => u.picking)
  const kind = useUi((u) => u.listKind)
  const picked = useUi((u) => u.folderId)
  const firstRun = useUi((u) => u.firstRun)
  /** How far down the list is: past the stories their stack stands in the header, and much further a way back up. */
  const [far, setFar] = useState(0)
  const tick = useNow()
  const now = Math.max(tick, useMuteClock(store.home))
  // A Folder deleted elsewhere falls back to All chats. The strip has no Folders: it shows all.
  const folderId = rail ? null : (folderById(store, picked)?.id ?? null)
  const rows = folderRows(store, folderId, now).filter(({ row }) => rail || ofKind(row, kind))
  const channels = picking ? [] : chatsChannelRows(store, folderId, now).filter((r) => rail || channelOfKind(r, kind))
  const items = mergeChannels(rows, channels)
  const open = openConversationId(route, store, single)
  const isActive = (row: HomeRow) =>
    row.type === "group"
      ? (route._tag === "Group" || route._tag === "Room" || route._tag === "GroupChannel") &&
        route.groupId === row.group.id
      : open === row.conversation.id
  const me = store.me
  const plain = !rail && !picking
  const few = plain && store.home.length <= 1

  const top = plain ? (
    <>
      {short || store.home.length === 0 ? null : <StoryRow folded={false} />}
      {short ? null : <NeedCard />}
      <RequestsCard now={now} />
      {few ? null : (
        <FolderTabs
          store={store}
          folderId={folderId}
          unread={kind === "unread"}
          now={now}
          before={short ? <NeedChip /> : null}
        />
      )}
      {kind === "all" || kind === "unread" ? null : (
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
  ) : null

  const empty =
    chats === "failed" ? (
      <Failed title={t("list.failed")} text={t("list.failedText")} onRetry={session.reload} />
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
          title={t("tabs.chats")}
          rail={rail}
          lead={
            finding || !me ? null : <AccountButton me={me} dnd={myStatus(store, me).dnd} dot={presenceOf(store, me)} />
          }
          action={
            finding ? null : (
              <>
                <StoryStack shown={short || far > STORY_ROW_HEIGHT} />
                <NewButton />
              </>
            )
          }
        >
          <FindField trailing={<FilterButton kind={kind} />} />
        </TabHeader>
      )}
      {finding ? <FindPage now={now} /> : null}
      {/* Under the search the list stays, with its place. */}
      <div
        className={finding ? "invisible absolute inset-0 opacity-0" : "flex min-h-0 flex-1 flex-col"}
        inert={finding}
      >
        {rail ? null : <DndBar />}
        {rail ? null : <ConnectionBar />}
        {chats === "loading" ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            <SkeletonRows rows={9} photo label={t("list.loading")} />
          </div>
        ) : (
          <nav aria-label={t("tabs.chats")} className="flex min-h-0 flex-1 flex-col">
            <UI.VirtualList
              ref={list}
              items={items}
              itemKey={keyOf}
              estimatedRowHeight={short ? 52 : single ? 72 : 66}
              overscan={6}
              initialRowCount={14}
              header={
                <>
                  <KeepLive />
                  {top}
                </>
              }
              empty={empty}
              footer={
                plain && kind === "all" && folderId === null && firstRun !== null && firstRun === me?.person.id ? (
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
                )
              }
              style={{ flex: 1, scrollbarWidth: single ? "none" : "thin" }}
              onScrollOffsetChange={(y) => {
                closeSwiped()
                // Only the two edges matter: no drawing for every step.
                const at = y > 900 ? 900 : y > STORY_ROW_HEIGHT ? STORY_ROW_HEIGHT + 1 : 0
                if (at !== far) setFar(at)
              }}
              renderItem={(item) =>
                item._tag === "channel" ? (
                  <ChannelListRow
                    row={item.row}
                    from="chats"
                    badge
                    active={route._tag === "Channel" && route.channelId === item.row.channel.id}
                  />
                ) : (
                  <ChatRow
                    row={item.row}
                    active={isActive(item.row)}
                    pinned={item.pinned}
                    folderId={folderId}
                    now={now}
                    touch={!rail}
                    picked={picking && !rail ? picking.includes(homeRowKey(item.row)) : null}
                  />
                )
              }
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
