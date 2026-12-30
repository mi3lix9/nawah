import { storyOwnerKey, type StoryOwner } from "@nawah/contracts"
import type { SqlClient, Statement } from "effect/sql"
import { notWithheld } from "../reports/withheld.ts"

/** A story row as the queries below read it (alias `s`). */
export interface StoryRow {
  readonly id: string
  readonly ownerKind: "person" | "group"
  readonly ownerId: string
  readonly authorId: string
  readonly contentKind: "media" | "text"
  readonly mediaId: string | null
  readonly text: string | null
  readonly background: number | null
  readonly caption: string
  readonly mentions: ReadonlyArray<{ memberId: string; start: number; end: number }>
  readonly audience: {
    _tag: string
    except?: ReadonlyArray<string>
    personIds?: ReadonlyArray<string>
    groupIds?: ReadonlyArray<string>
  } | null
  readonly closeFriends: boolean
  readonly createdAt: number
  readonly expiresAt: number
  readonly keepOnProfile: boolean
  readonly allowSaving: boolean
  readonly deletedAt: number | null
}

export const STORY_COLUMNS =
  "s.id, s.owner_kind, s.owner_id, s.author_id, s.content_kind, s.media_id, s.text, s.background, s.caption, s.mentions, s.audience, s.close_friends, s.created_at, s.expires_at, s.keep_on_profile, s.allow_saving, s.deleted_at"

export const ownerOf = (r: Pick<StoryRow, "ownerKind" | "ownerId">): StoryOwner =>
  (r.ownerKind === "group"
    ? { _tag: "group", groupId: r.ownerId }
    : { _tag: "person", personId: r.ownerId }) as StoryOwner

export const ownerKeyOf = (r: Pick<StoryRow, "ownerKind" | "ownerId">): string => storyOwnerKey(ownerOf(r))

/** `s` is alive at `t`: not deleted and not expired. */
export const storyActive = (sql: SqlClient.SqlClient, t: number) => sql`(s.deleted_at IS NULL AND s.expires_at > ${t})`

/** `s` is alive or kept on its owner's profile. */
export const storyShown = (sql: SqlClient.SqlClient, t: number) =>
  sql`(s.deleted_at IS NULL AND (s.expires_at > ${t} OR s.keep_on_profile))`

/**
 * The viewer may see story `s` (the row aliased `s`, in `stories`), whatever its age:
 * the poster always; otherwise no block either way, and then a Group story goes to every member, a person's
 * story by audience (contacts minus `except`, the poster's Close friends now, selected, or a Group both share).
 * `viewer` is a person id or an SQL expression of one. `groupShown` is `Workspace.groupShown`: a story of a Group the
 * workspace hides is hidden from everyone. One that a report hides is its poster's alone; whoever reported it doesn't see it again.
 */
export const storyVisible = (
  sql: SqlClient.SqlClient,
  viewer: string | Statement.Fragment,
  groupShown: (groupId: Statement.Fragment) => Statement.Fragment,
) => sql`((s.owner_kind <> 'group' OR ${groupShown(sql`s.owner_id`)})
  AND ${notWithheld(sql, sql`s.id`, sql`s.author_id`, viewer)} AND (
  s.author_id = ${viewer}
  OR (
    NOT EXISTS (
      SELECT 1 FROM report_cases rc JOIN reports rp ON rp.case_id = rc.id
      WHERE rc.kind = 'story' AND rc.target_id = s.id AND rp.reporter_id = ${viewer})
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.person_id = ${viewer} AND b.blocked_id = s.author_id)
         OR (b.person_id = s.author_id AND b.blocked_id = ${viewer}))
    AND CASE
      WHEN s.owner_kind = 'group' THEN EXISTS (
        SELECT 1 FROM group_members gm WHERE gm.group_id = s.owner_id AND gm.member_id = ${viewer})
      WHEN s.audience->>'_tag' = 'contacts' THEN
        EXISTS (SELECT 1 FROM contacts c WHERE c.person_id = s.owner_id AND c.contact_id = ${viewer})
        AND NOT (COALESCE(s.audience->'except', '[]'::jsonb) @> to_jsonb(${viewer}::text))
      WHEN s.audience->>'_tag' = 'closeFriends' THEN
        EXISTS (SELECT 1 FROM close_friends f WHERE f.owner_id = s.owner_id AND f.person_id = ${viewer})
      WHEN s.audience->>'_tag' = 'selected' THEN
        COALESCE(s.audience->'personIds', '[]'::jsonb) @> to_jsonb(${viewer}::text)
      WHEN s.audience->>'_tag' = 'groups' THEN EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(COALESCE(s.audience->'groupIds', '[]'::jsonb)) g(id)
        JOIN group_members mv ON mv.group_id = g.id AND mv.member_id = ${viewer}
        JOIN group_members mp ON mp.group_id = g.id AND mp.member_id = s.author_id
        WHERE ${groupShown(sql`g.id`)})
      ELSE false
    END)))`
