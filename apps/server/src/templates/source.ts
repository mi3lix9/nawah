import {
  type BotTemplateInfo,
  BotTemplatePackage,
  type PersonId,
  type TemplateBlock,
  TemplateBlocklist,
  templateBlock,
  TemplateRef,
  TemplateSkill,
} from "@nawah/contracts"
import { Effect, Schema } from "effect"
import type { SqlClient } from "effect/sql"
import type { Workspace } from "../workspace/Workspace.ts"
import type { TemplateConfig } from "./TemplateSettings.ts"

/** Where a Bot was made from, as `bots.template_source` keeps it. */
export const TemplateOriginRow = Schema.Struct({
  ref: TemplateRef,
  name: Schema.String,
  version: Schema.NullOr(Schema.Int),
  commit: Schema.NullOr(Schema.String),
  digest: Schema.String,
  /** GitHub's own numbers: a new name hides neither a block nor another repository that took the old one. */
  repositoryId: Schema.NullOr(Schema.Int),
  ownerId: Schema.NullOr(Schema.Int),
})
export type TemplateOriginRow = typeof TemplateOriginRow.Type

// The app's database client renames keys, inside jsonb too (`_tag`): select these columns as text and read them here.
export const readSource = Schema.decodeUnknownSync(Schema.fromJsonString(TemplateOriginRow))
export const readPackageRow = Schema.decodeUnknownSync(Schema.fromJsonString(BotTemplatePackage))
export const readSkillsRow = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(TemplateSkill)))
const readBlocklist = Schema.decodeUnknownSync(Schema.fromJsonString(TemplateBlocklist))

const NOTHING: TemplateBlocklist = { repositories: [], owners: [], digests: [] }

/** The public gallery's blocklist, as it was last read. */
export const loadBlocklist = (sql: SqlClient.SqlClient) =>
  sql<{ blocklist: string }>`
    SELECT blocklist::text AS blocklist FROM template_gallery WHERE blocklist IS NOT NULL`.pipe(
    Effect.map(([row]) => (row ? readBlocklist(row.blocklist) : NOTHING)),
  )

/** Whether a server admin keeps `bot_templates t` out of the gallery: this template, or all of its author's. */
export const isDelisted = (sql: SqlClient.SqlClient) =>
  sql`(t.delisted OR EXISTS (
    SELECT 1 FROM bot_template_delistings d WHERE d.author_id = t.author_id AND d.digest = ''))`

/** Who may take templates out of this server's gallery: `NAWAH_ADMINS`, the server's owner and a workspace's admins. */
export const canUnlist = (workspace: Workspace["Service"], { adminIds }: TemplateConfig, me: PersonId) =>
  adminIds.has(me) ? Effect.succeed(true) : workspace.isAdmin(me)

/** Why a template is taken down, or null. */
export const blockOf = (
  blocklist: TemplateBlocklist,
  { ref, repositoryId, ownerId, digest }: Pick<TemplateOriginRow, "ref" | "repositoryId" | "ownerId" | "digest">,
): TemplateBlock | null => {
  if (ref._tag === "github")
    return templateBlock(blocklist, { repository: ref.repository, repositoryId, ownerId, digest })
  return blocklist.digests.includes(digest) ? "digest" : null
}

export const templateInfo = (
  source: TemplateOriginRow,
  skills: ReadonlyArray<string>,
  blocklist: TemplateBlocklist,
): BotTemplateInfo => ({
  ref: source.ref,
  name: source.name,
  version: source.version,
  commit: source.commit,
  digest: source.digest,
  skills,
  blocked: blockOf(blocklist, source),
})
