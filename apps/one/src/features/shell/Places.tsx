// Where I can go from the search of an open chat, while the chat list isn't beside it: my recent chats and Rooms before
// anything is typed, then the ones whose names have the words.
import { applyGroupGet, eachFew, homeRowKey, homeRowTitle, isHomeGroup, type Store } from "@nawah/client"
import { type ReactNode, useEffect } from "react"
import { navigate, roomHref } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, pressRow } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"
import { RoomGlyph } from "../group/RoomIcon.tsx"
import { hrefOf, RowPhoto } from "./ChatRow.tsx"
import { findAll, type FoundRoom, type Place, recentPlaces, unloadedGroups } from "./find.ts"

const PHOTO = 40

/** Loads the Groups whose Rooms this device doesn't know yet, so they are found too. */
export const useAllRooms = (wanted = true) => {
  const session = useSession()
  useEffect(() => {
    if (!wanted) return
    void eachFew(unloadedGroups(session.getState().store), (groupId) =>
      session
        .call("groups.get", { groupId: groupId as never })
        .then((view) => session.update((s) => applyGroupGet(s, view)))
        .catch(() => {}),
    )
  }, [session, wanted])
}

/** One place: its picture, and its name with the Group it is in. */
export const PlaceLine = ({
  lead,
  hit,
  onClick,
  children,
}: {
  lead: ReactNode
  /** The message it goes to. */
  hit?: string
  onClick: () => void
  children: ReactNode
}) => (
  <li>
    <button
      type="button"
      data-result={hit}
      className={cn(
        "mx-2 flex min-h-13 w-[calc(100%-16px)] items-center gap-3 rounded-control px-2 py-1.5 text-start text-ink",
        pressRow,
        ringInside,
      )}
      onClick={onClick}
    >
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">{children}</span>
    </button>
  </li>
)

export const RoomLead = ({ room }: Pick<FoundRoom, "room">) => (
  <span className="flex w-10 shrink-0 justify-center text-ink-2">
    <RoomGlyph icon={room.icon} kind={room.kind} size={22} />
  </span>
)

const found = (store: Store, query: string): ReadonlyArray<Place> => {
  const { chats, rooms } = findAll(store, query, null)
  return [
    ...rooms.slice(0, 3).map((r) => ({ _tag: "room" as const, ...r })),
    ...chats.flatMap((c) => (c._tag === "chat" ? [{ _tag: "chat" as const, row: c.row }] : [])).slice(0, 3),
  ]
}

/** `here`: the open conversation, which isn't a place to go to. None while my chat list is beside it. */
export const usePlaces = (here: string, query: string): ReadonlyArray<Place> => {
  const { store } = useSessionState()
  const { listShown } = useShell()
  useAllRooms()
  if (listShown) return []
  return (query === "" ? recentPlaces(store) : found(store, query)).filter((p) =>
    p._tag === "room"
      ? p.room.conversationId !== here
      : (p.row.type === "group" ? p.row.singleRoomConversationId : p.row.conversation.id) !== here,
  )
}

/** Chats and Rooms with these words, for a search that looks for something else first. */
export const useFoundPlaces = (query: string): ReadonlyArray<Place> => {
  const { store } = useSessionState()
  const words = query.trim()
  useAllRooms(words !== "")
  return words === "" ? [] : found(store, words)
}

export const Places = ({ places, query, onGo }: { places: ReadonlyArray<Place>; query: string; onGo: () => void }) => {
  const { store } = useSessionState()
  const title = t(query === "" ? "find.recentPlaces" : "find.places")
  const now = Date.now()
  const go = (href: string) => {
    onGo()
    void navigate(href)
  }
  return (
    <section aria-label={title} className="flex shrink-0 flex-col">
      <h2 className="m-0 px-4 pt-2 pb-1 text-meta font-semibold text-muted">{title}</h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {places.map((p) =>
          p._tag === "room" ? (
            <PlaceLine
              key={p.room.id}
              lead={<RoomLead room={p.room} />}
              onClick={() => go(roomHref(p.groupId, p.room.id))}
            >
              <RoomName {...p} company={isHomeGroup(store, p.groupId)} />
            </PlaceLine>
          ) : (
            <PlaceLine
              key={homeRowKey(p.row)}
              lead={<RowPhoto row={p.row} now={now} size={PHOTO} />}
              onClick={() => go(hrefOf(p.row))}
            >
              <span dir="auto" className="truncate text-body">
                {homeRowTitle(p.row)}
              </span>
            </PlaceLine>
          ),
        )}
      </ul>
    </section>
  )
}

/** "general · Nawah Team". A company's main Group goes without saying (`company`). */
export const RoomName = ({
  room,
  group,
  company,
  children,
}: Pick<FoundRoom, "room" | "group"> & { company: boolean; children?: ReactNode }) => (
  <span dir="auto" className="truncate text-body">
    {children ?? room.name}
    {company ? null : <span className="text-muted">{` · ${group}`}</span>}
  </span>
)
