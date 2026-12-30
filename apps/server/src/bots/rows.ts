import { BOT_AGENT_DEFAULTS } from "@nawah/contracts"
import type {
  AskAccess,
  BotAvatar,
  BotId,
  BotKind,
  GroupId,
  TeamLimits,
  Gates,
  Initiative,
  ChatAccess,
  LevelCaps,
  UseAccess,
  BotWithStatus,
  ChatMode,
  ConnectorId,
  GuestAccess,
  ModelSelection,
  PersonId,
  RuntimeMode,
  T3ProjectId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { loadBlocklist, readSource, templateInfo } from "../templates/source.ts"
import { dedupe } from "../util.ts"

interface BotRow {
  readonly id: string
  readonly ownerId: string
  readonly handle: string
  readonly displayName: string
  readonly connectorId: string
  readonly t3ProjectId: string | null
  readonly t3ProjectName: string | null
  readonly computerName: string | null
  readonly replyIn: string
  readonly chatMode: string
  readonly guestAccess: string
  readonly useAccess: string
  readonly chatAccess: string
  readonly levelCaps: LevelCaps
  readonly paused: boolean
  readonly hideInT3: boolean
  readonly soul: string
  readonly instructions: string
  readonly recipeVersion: number
  readonly runtimeMode: string
  readonly model: ModelSelection | null
  readonly photoUpdatedAt: number | null
  readonly avatar: BotAvatar | null
  readonly createdAt: number
  readonly state: string | null
  readonly detail: string | null
  readonly role: string
  readonly askAccess: string
  readonly teamLimits: TeamLimits
  readonly initiative: string
  readonly gates: Gates
  readonly gatesFollowMode: boolean
  readonly kind: BotKind
  readonly homeGroupId: GroupId | null
  /** `template_source` as text, and the names of the Bot's template skills; null for everyone but its owner. */
  readonly templateSource: string | null
  readonly templateSkills: ReadonlyArray<string> | null
  readonly ownerName: string
  readonly aiCompany: string
  readonly aiCompanyName: string | null
  readonly privacyUrl: string | null
  readonly websiteUrl: string | null
}

/**
 * Bots with their status, as `viewer` may see them: only a Bot's owner gets its owner-only fields, others get them
 * empty (everyone, for a null viewer: never send that to the owner, whose copy it would replace). The state is "off" until the Bot logic (round 2) writes `bot_status`.
 */
export const loadBots = (sql: SqlClient.SqlClient, ids: ReadonlyArray<string>, viewer: PersonId | null) =>
  Effect.gen(function* () {
    if (ids.length === 0) return [] as Array<BotWithStatus>
    const rows = yield* sql<BotRow>`
      SELECT b.id, b.owner_id, a.handle, a.display_name, b.connector_id, b.t3_project_id,
             CASE WHEN b.owner_id = ${viewer} THEN b.t3_project_name END AS t3_project_name,
             b.reply_in, b.chat_mode, b.guest_access, b.use_access, b.chat_access, b.level_caps, b.paused, b.hide_in_t3,
             CASE WHEN b.owner_id = ${viewer} THEN b.soul ELSE '' END AS soul,
             CASE WHEN b.owner_id = ${viewer} THEN b.instructions ELSE '' END AS instructions, b.recipe_version, b.runtime_mode, b.model, a.photo_updated_at, b.avatar, b.created_at, s.state, s.detail,
             b.role, b.ask_access, b.team_limits, o.display_name AS owner_name, b.ai_company, b.ai_company_name,
             b.privacy_url, b.website_url,
             b.initiative, b.gates, b.gates_follow_mode, b.kind, b.home_group_id,
             CASE WHEN b.owner_id = ${viewer} THEN k.name END AS computer_name,
             CASE WHEN b.owner_id = ${viewer} THEN b.template_source::text END AS template_source,
             CASE WHEN b.owner_id = ${viewer} AND b.template_source IS NOT NULL
               THEN jsonb_path_query_array(b.template_skills, '$[*].name') END AS template_skills
      FROM bots b JOIN accounts a ON a.id = b.id JOIN accounts o ON o.id = b.owner_id LEFT JOIN connectors k ON k.id = b.connector_id LEFT JOIN bot_status s ON s.bot_id = b.id
      WHERE ${sql.in("b.id", dedupe(ids))} ORDER BY a.handle`
    const blocklist = rows.some((r) => r.templateSource !== null) ? yield* loadBlocklist(sql) : null
    return rows.map((r): BotWithStatus => ({
      bot: {
        // role, askAccess and teamLimits come with the teams slice (migration 0038).
        ...BOT_AGENT_DEFAULTS,
        role: r.role,
        askAccess: r.askAccess as AskAccess,
        teamLimits: r.teamLimits,
        initiative: r.initiative as Initiative,
        gates: { ...BOT_AGENT_DEFAULTS.gates, ...r.gates },
        gatesFollowMode: r.gatesFollowMode,
        kind: r.kind,
        homeGroupId: r.homeGroupId,
        template:
          r.templateSource === null || blocklist === null
            ? null
            : templateInfo(readSource(r.templateSource), r.templateSkills ?? [], blocklist),
        id: r.id as BotId,
        ownerId: r.ownerId as PersonId,
        handle: r.handle,
        displayName: r.displayName,
        connectorId: r.connectorId as ConnectorId,
        t3ProjectId: (r.t3ProjectId ?? "") as T3ProjectId,
        t3ProjectName: r.t3ProjectName ?? "",
        ownFolder: r.t3ProjectId === null,
        computerName: r.computerName,
        replyIn: r.replyIn as BotWithStatus["bot"]["replyIn"],
        chatMode: r.chatMode as ChatMode,
        guestAccess: r.guestAccess as GuestAccess,
        useAccess: r.useAccess as UseAccess,
        chatAccess: r.chatAccess as ChatAccess,
        levelCaps: r.levelCaps,
        paused: r.paused,
        hideInT3: r.hideInT3,
        soul: r.soul,
        instructions: r.instructions,
        recipeVersion: r.recipeVersion,
        runsOn: "owner",
        runtimeMode: r.runtimeMode as RuntimeMode,
        model: r.model,
        photoUpdatedAt: r.photoUpdatedAt,
        avatar: r.avatar,
        createdAt: r.createdAt,
        ownerName: r.ownerName,
        aiCompany: { key: r.aiCompany, name: r.aiCompanyName },
        privacyUrl: r.privacyUrl,
        websiteUrl: r.websiteUrl,
      },
      status: { botId: r.id as BotId, state: (r.state ?? "off") as BotWithStatus["status"]["state"], detail: r.detail },
    }))
  })
