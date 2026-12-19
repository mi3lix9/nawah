import { Effect, Schema } from "effect"
import { Media, MediaId } from "./content.ts"
import { GroupId, MemberId, Millis, PersonId } from "./ids.ts"

/**
 * Stories (Telegram-style): a photo, video or text card a person, or a Group's admins, post for a few hours.
 * Owner decisions (2026-12-20): a row of rings above the folder tabs, rings on chat photos, a full-screen viewer;
 * replies and reactions become a 1:1 Chat message quoting the story. No Bot stories.
 */

/** `st_` + UUID v7. */
export const StoryId = Schema.String.check(Schema.isPattern(/^st_[0-9a-f-]{36}$/)).pipe(Schema.brand("StoryId"))
export type StoryId = typeof StoryId.Type

/** How long a story lasts. */
export const STORY_HOURS = [6, 12, 24, 48] as const
export const StoryHours = Schema.Literals(STORY_HOURS)
export type StoryHours = typeof StoryHours.Type

/** Longest story video, and how long a photo or text card shows. */
export const MAX_STORY_VIDEO_MS = 60_000
export const STORY_PHOTO_MS = 5_000
/** Active stories one owner may have at once. */
export const MAX_ACTIVE_STORIES = 30
/** People on my Close friends list. */
export const MAX_CLOSE_FRIENDS = 200
export const STORY_TEXT_MAX = 700
export const STORY_CAPTION_MAX = 1024

/** An @mention in a caption (the same shape as a message's; not imported, since message.ts imports this file). */
export const StoryMention = Schema.Struct({ memberId: MemberId, start: Schema.Number, end: Schema.Number })

/** A text card's background: one of the app's preset gradients (0–7). */
export const StoryBackground = Schema.Finite.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 7 }))
export type StoryBackground = typeof StoryBackground.Type

/** What a poster gives: an uploaded photo or video (≤ 60 s), or a text card. */
export const NewStoryContent = Schema.Union([
  Schema.TaggedStruct("media", { mediaId: MediaId }),
  Schema.TaggedStruct("text", {
    text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(STORY_TEXT_MAX)),
    background: StoryBackground,
  }),
])
export type NewStoryContent = typeof NewStoryContent.Type

export const StoryContent = Schema.Union([
  /** `media.kind` is "image" or "video". */
  Schema.TaggedStruct("media", { media: Media }),
  Schema.TaggedStruct("text", { text: Schema.String, background: StoryBackground }),
])
export type StoryContent = typeof StoryContent.Type

/**
 * Who sees a person's story. A Group story has no audience: every member of the Group sees it.
 * Blocks always win: someone who blocked me, or whom I blocked, never sees my stories.
 */
export const StoryAudience = Schema.Union([
  /** Everyone in my Contacts except `except`. */
  Schema.TaggedStruct("contacts", { except: Schema.Array(PersonId).check(Schema.isMaxLength(MAX_CLOSE_FRIENDS)) }),
  /** My Close friends list as it is when each viewer looks (green ring). */
  Schema.TaggedStruct("closeFriends", {}),
  Schema.TaggedStruct("selected", {
    personIds: Schema.Array(PersonId).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_CLOSE_FRIENDS)),
  }),
  /** Everyone who shares one of these Groups with me (I must be a member of each). */
  Schema.TaggedStruct("groups", {
    groupIds: Schema.Array(GroupId).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
  }),
])
export type StoryAudience = typeof StoryAudience.Type

/** Whose ring a story sits in: a person, or a Group (posted by one of its admins). */
export const StoryOwner = Schema.Union([
  Schema.TaggedStruct("person", { personId: PersonId }),
  Schema.TaggedStruct("group", { groupId: GroupId }),
])
export type StoryOwner = typeof StoryOwner.Type

export const storyOwnerKey = (o: StoryOwner): string => (o._tag === "person" ? o.personId : o.groupId)

export const Story = Schema.Struct({
  id: StoryId,
  owner: StoryOwner,
  /** Who posted it: the person, or the Group admin who did. */
  authorId: PersonId,
  content: StoryContent,
  caption: Schema.String,
  mentions: Schema.Array(StoryMention),
  /** Only the poster (and, for a Group story, the Group's admins) get it; null for everyone else. */
  audience: Schema.NullOr(StoryAudience),
  /** True when the audience is Close friends: viewers see a green ring. */
  closeFriends: Schema.Boolean,
  createdAt: Millis,
  expiresAt: Millis,
  /** Stays on the owner's profile after it expires. */
  keepOnProfile: Schema.Boolean,
  /** False: viewers can't save it, and the app hides its save action. */
  allowSaving: Schema.Boolean,
  /** I opened it. */
  viewed: Schema.Boolean,
  /** My reaction, null without one. */
  myReaction: Schema.NullOr(Schema.String),
  /** Poster (and Group admins) only; 0 for everyone else. */
  viewCount: Schema.Number,
  reactionCount: Schema.Number,
})
export type Story = typeof Story.Type

export const isStoryExpired = (s: Story, now: number): boolean => s.expiresAt <= now

/** One ring: an owner's active stories, oldest first. */
export const StoryRing = Schema.Struct({
  owner: StoryOwner,
  stories: Schema.Array(Story),
  /** At least one story I haven't opened. */
  unseen: Schema.Boolean,
  /** Every unseen story is Close friends only (green ring). */
  closeFriends: Schema.Boolean,
})
export type StoryRing = typeof StoryRing.Type

export const StorySettings = Schema.Struct({
  /** "Turn off stories": hides the story row and every ring on chat photos (mine still post). */
  enabled: Schema.Boolean,
  closeFriends: Schema.Array(PersonId),
  /** Owners whose stories I hid ("Hide stories"); they move to the end of the row, under "Hidden". */
  hidden: Schema.Array(StoryOwner),
})
export type StorySettings = typeof StorySettings.Type

/** `stories.feed`: my own ring (even when empty), then everyone else's, unseen first, newest first. */
export const StoryFeed = Schema.Struct({
  mine: StoryRing,
  rings: Schema.Array(StoryRing),
  /** Rings of owners I hid. */
  hidden: Schema.Array(StoryRing),
  settings: StorySettings,
})
export type StoryFeed = typeof StoryFeed.Type

export const StoryViewer = Schema.Struct({
  personId: PersonId,
  viewedAt: Millis,
  reaction: Schema.NullOr(Schema.String),
})
export type StoryViewer = typeof StoryViewer.Type

/**
 * A message's quote of a story it replies or reacts to. Kept after the story expires or is deleted: `expired`
 * then turns true, and `content` becomes null (the photo is gone).
 */
export const StoryRef = Schema.Struct({
  storyId: StoryId,
  owner: StoryOwner,
  /** Shown while the story lives; null once it expires or is deleted. */
  content: Schema.NullOr(StoryContent),
  expired: Schema.Boolean,
  /** Set when the message is a reaction to the story rather than a reply ("Reacted ❤️ to the story"). */
  reaction: Schema.NullOr(Schema.String),
})
export type StoryRef = typeof StoryRef.Type

/** For `Message.story`: missing from older servers. */
export const MessageStoryField = Schema.NullOr(StoryRef).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))
