import type { StoryContent, StoryId, StoryRef } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { type MediaRow, MEDIA_COLUMNS, toMedia } from "../messages/content.ts"
import { now } from "../util.ts"
import { ownerOf, STORY_COLUMNS, storyVisible, type StoryRow } from "./visibility.ts"

/** The story a message quotes, as a StoryRef. */
export const storyContent = (r: StoryRow, media: ReadonlyMap<string, MediaRow>): StoryContent | null => {
  if (r.contentKind === "text")
    return { _tag: "text", text: r.text ?? "", background: r.background ?? 0 } as StoryContent
  const m = r.mediaId ? media.get(r.mediaId) : undefined
  return m ? ({ _tag: "media", media: toMedia(m) } as StoryContent) : null
}

/**
 * `Message.story` for each of `rows` that quotes a story. The content shows while the story is alive, or kept on
 * its owner's profile, and (when `viewer` is known) the viewer may still see it; otherwise `content: null, expired: true`.
 * The Group a story came from may be hidden by the workspace: the Chat that quotes it isn't, so it still shows here.
 * A message published without a viewer goes to the two people of a Chat, who both took part in the story.
 */
export const loadStoryRefs = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  rows: ReadonlyArray<{ readonly id: string; readonly storyId: string | null; readonly storyReaction: string | null }>,
  viewer: string | null,
) {
  const out = new Map<string, StoryRef>()
  const wanted = rows.filter((r) => r.storyId !== null)
  if (wanted.length === 0) return out
  const t = yield* now
  const ids = [...new Set(wanted.map((r) => r.storyId!))]
  const stories = yield* sql<StoryRow & { shown: boolean }>`
    SELECT ${sql.unsafe(STORY_COLUMNS)},
      (s.deleted_at IS NULL AND (s.expires_at > ${t} OR s.keep_on_profile)
        ${viewer === null ? sql`` : sql`AND ${storyVisible(sql, viewer, () => sql`TRUE`)}`}) AS shown
    FROM stories s WHERE ${sql.in("s.id", ids)}`
  const mediaIds = stories.flatMap((s) => (s.shown && s.mediaId ? [s.mediaId] : []))
  const media =
    mediaIds.length === 0
      ? []
      : yield* sql<MediaRow>`SELECT ${sql.unsafe(MEDIA_COLUMNS)} FROM media WHERE ${sql.in("id", mediaIds)}`
  const mediaById = new Map(media.map((m) => [m.id, m]))
  const byId = new Map(stories.map((s) => [s.id, s]))
  for (const r of wanted) {
    const s = byId.get(r.storyId!)
    if (!s) continue
    const content = s.shown ? storyContent(s, mediaById) : null
    out.set(r.id, {
      storyId: s.id as StoryId,
      owner: ownerOf(s),
      content,
      expired: content === null,
      reaction: r.storyReaction,
    })
  }
  return out
})
