// Stories (Telegram-style): the feed in the store, the live events that keep it current, and the selectors the
// story row, the ringed chat photos and the viewer read. Pure: `now` is always passed in.
import {
  type HomeRow,
  type Story,
  type StoryFeed,
  type StoryOwner,
  type StoryRing,
  type StorySettings,
  storyOwnerKey,
} from "@nawah/contracts"
import type { PersonWithStatus } from "@nawah/contracts"
import { directory } from "./select.ts"
import type { Store } from "./store.ts"

export type RingState = "unseen" | "close" | "seen"

const byCreated = (a: Story, b: Story) => a.createdAt - b.createdAt

/** A ring rebuilt from its stories: oldest first, the unseen and Close friends flags from them. */
export const makeRing = (owner: StoryOwner, stories: ReadonlyArray<Story>): StoryRing => {
  const sorted = [...stories].sort(byCreated)
  const unseen = sorted.filter((s) => !s.viewed)
  return {
    owner,
    stories: sorted,
    unseen: unseen.length > 0,
    closeFriends: unseen.length > 0 && unseen.every((s) => s.closeFriends),
  }
}

const newest = (r: StoryRing) => r.stories.at(-1)?.createdAt ?? 0

/** The server's order: unseen rings first, then newest first. */
export const sortRings = (rings: ReadonlyArray<StoryRing>): ReadonlyArray<StoryRing> =>
  [...rings].sort((a, b) => Number(b.unseen) - Number(a.unseen) || newest(b) - newest(a))

const sameOwner = (a: StoryOwner, b: StoryOwner) => storyOwnerKey(a) === storyOwnerKey(b)

const isHidden = (settings: StorySettings, owner: StoryOwner) => settings.hidden.some((h) => sameOwner(h, owner))

const isMine = (store: Store, owner: StoryOwner) => owner._tag === "person" && owner.personId === store.me?.person.id

export const loadStoryFeed = (store: Store, feed: StoryFeed): Store => ({ ...store, stories: feed })

/** Applies `f` to the ring of `owner` wherever it sits (mine, the row or hidden), creating it when `f` gives stories. */
const withRing = (store: Store, owner: StoryOwner, f: (stories: ReadonlyArray<Story>) => ReadonlyArray<Story>) => {
  const feed = store.stories
  if (!feed) return store
  if (isMine(store, owner)) return { ...store, stories: { ...feed, mine: makeRing(owner, f(feed.mine.stories)) } }
  const hidden = isHidden(feed.settings, owner)
  const list = hidden ? feed.hidden : feed.rings
  const old = list.find((r) => sameOwner(r.owner, owner))
  const stories = f(old?.stories ?? [])
  const others = list.filter((r) => r !== old)
  const next = sortRings(stories.length > 0 ? [...others, makeRing(owner, stories)] : others)
  return { ...store, stories: hidden ? { ...feed, hidden: next } : { ...feed, rings: next } }
}

/** StoryUpserted: posted, viewed, reacted, kept or recounted. */
export const upsertStory = (store: Store, story: Story): Store =>
  withRing(store, story.owner, (list) =>
    list.some((s) => s.id === story.id) ? list.map((s) => (s.id === story.id ? story : s)) : [...list, story],
  )

/** StoryRemoved: deleted, expired early, or no longer mine to see. An emptied ring leaves the row. */
export const removeStory = (store: Store, storyId: string, owner: StoryOwner): Store =>
  withRing(store, owner, (list) => list.filter((s) => s.id !== storyId))

/** I opened it: the ring greys once every story is seen. Optimistic, before `stories.view` answers. */
export const markStoryViewed = (store: Store, story: Story): Store =>
  story.viewed ? store : upsertStory(store, { ...story, viewed: true })

/** StorySettingsChanged (or a settings call's answer): rings move between the row and Hidden. */
export const applyStorySettings = (store: Store, settings: StorySettings): Store => {
  const feed = store.stories
  if (!feed) return store
  const all = [...feed.rings, ...feed.hidden]
  return {
    ...store,
    stories: {
      ...feed,
      settings,
      rings: sortRings(all.filter((r) => !isHidden(settings, r.owner))),
      hidden: sortRings(all.filter((r) => isHidden(settings, r.owner))),
    },
  }
}

/** The ring as it shows now: its expired stories dropped. Null when nothing is left. */
export const liveRing = (ring: StoryRing | undefined, now: number): StoryRing | null => {
  if (!ring) return null
  const stories = ring.stories.filter((s) => s.expiresAt > now)
  if (stories.length === 0) return null
  return stories.length === ring.stories.length ? ring : makeRing(ring.owner, stories)
}

export const ringState = (ring: StoryRing): RingState =>
  ring.unseen ? (ring.closeFriends ? "close" : "unseen") : "seen"

/** The stories to show: null until loaded, and on a server whose owner turned stories off. */
const feedOf = (store: Store): StoryFeed | null => (store.server.rules.stories ? store.stories : null)

