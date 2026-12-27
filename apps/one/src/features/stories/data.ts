// Stories: who owns a ring (name and photo), the clock the rings read, and the calls that change stories. Every call
// updates the store from its answer at once; the live events say the same a moment later.
import {
  applyStorySettings,
  directory,
  markStoryViewed,
  removeStory,
  type Store,
  upsertStory,
  whoOf,
  withPeople,
} from "@nawah/client"
import type { Story, StoryOwner } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { useEffect, useState } from "react"
import { getUi, openSheet, setUi, type Ui } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import type { Picked } from "../conversation/attach/picked.ts"

/** Now, ticking every 30 s: rings lose expired stories without a reload. */
export const useNow = (every = 30_000) => {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

export interface OwnerView {
  readonly key: string
  readonly kind: "person" | "group"
  readonly name: string
  readonly color: string
  readonly photoUpdatedAt: number | null
  readonly mine: boolean
}

/** The name and photo of a ring's owner: a person from the directory, or a Group from the list. */
export const ownerView = (store: Store, owner: StoryOwner | string): OwnerView => {
  const key = typeof owner === "string" ? owner : owner._tag === "person" ? owner.personId : owner.groupId
  const isGroup = typeof owner === "string" ? key.startsWith("g_") : owner._tag === "group"
  if (isGroup) {
    const row = store.home.find((r) => r.type === "group" && r.group.id === key)
    const group = row?.type === "group" ? row.group : store.groups[key]?.group
    const name = group?.name ?? t("title.group")
    return {
      key,
      kind: "group",
      name,
      color: colorFor(name),
      photoUpdatedAt: group?.photoUpdatedAt ?? null,
      mine: false,
    }
  }
  const who = whoOf(directory(store), key)
  const mine = key === store.me?.person.id
  return { key, kind: "person", name: who.name, color: who.color, photoUpdatedAt: who.photoUpdatedAt, mine }
}

/** "now", "5m", "2h", "Yesterday": a story's age in its header and lists. */
export const storyAgo = (at: number, now: number) => {
  const mins = Math.max(0, Math.floor((now - at) / 60_000))
  if (mins < 1) return t("story.justNow")
  if (mins < 60) return t("story.minutes", { count: mins })
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t("story.hours", { count: hours })
  return hours < 48 ? t("story.yesterday") : t("story.days", { count: Math.floor(hours / 24) })
}

export const openStories = (
  ownerKey: string,
  o: { storyId?: string; only?: boolean; stories?: ReadonlyArray<Story> } = {},
) =>
  setUi({
    storyViewer: {
      ownerKey,
      storyId: o.storyId ?? null,
      only: o.only ?? false,
      ...(o.stories ? { stories: o.stories } : {}),
    },
  })

/** Asks what the Story is of; `groupId`: one for that Group. */
export const openComposer = (groupId: string | null = null) =>
  openSheet({ _tag: "MyStory", ...(groupId ? { groupId } : {}) })

/** Making one: from this photo or video, or a text. */
export const startStory = (groupId: string | null, file: Picked | null) => {
  openSheet(null)
  setUi({ storyComposer: { groupId, file } })
}

/** A post that ends late leaves alone what was opened after it. */
export const closeComposer = (which: Ui["storyComposer"]) => {
  if (getUi().storyComposer === which) setUi({ storyComposer: null })
}

/** The calls of the viewer, the composer and Settings › Stories, as Promises that keep the store current. */
export const storyActions = (session: Session) => {
  const story = (s: Story) => session.update((st) => upsertStory(st, s))
  const settings = <A extends Parameters<typeof applyStorySettings>[1]>(p: Promise<A>) =>
    p.then((next) => session.update((st) => applyStorySettings(st, next)))
  return {
    view: (s: Story) => {
      if (s.viewed) return
      session.update((st) => markStoryViewed(st, s))
      session.call("stories.view", { storyId: s.id }).catch(() => {})
    },
    react: (s: Story, emoji: string | null) => session.call("stories.react", { storyId: s.id, emoji }).then(story),
    reply: (s: Story, body: string) =>
      session.call("stories.reply", {
        storyId: s.id,
        body,
        clientId: `sr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      }),
    keep: (s: Story, keep: boolean) => session.call("stories.keep", { storyId: s.id, keep }).then(story),
    remove: (s: Story) =>
      session
        .call("stories.delete", { storyId: s.id })
        .then(() => session.update((st) => removeStory(st, s.id, s.owner))),
    hide: (owner: StoryOwner, hidden: boolean) => settings(session.call("stories.hide", { owner, hidden })),
    setEnabled: (enabled: boolean) => settings(session.call("stories.setEnabled", { enabled })),
  }
}

/** The poster, or an admin of the Group whose Story it is: they see who viewed it, and may keep or delete it. */
export const manages = (store: Store, s: Story) =>
  s.authorId === store.me?.person.id ||
  (s.owner._tag === "group" && (store.groups[s.owner.groupId]?.me.role ?? "member") !== "member")

/** Groups whose member lists this session already asked for (names of people I share no Chat with). */
const askedGroups = new WeakMap<Session, Set<string>>()

/**
 * Some people in stories (owners, viewers) are known only from Groups: ask each of my Groups' member lists once, so
 * their names and photos show instead of "Someone".
 */
export const loadGroupPeople = (session: Session, store: Store, ids: ReadonlyArray<string>) => {
  const dir = directory(store)
  if (!ids.some((id) => !dir.has(id))) return
  const asked = askedGroups.get(session) ?? new Set<string>()
  askedGroups.set(session, asked)
  for (const row of store.home) {
    if (row.type !== "group" || asked.has(row.group.id)) continue
    asked.add(row.group.id)
    session
      .call("groups.members", { groupId: row.group.id })
      .then((m) => session.update((st) => withPeople(st, m.people)))
      .catch(() => {})
  }
}
