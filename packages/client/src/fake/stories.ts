// Stories of the in-memory fake: the same rules as the server's stories.* handlers, for the one person the fake signs
// in as (`db.meId`). Other people's stories are seeded as I see them; mine and my Groups' keep their viewers.
import {
  MAX_ACTIVE_STORIES,
  type NewStoryContent,
  type Story,
  type StoryAudience,
  type StoryFeed,
  type StoryHours,
  type StoryOwner,
  type StoryRef,
  type StorySettings,
  type StoryViewer,
  storyOwnerKey,
} from "@nawah/contracts"
import { makeRing, sortRings } from "../stories.ts"
import { FakeError, type FakeDb } from "./db.ts"

const id = <T>(s: string) => s as T
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

const uuid = () =>
  "xxxxxxxx-xxxx-7xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16)
  })

interface Seen {
  readonly viewedAt: number
  reaction: string | null
}

interface Stored {
  story: Story
  /** Who opened it (mine and my Groups' only). */
  readonly viewers: Map<string, Seen>
}

/** A photo the fake can show without a network: an SVG scene as a data URL. */
const scene = (sky: readonly [string, string], ground: string, sun: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 960" width="540" height="960">` +
      `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>` +
      `<rect width="540" height="960" fill="url(#s)"/><circle cx="360" cy="300" r="90" fill="${sun}"/>` +
      `<path d="M0 700 L80 560 L150 640 L230 520 L310 650 L390 540 L460 630 L540 560 L540 960 L0 960 Z" fill="${ground}"/>` +
      `<path d="M0 800 L120 700 L240 780 L360 690 L540 790 L540 960 L0 960 Z" fill="${ground}" opacity=".7"/></svg>`,
  )}`

export class FakeStories {
  readonly stored = new Map<string, Stored>()
  settings: StorySettings = { enabled: true, closeFriends: [], hidden: [] }

  constructor(private readonly db: FakeDb) {}

  // ---- reading ---------------------------------------------------------------------------------------------------

  private isAdminOf(groupId: string) {
    const me = this.db.members.find((m) => m.groupId === groupId && m.memberId === this.db.meId)
    return me !== undefined && me.role !== "member"
  }

  private isMember(groupId: string) {
    return this.db.members.some((m) => m.groupId === groupId && m.memberId === this.db.meId)
  }

  /** I posted it, or it's a story of a Group I run: I see its audience and viewers. */
  private manages(s: Story) {
    return s.owner._tag === "person" ? s.owner.personId === this.db.meId : this.isAdminOf(s.owner.groupId)
  }

  private visible(s: Story) {
    if (s.owner._tag === "group") return this.isMember(s.owner.groupId)
    const owner = s.owner.personId
    return owner === this.db.meId || !(this.db.blocked.has(owner) || this.db.blockedMe.has(owner))
  }

  /** The story as I get it: audience and counts only for the people who manage it. */
  view(rec: Stored): Story {
    const s = rec.story
    if (!this.manages(s)) return s
    const reactions = [...rec.viewers.values()].filter((v) => v.reaction !== null).length
    return {
      ...s,
      viewCount: rec.viewers.size,
      reactionCount: reactions,
      viewed: s.viewed || s.authorId === this.db.meId,
    }
  }

  private get(storyId: string) {
    const rec = this.stored.get(storyId)
    if (!rec || !this.visible(rec.story)) throw new FakeError("NotFound", "story")
    return rec
  }

  private active(now = this.db.now()) {
    return [...this.stored.values()].filter((r) => r.story.expiresAt > now && this.visible(r.story))
  }

  feed(): StoryFeed {
    const me: StoryOwner = { _tag: "person", personId: id(this.db.meId) }
    const byOwner = new Map<string, { owner: StoryOwner; stories: Array<Story> }>()
    for (const rec of this.active()) {
      const key = storyOwnerKey(rec.story.owner)
      const entry = byOwner.get(key) ?? { owner: rec.story.owner, stories: [] }
      entry.stories.push(this.view(rec))
      byOwner.set(key, entry)
    }
    const mine = byOwner.get(this.db.meId)
    byOwner.delete(this.db.meId)
    const hiddenKeys = new Set(this.settings.hidden.map(storyOwnerKey))
    const rings = [...byOwner.entries()].map(([key, e]) => ({ key, ring: makeRing(e.owner, e.stories) }))
    return {
      mine: makeRing(me, mine?.stories ?? []),
      rings: sortRings(rings.filter((r) => !hiddenKeys.has(r.key)).map((r) => r.ring)),
      hidden: sortRings(rings.filter((r) => hiddenKeys.has(r.key)).map((r) => r.ring)),
      settings: this.settings,
    }
  }

  /** A message's quote of a story, as it reads now: expired (no photo) once the story is gone. */
  project(ref: StoryRef): StoryRef {
    const rec = this.stored.get(ref.storyId)
    if (!rec || rec.story.expiresAt <= this.db.now()) return { ...ref, content: null, expired: true }
    return { ...ref, content: rec.story.content, expired: false }
  }

  // ---- writing ---------------------------------------------------------------------------------------------------

  private emit(rec: Stored) {
    this.db.emit({ _tag: "StoryUpserted", story: this.view(rec) })
  }

  post(input: {
    content: NewStoryContent
    caption: string
    audience: StoryAudience | null
    groupId: string | null
    hours: StoryHours
    keepOnProfile: boolean
    allowSaving: boolean
  }): Story {
    if (input.groupId !== null && !this.isAdminOf(input.groupId))
      throw new FakeError("Forbidden", "Only the Group's admins can post its stories")
    if (input.groupId === null && input.audience === null) throw new FakeError("Invalid", "Choose who sees it")
    this.db.filter.check(input.caption, input.content._tag === "text" ? input.content.text : null)
    const owner: StoryOwner =
      input.groupId === null
        ? { _tag: "person", personId: id(this.db.meId) }
        : { _tag: "group", groupId: id(input.groupId) }
    const mine = this.active().filter((r) => storyOwnerKey(r.story.owner) === storyOwnerKey(owner))
    if (mine.length >= MAX_ACTIVE_STORIES) throw new FakeError("Invalid", "Too many active stories")
    let content: Story["content"]
    if (input.content._tag === "media") {
      const found = this.db.media.get(input.content.mediaId)
      if (!found) throw new FakeError("Invalid", "Unknown upload")
      if (found.media.kind !== "image" && found.media.kind !== "video")
        throw new FakeError("Invalid", "A story is a photo or a video")
      content = { _tag: "media", media: found.media }
    } else content = input.content
    const now = this.db.now()
    const story: Story = {
      id: id(`st_${uuid()}`),
      owner,
      authorId: id(this.db.meId),
      content,
      caption: input.caption,
      mentions: [],
      audience: input.groupId === null ? input.audience : null,
      closeFriends: input.audience?._tag === "closeFriends",
      createdAt: now,
      expiresAt: now + input.hours * HOUR,
      keepOnProfile: input.keepOnProfile,
      allowSaving: input.allowSaving,
      viewed: true,
      myReaction: null,
      viewCount: 0,
      reactionCount: 0,
    }
    const rec: Stored = { story, viewers: new Map() }
    this.stored.set(story.id, rec)
    this.emit(rec)
    return this.view(rec)
  }

  delete(storyId: string) {
    const rec = this.get(storyId)
    if (!this.manages(rec.story)) throw new FakeError("Forbidden", "Only the poster can delete it")
    this.stored.delete(storyId)
    this.db.emit({ _tag: "StoryRemoved", storyId: rec.story.id, owner: rec.story.owner })
  }

  /** I reported it, or a decision deleted it: I don't see it any more. */
  report(storyId: string) {
    const rec = this.stored.get(storyId)
    if (!rec) return
    this.stored.delete(storyId)
    this.db.emit({ _tag: "StoryRemoved", storyId: rec.story.id, owner: rec.story.owner })
  }

  keep(storyId: string, keep: boolean): Story {
    const rec = this.get(storyId)
    if (!this.manages(rec.story)) throw new FakeError("Forbidden", "Only the poster can keep it")
    rec.story = { ...rec.story, keepOnProfile: keep }
    this.emit(rec)
    return this.view(rec)
  }

  markViewed(storyId: string) {
    const rec = this.get(storyId)
    if (rec.story.viewed) return
    rec.story = { ...rec.story, viewed: true }
    this.emit(rec)
  }

  /** Reacting to a person's story also tells them in our Chat, like a reply. */
  react(storyId: string, emoji: string | null): Story {
    const rec = this.get(storyId)
    if (rec.story.expiresAt <= this.db.now()) throw new FakeError("NotFound", "story")
    rec.story = { ...rec.story, myReaction: emoji, viewed: true }
    const owner = rec.story.owner
    if (emoji !== null && owner._tag === "person" && owner.personId !== this.db.meId) {
      const chat = this.db.openChat(owner.personId)
      this.db.send({
        conversationId: chat.id,
        body: "",
        clientId: `react_${storyId}_${emoji}_${this.db.now()}`,
        threadRootId: null,
        alsoSentToRoom: false,
        story: { storyId: rec.story.id, owner, content: rec.story.content, expired: false, reaction: emoji },
      })
    }
    this.emit(rec)
    return this.view(rec)
  }

  reply(storyId: string, body: string, clientId: string) {
    const rec = this.get(storyId)
    if (rec.story.expiresAt <= this.db.now()) throw new FakeError("NotFound", "story")
    const poster = rec.story.authorId
    if (poster === this.db.meId) throw new FakeError("Invalid", "You can't reply to your own story")
    const chat = this.db.openChat(poster)
    return this.db.send({
      conversationId: chat.id,
      body,
      clientId,
      threadRootId: null,
      alsoSentToRoom: false,
      story: {
        storyId: rec.story.id,
        owner: rec.story.owner,
        content: rec.story.content,
        expired: false,
        reaction: null,
      },
    })
  }

  viewers(storyId: string, offset: number, limit: number): Array<StoryViewer> {
    const rec = this.get(storyId)
    if (!this.manages(rec.story)) throw new FakeError("Forbidden", "Only the poster sees who viewed it")
    return [...rec.viewers.entries()]
      .map(([personId, v]) => ({
        personId: id<StoryViewer["personId"]>(personId),
        viewedAt: v.viewedAt,
        reaction: v.reaction,
      }))
      .sort((a, b) => b.viewedAt - a.viewedAt)
      .slice(offset, offset + limit)
  }

  profile(owner: StoryOwner, offset: number, limit: number): Array<Story> {
    const now = this.db.now()
    const key = storyOwnerKey(owner)
    return [...this.stored.values()]
      .filter(
        (r) =>
          storyOwnerKey(r.story.owner) === key &&
          r.story.keepOnProfile &&
          r.story.expiresAt <= now &&
          this.visible(r.story),
      )
      .map((r) => this.view(r))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(offset, offset + limit)
  }

  archive(offset: number, limit: number): Array<Story> {
    const now = this.db.now()
    return [...this.stored.values()]
      .filter((r) => r.story.authorId === this.db.meId && r.story.owner._tag === "person" && r.story.expiresAt <= now)
      .map((r) => this.view(r))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(offset, offset + limit)
  }

  private setSettings(next: StorySettings) {
    this.settings = next
    this.db.emit({ _tag: "StorySettingsChanged", settings: next })
    return next
  }

  setEnabled(enabled: boolean) {
    return this.setSettings({ ...this.settings, enabled })
  }

  setCloseFriends(personIds: ReadonlyArray<string>) {
    const unique = [...new Set(personIds)].filter((p) => p !== this.db.meId && this.db.people.has(p))
    return this.setSettings({ ...this.settings, closeFriends: unique.map((p) => id(p)) })
  }

  hide(owner: StoryOwner, hidden: boolean) {
    const key = storyOwnerKey(owner)
    const others = this.settings.hidden.filter((h) => storyOwnerKey(h) !== key)
    return this.setSettings({ ...this.settings, hidden: hidden ? [...others, owner] : others })
  }

  // ---- seed ------------------------------------------------------------------------------------------------------

  /** A stored story for the seed, as its viewer (or poster) sees it. */
  add(o: {
    owner: StoryOwner
    authorId: string
    content: Story["content"]
    caption?: string
    ago: number
    hours?: number
    viewed?: boolean
    closeFriends?: boolean
    audience?: StoryAudience | null
    keepOnProfile?: boolean
    viewers?: ReadonlyArray<readonly [string, number, string | null]>
  }): Story {
    const now = this.db.now()
    const story: Story = {
      id: id(`st_${uuid()}`),
      owner: o.owner,
      authorId: id(o.authorId),
      content: o.content,
      caption: o.caption ?? "",
      mentions: [],
      audience: o.audience ?? null,
      closeFriends: o.closeFriends ?? false,
      createdAt: now - o.ago,
      expiresAt: now - o.ago + (o.hours ?? 24) * HOUR,
      keepOnProfile: o.keepOnProfile ?? false,
      allowSaving: true,
      viewed: o.viewed ?? false,
      myReaction: null,
      viewCount: 0,
      reactionCount: 0,
    }
    const viewers = new Map<string, Seen>()
    for (const [who, ago, reaction] of o.viewers ?? []) viewers.set(who, { viewedAt: now - ago, reaction })
    this.stored.set(story.id, { story, viewers })
    return story
  }

  /** A photo upload the fake can show. */
  photo(name: string, sky: readonly [string, string], ground: string, sun: string): Story["content"] {
    const media = this.db.addMedia(
      { name, kind: "image", width: 540, height: 960 },
      "image/svg+xml",
      0,
      scene(sky, ground, sun),
    )
    return { _tag: "media", media }
  }

  /** Seeds rings: Hussein (two new photos), Zahraa (Close friends text), Mama (text), Hassan (seen), Nawah Team, mine. */
  seed(p: { ali: string; hussein: string; hassan: string; zahraa: string; mama: string; omar: string; team: string }) {
    const person = (personId: string): StoryOwner => ({ _tag: "person", personId: id(personId) })
    const sunset = this.photo("sunset.svg", ["#f7a072", "#5b2a86"], "#1d1630", "#ffd59a")
    const hussein1 = this.add({
      owner: person(p.hussein),
      authorId: p.hussein,
      content: sunset,
      caption: "Sunset after the offsite 🌇",
      ago: 2 * HOUR,
    })
    this.add({
      owner: person(p.hussein),
      authorId: p.hussein,
      content: { _tag: "text", text: "v0.9 ships tomorrow 🚀", background: 2 },
      ago: 40 * MIN,
    })
    this.add({
      owner: person(p.zahraa),
      authorId: p.zahraa,
      content: { _tag: "text", text: "Finished the book! Who wants it next? 📚", background: 5 },
      ago: 3 * HOUR,
      closeFriends: true,
    })
    this.add({
      owner: person(p.mama),
      authorId: p.mama,
      content: this.photo("garden.svg", ["#9be7c4", "#2f8f83"], "#1f4d3a", "#fff3b0"),
      caption: "The roses are out 🌹",
      ago: 5 * HOUR,
    })
    this.add({
      owner: person(p.hassan),
      authorId: p.hassan,
      content: this.photo("sea.svg", ["#8ec5fc", "#2c5aa0"], "#0f2a4a", "#ffffff"),
      caption: "Morning swim",
      ago: 9 * HOUR,
      viewed: true,
    })
    this.add({
      owner: { _tag: "group", groupId: id(p.team) },
      authorId: p.hussein,
      content: { _tag: "text", text: "Standup moves to 10:30 this week", background: 0 },
      ago: 6 * HOUR,
    })
    this.add({
      owner: person(p.ali),
      authorId: p.ali,
      content: { _tag: "text", text: "Shipping folders today 🚀", background: 1 },
      ago: 3 * HOUR,
      viewed: true,
      audience: { _tag: "contacts", except: [] },
      viewers: [
        [p.hussein, 2 * MIN, "❤️"],
        [p.mama, 100 * MIN, "❤️"],
        [p.zahraa, 40 * MIN, "🔥"],
        [p.hassan, HOUR, null],
        [p.omar, 2 * HOUR, null],
      ],
    })
    // Kept on profiles, and my archive.
    for (const [ago, bg, text] of [
      [3 * DAY, 3, "Weekend hike ⛰️"],
      [6 * DAY, 6, "New desk setup"],
    ] as const)
      this.add({
        owner: person(p.hussein),
        authorId: p.hussein,
        content: { _tag: "text", text, background: bg },
        ago,
        keepOnProfile: true,
        viewed: true,
      })
    this.add({
      owner: person(p.ali),
      authorId: p.ali,
      content: { _tag: "text", text: "First day on Nawah ✨", background: 4 },
      ago: 4 * DAY,
      keepOnProfile: true,
      viewed: true,
      audience: { _tag: "contacts", except: [] },
    })
    this.add({
      owner: person(p.ali),
      authorId: p.ali,
      content: this.photo("city.svg", ["#ffb88c", "#de6262"], "#2b2030", "#fff0c2"),
      ago: 8 * DAY,
      viewed: true,
      audience: { _tag: "closeFriends" },
      closeFriends: true,
    })
    const omarOld = this.add({
      owner: person(p.omar),
      authorId: p.omar,
      content: { _tag: "text", text: "Got the job 🎉", background: 7 },
      ago: 3 * DAY,
      viewed: true,
    })
    this.settings = { enabled: true, closeFriends: [id(p.zahraa), id(p.hussein)], hidden: [] }
    return { hussein1, omarOld }
  }
}

/** The quote a seeded message carries. */
export const refOf = (s: Story, reaction: string | null = null): StoryRef => ({
  storyId: s.id,
  owner: s.owner,
  content: s.content,
  expired: false,
  reaction,
})
