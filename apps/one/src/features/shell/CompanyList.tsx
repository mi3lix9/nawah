// The company tab of a workspace (specs/workspace-groups/SPEC.md §3): the company and its menu, search and New at the
// top, then the main Group's Sections and Rooms. `rail`: its strip of Rooms. The other tab's list is ./HomeList.tsx.
import type { GroupView } from "@nawah/client"
import type * as UI from "one/ui"
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react"
import { later } from "../../app/later.tsx"
import { useLayout, useMobile } from "../../app/layout.ts"
import { openConversationId, useAppRoute } from "../../app/nav.ts"
import { STRIP } from "../../app/panes.ts"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { reducedMotion } from "../../motion/index.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  Empty,
  Failed,
  IconButton,
  KeepLive,
  Menu,
  PageList,
  Skeleton,
  SkeletonRows,
} from "../../ui/index.ts"
import { outOfReach, OWN_VIEW } from "../../ui/outOfReach.ts"
import { CATCH_UP_ROW_HEIGHT, CatchUpRow, CatchUpStack } from "../catchup/CatchUpRow.tsx"
import { ChangeNotice } from "../policies/ChangeNotice.tsx"
import { useNow } from "../stories/data.ts"
import { Company, RailRooms } from "./Company.tsx"
import { FindField } from "./FindField.tsx"
import { useCompany } from "./home.ts"
import { NewButton } from "./HomeList.tsx"
import { useListTopBy } from "./listTop.ts"
import { roomItems } from "./roomItems.ts"
import { useFolds, useRoomItem } from "./RoomsSidebar.tsx"
import { ConnectionBar, DndBar } from "./StatusBars.tsx"
import { type Rail, TabHeader } from "./TabHeader.tsx"
import { companyTab } from "./tabs.ts"
import { UnderTabs } from "./UnderTabs.tsx"

const FindPage = later(() => import("./FindPage.tsx").then((m) => m.FindPage))

const KINDS = ["all", "unread", "mentions"] as const
type Kind = (typeof KINDS)[number]

/** The Group with only the Rooms of this kind, and no Section without one. */
export const onlyRooms = (view: GroupView, kind: Kind): GroupView => {
  if (kind === "all") return view
  const rooms = view.rooms.filter((r) => r.mentioned || (kind === "unread" && r.unread))
  return {
    ...view,
    rooms,
    channelLinks: [],
    sections: view.sections.filter((s) => rooms.some((r) => r.room.sectionId === s.id)),
  }
}

const FilterButton = ({ kind, pick }: { kind: Kind; pick: (kind: Kind) => void }) => (
  <Menu
    label={t("ws.showRooms")}
    items={KINDS.map((k) => ({ value: k, label: t(`listKind.${k}`), checked: k === kind }))}
    onPick={(v) => pick(v as Kind)}
    trigger={
      <IconButton
        label={kind === "all" ? t("ws.filterRooms") : `${t("ws.filterRooms")}: ${t(`listKind.${kind}`)}`}
        icon="filter"
        className={kind === "all" ? "" : "bg-accent text-accent-ink"}
      />
    }
  />
)

/** `on`: it is the open tab's; else it only keeps its place. */
export const CompanyList = ({ rail, on }: { rail: Rail; on: boolean }) => {
  const session = useSession()
  const { store, chats } = useSessionState()
  const { view, failed, retry } = useCompany()
  const finding = useUi((u) => u.find !== null) && on
  const now = useNow()
  const route = useAppRoute()
  const single = useMobile()
  const [kind, setKind] = useState<Kind>("all")
  const short = useLayout().size === "short"
  /** The Catch up row is scrolled away. */
  const [past, setPast] = useState(false)
  const label = companyTab(store).label
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <TabHeader
        titled
        title={view ? <Company view={view} /> : label}
        rail={rail}
        action={
          finding ? null : (
            <>
              {/* Mounted in a low window too, where it stands for the row. */}
              <CatchUpStack shown={short || past} />
              <NewButton />
            </>
          )
        }
      >
        <FindField off={!on} trailing={<FilterButton kind={kind} pick={setKind} />} />
      </TabHeader>
      {finding ? <FindPage now={now} /> : null}
      {/* Under the search the list stays, with its place. */}
      <div
        className={cn(OWN_VIEW, finding ? "invisible absolute inset-0 opacity-0" : "flex min-h-0 flex-1 flex-col")}
        {...outOfReach(finding)}
      >
        {rail ? null : <DndBar />}
        {rail ? null : <ConnectionBar />}
        <ChangeNotice now={now} rail={rail !== null} />
        {view ? (
          rail ? (
            <nav aria-label={label} className="min-h-0 flex-1 overflow-y-auto" style={{ scrollbarWidth: "none" }}>
              <RailRooms view={view} open={openConversationId(route, store, single)} />
            </nav>
          ) : (
            <Rooms
              key={view.group.id}
              view={view}
              label={label}
              kind={kind}
              showAll={() => setKind("all")}
              top={short ? null : <CatchUpRow />}
              onScroll={(y) => setPast(y > CATCH_UP_ROW_HEIGHT)}
            />
          )
        ) : failed || chats === "failed" ? (
          rail ? (
            <div className="flex justify-center py-2" style={{ width: STRIP }}>
              <IconButton
                label={t("list.retry")}
                icon="offline"
                onClick={chats === "failed" ? session.reload : retry}
              />
            </div>
          ) : (
            <Failed title={t("gs.roomsFailed")} onRetry={chats === "failed" ? session.reload : retry} />
          )
        ) : rail ? (
          <div className="flex flex-col items-center gap-2 py-1" style={{ width: STRIP }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-10" />
            ))}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden">
            <SkeletonRows rows={9} label={t("gs.roomsLoading")} />
          </div>
        )}
      </div>
    </div>
  )
}

const Rooms = ({
  view,
  label,
  kind,
  showAll,
  top,
  onScroll,
}: {
  view: GroupView
  label: string
  kind: Kind
  showAll: () => void
  /** First in what scrolls, over the Rooms. */
  top: ReactNode
  onScroll: (y: number) => void
}): ReactNode => {
  const { store } = useSessionState()
  const list = useRef<UI.VirtualListHandle>(null)
  useListTopBy("company", () => void list.current?.scrollTo({ y: 0, animated: !reducedMotion() }))
  // It starts at the top, also when the closed list opens again.
  useLayoutEffect(() => onScroll(0), [])
  const single = useMobile()
  const { folded, toggle } = useFolds(view)
  const { draw, sheet } = useRoomItem(view, toggle)
  const { channels } = store.server.rules
  const items = useMemo(
    () => roomItems(onlyRooms(view, kind), { folded, find: "", channels }),
    [view, kind, folded, channels],
  )
  return (
    <nav aria-label={label} className="flex min-h-0 flex-1 flex-col">
      <PageList
        ref={list}
        items={items}
        itemKey={(x) => x.key}
        estimatedRowHeight={48}
        overscan={4}
        initialRowCount={24}
        keyboardDismissMode="on-drag"
        style={{ scrollbarWidth: single ? "none" : "thin" }}
        renderItem={draw}
        onScrollOffsetChange={onScroll}
        header={
          <>
            <KeepLive />
            {top}
          </>
        }
        empty={
          <Empty
            icon="filter"
            title={t("ws.noRooms")}
            action={
              kind === "all" ? null : (
                <Button variant="main" onClick={showAll}>
                  {t("list.showAll")}
                </Button>
              )
            }
          />
        }
        end={
          <>
            <div className="h-3" />
            <UnderTabs />
          </>
        }
      />
      {sheet}
    </nav>
  )
}
