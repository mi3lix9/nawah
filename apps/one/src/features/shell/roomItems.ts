// An open Group's list of Rooms as rows to scroll: headings, Rooms and linked Channels. Pure.
import { type GroupView, orderedRooms } from "@nawah/client"
import type { ChannelLink, RoomWithUnread, Section } from "@nawah/contracts"

export type RoomItem =
  | {
      readonly kind: "head"
      readonly key: string
      readonly section: Section | null
      readonly folded: boolean
      readonly unread: boolean
    }
  | { readonly kind: "room"; readonly key: string; readonly r: RoomWithUnread }
  | { readonly kind: "channel"; readonly key: string; readonly link: ChannelLink }

/** From here on the list is a long one: it has a search, and its unread Rooms stand together at the top. */
export const MANY_ROOMS = 25

/** The fold of the unread Rooms' own heading. */
export const UNREAD = "unread"

export const roomItems = (
  view: GroupView,
  o: {
    /** Folded headings, by Section id or UNREAD. */
    readonly folded: ReadonlySet<string>
    readonly find: string
    readonly channels: boolean
  },
): ReadonlyArray<RoomItem> => {
  const q = o.find.trim().toLowerCase()
  const rooms = orderedRooms(view)
  const matching = rooms.filter((r) => r.room.name.toLowerCase().includes(q))
  const links = o.channels ? view.channelLinks.filter((l) => l.channel.name.toLowerCase().includes(q)) : []
  const items: Array<RoomItem> = []
  const unread = rooms.filter((r) => r.unread || r.mentioned)
  if (q === "" && rooms.length >= MANY_ROOMS && unread.length > 0) {
    const folded = o.folded.has(UNREAD)
    items.push({ kind: "head", key: UNREAD, section: null, folded, unread: false })
    if (!folded) for (const r of unread) items.push({ kind: "room", key: `${UNREAD}:${r.room.id}`, r })
  }
  const add = (sectionId: string | null) => {
    for (const r of matching) if (r.room.sectionId === sectionId) items.push({ kind: "room", key: r.room.id, r })
    for (const l of links)
      if (l.sectionId === sectionId) items.push({ kind: "channel", key: `ch-${l.channelId}`, link: l })
  }
  add(null)
  for (const section of view.sections) {
    const holds = [...matching.map((r) => r.room), ...links].some((x) => x.sectionId === section.id)
    // A search opens every Section, and leaves out the ones without a match.
    if (q !== "" && !holds) continue
    const folded = q === "" && o.folded.has(section.id)
    items.push({
      kind: "head",
      key: `s-${section.id}`,
      section,
      folded,
      unread: folded && unread.some((r) => r.room.sectionId === section.id),
    })
    if (!folded) add(section.id)
  }
  return items
}

/** A long list opens with only its first Section unfolded. */
export const foldedAtFirst = (view: GroupView): ReadonlySet<string> =>
  new Set(view.rooms.length >= MANY_ROOMS ? view.sections.slice(1).map((s) => s.id as string) : [])
