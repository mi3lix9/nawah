// Over a workspace's Rooms: what is new for me, one circle each, and the little stack they fold into beside the search
// once the list scrolls. It is made of the story row's parts (../stories/StoryRow.tsx).
import { type CatchUpItem, newCount, type Store } from "@nawah/client"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Badge, Icon, ScrollRow } from "../../ui/index.ts"
import { Ringed } from "../stories/parts.tsx"
import { Circle, CIRCLE, firstName, Stack, STACKED, STORY_ROW_HEIGHT } from "../stories/StoryRow.tsx"
import { MOST_CIRCLES, openCatchUp, useCatchUp, useCatchUpLoads } from "./data.ts"
import { ChatPhoto, RoomPhoto } from "./photo.tsx"

/** The row's height, for the list that folds it. */
export const CATCH_UP_ROW_HEIGHT = STORY_ROW_HEIGHT

/** What a circle's badge shows, and says. */
const newsOf = (store: Store, item: CatchUpItem) => {
  if (item.kind === "room" || (item.kind === "group" && item.mentioned))
    return { badge: { mention: true }, words: t("common.mentionsYou") }
  if (item.kind === "group")
    return { badge: { count: item.rooms, most: 99 }, words: t("home.roomsNew", { count: item.rooms }) }
  const news = newCount(store, item.page.conversationId)
  if (!news || news.count === 0) return { badge: { dot: true }, words: t("common.unread") }
  const most = news.more ? Math.min(99, news.count - 1) : 99
  return { badge: { count: news.count, most }, words: t("receipt.newMessages", { count: news.count }) }
}

const Photo = ({ item, size }: { item: CatchUpItem; size: number }) => (
  <Ringed
    tone="unseen"
    size={size}
    square={item.kind === "group"}
    render={(s) =>
      item.kind === "room" ? <RoomPhoto room={item.room} size={s} /> : <ChatPhoto row={item.row} size={s} />
    }
  />
)

const Badged = ({ badge, children }: { badge: Partial<Parameters<typeof Badge>[0]>; children: React.ReactNode }) => (
  <span aria-hidden="true" className="relative flex">
    {children}
    <Badge
      {...badge}
      label=""
      place="absolute -end-1 -top-1"
      className={badge.dot ? "h-3.5 w-3.5 border-2 border-bg" : "border-2 border-bg"}
    />
  </span>
)

export const CatchUpRow = () => {
  const { store } = useSessionState()
  const items = useCatchUp()
  useCatchUpLoads(items)
  if (items.length === 0) return null
  return (
    <div className="flex shrink-0 pb-1" data-catch-up="">
      <ScrollRow role="list" aria-label={t("catch.title")} className="gap-1 px-2">
        <Circle
          label={t("catch.on", { count: items.length })}
          name={t("catch.title")}
          strong
          onClick={() => openCatchUp()}
        >
          <Badged badge={{ count: items.length, most: 99 }}>
            <Ringed
              tone="unseen"
              size={CIRCLE}
              render={(s) => (
                <span
                  className="flex items-center justify-center rounded-pill bg-accent text-accent-ink"
                  style={{ width: s, height: s }}
                >
                  <Icon name="play" size={24} />
                </span>
              )}
            />
          </Badged>
        </Circle>
        {items.slice(0, MOST_CIRCLES).map((item) => {
          const { badge, words } = newsOf(store, item)
          return (
            <Circle
              key={item.key}
              label={`${item.name}, ${words}`}
              // A person or a Bot by their first name; a Room's or a Group's first word may say nothing.
              name={item.kind === "chat" ? firstName(item.name) : item.name}
              strong
              onClick={() => openCatchUp(item.key)}
            >
              <Badged badge={badge}>
                <Photo item={item} size={CIRCLE} />
              </Badged>
            </Circle>
          )
        })}
      </ScrollRow>
    </div>
  )
}

/** The folded row: up to three circles over each other. It plays all. */
export const CatchUpStack = ({ shown }: { shown: boolean }) => {
  const items = useCatchUp()
  // In a low window there is no row to do it.
  useCatchUpLoads(items)
  if (!shown || items.length === 0) return null
  return (
    <Stack
      label={t("catch.on", { count: items.length })}
      photos={items.slice(0, 3).map((item) => ({ key: item.key, node: <Photo item={item} size={STACKED} /> }))}
      onClick={() => openCatchUp()}
    />
  )
}