/** Stories show at all: loaded, and not turned off (by the server's owner or by me). */
export const storiesOn = (store: Store): boolean => feedOf(store)?.settings.enabled ?? false

/** The ring of one owner (a person or Group id), mine included, hidden ones too; null without live stories. */
export const ringOf = (store: Store, ownerKey: string, now: number): StoryRing | null => {
  const feed = feedOf(store)
  if (!feed) return null
  if (storyOwnerKey(feed.mine.owner) === ownerKey) return liveRing(feed.mine, now)
  return liveRing(
    [...feed.rings, ...feed.hidden].find((r) => storyOwnerKey(r.owner) === ownerKey),
    now,
  )
}

/** Whose stories a chat row's photo stands for: the other person of a Chat, or the Group. */
export const rowOwnerKey = (row: HomeRow): string | null => {
  if (row.type === "group") return row.group.id
  if (row.conversation.kind !== "chat") return null
  return row.members.people[0]?.person.id ?? null
}

/** The ring on a chat row's photo: null when stories are off, hidden, or that owner has none. */
export const rowRing = (store: Store, row: HomeRow, now: number): RingState | null => {
  if (!storiesOn(store)) return null
  const key = rowOwnerKey(row)
  if (!key) return null
  const feed = store.stories!
  if (feed.hidden.some((r) => storyOwnerKey(r.owner) === key)) return null
  const ring = ringOf(store, key, now)
  return ring ? ringState(ring) : null
}

/** The ring on a person's or Group's photo anywhere (a profile, a header). */
export const ownerRing = (store: Store, ownerKey: string, now: number): RingState | null => {
  if (!storiesOn(store)) return null
  const ring = ringOf(store, ownerKey, now)
  return ring ? ringState(ring) : null
}

/** The story row after "My story": the live rings in the server's order (hidden ones are not in it), without those of
 *  Groups I left or that were deleted. */
export const rowRings = (store: Store, now: number): ReadonlyArray<StoryRing> => {
  if (!storiesOn(store)) return []
  const groups = new Set<string>(store.home.flatMap((r) => (r.type === "group" ? [r.group.id] : [])))
  return store
    .stories!.rings.filter((r) => r.owner._tag === "person" || groups.has(r.owner.groupId))
    .map((r) => liveRing(r, now))
    .filter((r): r is StoryRing => r !== null)
}

/** The folded row: the first `n` rings, for the stack beside the search pill. */
export const stackRings = (store: Store, now: number, n = 3): ReadonlyArray<StoryRing> =>
  rowRings(store, now).slice(0, n)

/** What the viewer plays through, owner by owner: my own ring first when it has stories, then the row. */
export const viewerQueue = (store: Store, now: number): ReadonlyArray<StoryRing> => {
  const mine = liveRing(feedOf(store)?.mine, now)
  return [...(mine ? [mine] : []), ...rowRings(store, now)]
}

/** Where a ring starts: its first unseen story, else the first. */
export const startIndex = (ring: StoryRing): number =>
  Math.max(
    0,
    ring.stories.findIndex((s) => !s.viewed),
  )

/** The stack's tap: the first owner with an unseen story, else the first ring. */
export const firstUnseenOwner = (store: Store, now: number): string | null => {
  const rings = rowRings(store, now)
  const ring = rings.find((r) => r.unseen) ?? rings[0]
  return ring ? storyOwnerKey(ring.owner) : null
}

/** A story by id from the feed (mine, the row or hidden). */
export const findStory = (store: Store, storyId: string): Story | null => {
  const feed = feedOf(store)
  if (!feed) return null
  for (const ring of [feed.mine, ...feed.rings, ...feed.hidden]) {
    const s = ring.stories.find((x) => x.id === storyId)
    if (s) return s
  }
  return null
}

/** Hours and minutes left, for "21h left". */
export const storyTimeLeft = (story: Story, now: number): { readonly hours: number; readonly minutes: number } => {
  const ms = Math.max(0, story.expiresAt - now)
  return { hours: Math.floor(ms / 3_600_000), minutes: Math.floor((ms % 3_600_000) / 60_000) }
}

/** People the feed names (ring owners) whom the directory doesn't know yet: their names come from Group member lists. */
export const unknownStoryPeople = (store: Store): ReadonlyArray<string> => {
  const feed = feedOf(store)
  if (!feed) return []
  const dir = directory(store)
  const ids = [...feed.rings, ...feed.hidden]
    .map((r) => (r.owner._tag === "person" ? (r.owner.personId as string) : null))
    .filter((id): id is string => id !== null && !dir.has(id))
  return [...new Set(ids)]
}

/** Adds people from a Group's member list (`groups.members`) for names and photos. */
export const withPeople = (store: Store, people: ReadonlyArray<PersonWithStatus>): Store =>
  people.length === 0
    ? store
    : { ...store, people: { ...store.people, ...Object.fromEntries(people.map((p) => [p.person.id, p])) } }
