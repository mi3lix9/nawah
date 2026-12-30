import {
  type AgainstRules,
  aiCompanyOf,
  known,
  needsProviderName,
  Conflict,
  isReservedHandle,
  Forbidden,
  Invalid,
  NotFound,
  type AiCompany,
  type Bot,
  type BotActivityItem,
  type BotAvatar,
  type BotId,
  type BotKind,
  type BotStatus,
  type BotTemplatePackage,
  type BotWithStatus,
  type ChatAccess,
  type ChatMode,
  type ConnectorId,
  type Conversation,
  type ConversationId,
  type GroupId,
  type GuestAccess,
  type LevelCaps,
  type ModelSelection,
  type PersonId,
  type ReplyIn,
  type RuntimeMode,
  type T3ProjectId,
  type UseAccess,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef, withinCap } from "../config/ownerSettings.ts"
import { WordFilter } from "../safety/WordFilter.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { endT3Threads } from "../consent/mayRead.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { eraseConversation } from "../conversations/erase.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupNotices } from "../groups/GroupNotices.ts"
import { joinRows, tellBotJoined } from "../groups/membership.ts"
import { accountPhotoKey, PhotoStore } from "../groups/PhotoStore.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import type { TemplateOriginRow } from "../templates/source.ts"
import { asMember, asPerson, dedupe, newId, now } from "../util.ts"
import { drawable } from "./avatar.ts"
import { lockBots } from "./kinds.ts"
import { loadBots } from "./rows.ts"

export interface BotRow {
  readonly id: BotId
  readonly ownerId: PersonId
  readonly handle: string
  readonly displayName: string
  readonly connectorId: ConnectorId
  /** null: its own folder. */
  readonly t3ProjectId: T3ProjectId | null
  readonly t3ProjectName: string | null
  readonly replyIn: ReplyIn
  readonly chatMode: ChatMode
  readonly guestAccess: GuestAccess
  readonly useAccess: UseAccess
  readonly chatAccess: ChatAccess
  readonly levelCaps: LevelCaps
  readonly paused: boolean
  readonly hideInT3: boolean
  readonly soul: string
  readonly instructions: string
  readonly recipeVersion: number
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
  readonly gatesFollowMode: boolean
  readonly kind: BotKind
  /** The Group of a "group" Bot, null for the others. */
  readonly homeGroupId: GroupId | null
  /** Where its text goes (specs/bot-consent/SPEC.md §1). */
  readonly company: AiCompany
}

export interface NewBot {
  readonly connectorId: ConnectorId
  /** null: its own folder. */
  readonly t3ProjectId: T3ProjectId | null
  readonly handle: string
  readonly displayName: string
  readonly replyIn: ReplyIn
  /** Left out: "threads". */
  readonly chatMode?: ChatMode | undefined
  /** Left out: "off". */
  readonly guestAccess?: GuestAccess | undefined
  /** Left out: "". */
  readonly soul?: string | undefined
  readonly instructions?: string | undefined
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
  readonly avatar?: BotAvatar | null | undefined
  /** Left out: "everywhere". */
  readonly kind?: BotKind | undefined
  /** A "group" Bot's Group, which it joins as it is made. */
  readonly homeGroupId?: GroupId | null | undefined
  /** What it is made from, already checked (`TemplateBots.create`): its skills and where it came from are kept. */
  readonly template?: { readonly source: TemplateOriginRow; readonly package: BotTemplatePackage } | undefined
}

/** What `bots.update` may change; a field left out stays as it is. */
export type BotChange = {
  readonly [
    K in
      | "displayName"
      | "replyIn"
      | "chatMode"
      | "guestAccess"
      | "useAccess"
      | "chatAccess"
      | "levelCaps"
      | "paused"
      | "hideInT3"
      | "soul"
      | "instructions"
      | "runtimeMode"
      | "model"
  ]?: BotRow[K] | undefined
} & {
  readonly avatar?: BotAvatar | null | undefined
  readonly privacyUrl?: string | null | undefined
  readonly websiteUrl?: string | null | undefined
}

/** Where a Bot moves to, checked. */
export interface BotMove {
  readonly connectorId: ConnectorId
  readonly t3ProjectId: T3ProjectId | null
  readonly t3ProjectName: string | null
  /** The new computer lists the Bot's model; if not, the Bot goes back to the default one. */
  readonly keepModel: boolean
  /** The AI company its text goes to there. */
  readonly company: AiCompany
}

/** The home Group a kind goes with: a Group for "group", none for the others. */
export const homeOf = (
  kind: BotKind,
  homeGroupId: GroupId | null | undefined,
): Effect.Effect<GroupId | null, Invalid> => {
  if (kind === "group")
    return homeGroupId ? Effect.succeed(homeGroupId) : Effect.fail(new Invalid({ message: "Pick the Bot's Group" }))
  return homeGroupId
    ? Effect.fail(new Invalid({ message: "Only a Bot for one Group has a home Group" }))
    : Effect.succeed(null)
}

/** Refuses the settings a kind has no room for: guest mode and other people's Bot Chats are an "everywhere" Bot's. */
const requireOpen = (
  kind: BotKind,
  change: { readonly guestAccess?: GuestAccess | undefined; readonly chatAccess?: ChatAccess | undefined },
): Effect.Effect<void, Invalid> => {
  if (kind === "everywhere") return Effect.void
  const who = kind === "me" ? "A Bot only for you" : "A Bot for one Group"
  if ((change.guestAccess ?? "off") !== "off") return Effect.fail(new Invalid({ message: `${who} has no guest mode` }))
  if ((change.chatAccess ?? "owner") !== "owner")
    return Effect.fail(new Invalid({ message: `${who} has no Bot Chats with other people` }))
  return Effect.void
}

export class BotService extends Context.Service<
  BotService,
  {
    load(botId: BotId): Effect.Effect<BotRow | null>
    list(me: PersonId): Effect.Effect<Array<BotWithStatus>>
    /** Owner of the connector only. The handle must be free among people and Bots. A "group" Bot needs `AddBots` there. */
    create(me: PersonId, input: NewBot): Effect.Effect<Bot, NotFound | Forbidden | Conflict | Invalid | AgainstRules>
    /** Invalid for guest mode or a wider `chatAccess` on a Bot whose kind has none. */
    update(
      me: PersonId,
      botId: BotId,
      change: BotChange,
    ): Effect.Effect<Bot, NotFound | Forbidden | Invalid | AgainstRules>
    /**
     * Checks a move (owner only; the entity does it). null: the Bot is already there. Invalid out of its own folder, or to
     * a computer that can't write skills, for a Bot with a template's skills.
     */
    planMove(
      me: PersonId,
      botId: BotId,
      connectorId: ConnectorId,
      t3ProjectId: T3ProjectId | null,
    ): Effect.Effect<BotMove | null, NotFound | Forbidden | Invalid>
    remove(me: PersonId, botId: BotId): Effect.Effect<void, NotFound | Forbidden>
    /** The owner, or anyone `chatAccess` lets in with a level of at least `user` (`BotAccess`). */
    openChat(me: PersonId, botId: BotId): Effect.Effect<Conversation, NotFound | Forbidden>
    /** Stores the Bot's status and tells everyone who shares a conversation with it. */
    setStatus(botId: BotId, status: Pick<BotStatus, "state" | "detail">): Effect.Effect<void>
    /** The Bot changed: everyone who sees it replaces their copy, each with the fields they may see. Answers the owner's. */
    announce(botId: BotId): Effect.Effect<Bot>
    /** Its text goes to this company from now on: its T3 threads with other people's words end (specs/bot-consent/SPEC.md §1). */
    setCompany(botId: BotId, company: AiCompany): Effect.Effect<void>
    /** The people who see this Bot: its owner and everyone in a conversation it is in. */
    audience(botId: BotId): Effect.Effect<Array<PersonId>>
    /** Owner only: turns other people started, newest first; `before` is the `startedAt` of the last item of the previous page. */
    activity(
      me: PersonId,
      botId: BotId,
      before: number | null,
      limit: number,
    ): Effect.Effect<Array<BotActivityItem>, NotFound | Forbidden>
    /** NotFound if there is no such Bot, Forbidden if `me` doesn't own it. */
    requireOwner(me: PersonId, botId: BotId): Effect.Effect<BotRow, NotFound | Forbidden>
  }
>()("@nawah/server/bots/BotService") {
  static readonly layer = Layer.effect(
    BotService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const photos = yield* PhotoStore
      const workspace = yield* Workspace
      const filter = yield* WordFilter
      const connectors = yield* ConnectorService
      const conversations = yield* ConversationService
      const events = yield* LiveEvents
      const access = yield* BotAccess
      const permissions = yield* GroupPermissions
      const notices = yield* GroupNotices
      const { rules } = yield* OwnerSettingsRef

      const load = Effect.fn("BotService.load")(function* (botId: BotId) {
        const [row] = yield* sql<BotRow>`
          SELECT id, owner_id, handle, display_name, connector_id, t3_project_id, t3_project_name, reply_in,
                 chat_mode, guest_access, use_access, chat_access, level_caps, paused, hide_in_t3, soul, instructions,
                 recipe_version, runtime_mode, model, gates_follow_mode, bots.kind, home_group_id,
                 jsonb_build_object('key', ai_company, 'name', ai_company_name) AS company
          FROM bots JOIN accounts USING (id) WHERE id = ${botId}`
        return row ?? null
      }, Effect.orDie)

      const requireOwner = Effect.fn("BotService.requireOwner")(function* (me: PersonId, botId: BotId) {
        const bot = yield* load(botId)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        if (bot.ownerId !== me) return yield* new Forbidden(known("bot-not-yours"))
        return bot
      })

      const list = Effect.fn("BotService.list")(function* (me: PersonId) {
        const ids = yield* sql<{
          id: string
        }>`SELECT id FROM bots JOIN accounts USING (id) WHERE owner_id = ${me} ORDER BY handle LIMIT 100`
        return yield* loadBots(
          sql,
          ids.map((r) => r.id),
          me,
        )
      }, Effect.orDie)

      /** The AI company behind a model. A provider only the computer can name is asked for, if the computer is on. */
      const companyOf = Effect.fnUntraced(function* (
        me: PersonId,
        connectorId: ConnectorId,
        model: ModelSelection | null,
      ) {
        const models = needsProviderName(model)
          ? yield* connectors.models(me, connectorId).pipe(Effect.orElseSucceed(() => []))
          : []
        const provider = models.find((m) => m.selection.instanceId === model?.instanceId)?.provider ?? null
        return aiCompanyOf(model, provider, me)
      })

      const setCompany = Effect.fn("BotService.setCompany")(function* (botId: BotId, company: AiCompany) {
        yield* sql.withTransaction(
          Effect.gen(function* () {
            const changed = yield* sql`
              UPDATE bots SET ai_company = ${company.key}, ai_company_name = ${company.name}
              WHERE id = ${botId} AND ai_company <> ${company.key} RETURNING id`
            if (changed.length > 0) yield* endT3Threads(sql, sql`${botId}`)
          }),
        )
      }, Effect.orDie)

      const create = Effect.fn("BotService.create")(function* (me: PersonId, input: NewBot) {
        if (!(yield* workspace.mine(me)).canCreateBots)
          return yield* new Forbidden({
            message:
              rules.createBots === "off"
                ? "New Bots are off on this server"
                : "Only admins can make Bots on this server",
          })
        yield* withinCap(rules, input.runtimeMode)
        const kind = input.kind ?? "everywhere"
        yield* filter.check([input.displayName, input.handle])
        const home = yield* homeOf(kind, input.homeGroupId)
        yield* requireOpen(kind, input)
        const avatar = input.avatar ? JSON.stringify(yield* drawable(input.avatar)) : null
        const projectName = yield* connectors.projectName(me, input.connectorId, input.t3ProjectId)
        if (isReservedHandle(input.handle)) return yield* new Conflict({ message: "That handle is taken" })
        const id = newId("b") as BotId
        const t = yield* now
        const from = input.template
        const company = yield* companyOf(me, input.connectorId, input.model)
        const joined = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              if (home !== null) {
                yield* lockBots(sql, me)
                yield* permissions.require(inGroup(home), me, "AddBots")
              }
              yield* sql`
              INSERT INTO accounts (id, kind, handle, display_name) VALUES (${id}, 'bot', ${input.handle}, ${input.displayName})`
              yield* sql`
              INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, chat_mode, guest_access,
                                soul, instructions, recipe_version, runtime_mode, model, avatar, kind, home_group_id, created_at,
                                template_source, template_package, template_skills, ai_company, ai_company_name)
              VALUES (${id}, ${me}, ${input.connectorId}, ${input.t3ProjectId}, ${projectName}, ${input.replyIn},
                      ${input.chatMode ?? "threads"}, ${input.guestAccess ?? "off"}, ${input.soul ?? ""},
                      ${input.instructions ?? ""}, ${input.soul || input.instructions ? 1 : 0},
                      ${input.runtimeMode}, ${input.model === null ? null : JSON.stringify(input.model)}::jsonb, ${avatar}::jsonb,
                      ${kind}, ${home}, ${t}, ${from ? JSON.stringify(from.source) : null}::jsonb,
                      ${from ? JSON.stringify(from.package) : null}::jsonb,
                      ${JSON.stringify(from?.package.skills ?? [])}::jsonb, ${company.key}, ${company.name})`
              yield* sql`INSERT INTO bot_status (bot_id, state, detail) VALUES (${id}, 'off', 'off, messages wait')`
              return home === null ? null : yield* joinRows(sql, permissions, home, id, "member", me)
            }),
          )
          .pipe(
            // A taken handle, even one a racing create or sign-up just took: the accounts unique index decides.
            Effect.catchTag("SqlError", () => Effect.fail(new Conflict({ message: "That handle is taken" }))),
          )
        if (joined !== null) yield* tellBotJoined(sql, events, notices, me, joined)
        return yield* announce(id)
      })

      const update = Effect.fn("BotService.update")(function* (me: PersonId, botId: BotId, change: BotChange) {
        const bot = yield* requireOwner(me, botId)
        // A mode from before the cap may be saved again (its turns are capped anyway); a new one must fit.
        if (change.runtimeMode !== undefined && change.runtimeMode !== bot.runtimeMode)
          yield* withinCap(rules, change.runtimeMode)
        if (change.displayName !== undefined && change.displayName !== bot.displayName)
          yield* filter.check([change.displayName])
        const { soul = null, instructions = null } = change
        const model = change.model ? JSON.stringify(change.model) : null
        const avatar = change.avatar ? JSON.stringify(yield* drawable(change.avatar)) : null
        const levelCaps = change.levelCaps ? JSON.stringify(change.levelCaps) : null
        const company = change.model === undefined ? null : yield* companyOf(me, bot.connectorId, change.model)
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockBots(sql, me)
              const [bot] = yield* sql<{ kind: BotKind }>`SELECT kind FROM bots WHERE id = ${botId}`
              if (bot) yield* requireOpen(bot.kind, change)
              if (change.displayName !== undefined)
                yield* sql`UPDATE accounts SET display_name = ${change.displayName} WHERE id = ${botId}`
              yield* sql`
                UPDATE bots SET reply_in = COALESCE(${change.replyIn ?? null}, reply_in),
                                runtime_mode = COALESCE(${change.runtimeMode ?? null}, runtime_mode),
                                chat_mode = COALESCE(${change.chatMode ?? null}, chat_mode),
                                guest_access = COALESCE(${change.guestAccess ?? null}, guest_access),
                                use_access = COALESCE(${change.useAccess ?? null}, use_access),
                                chat_access = COALESCE(${change.chatAccess ?? null}, chat_access),
                                level_caps = COALESCE(${levelCaps}::jsonb, level_caps),
                                paused = COALESCE(${change.paused ?? null}, paused),
                                -- A change asks its computer to tag or untag the threads from before (T3Hiding).
                                t3_hidden_synced = t3_hidden_synced AND COALESCE(${change.hideInT3 ?? null} = hide_in_t3, true),
                                hide_in_t3 = COALESCE(${change.hideInT3 ?? null}, hide_in_t3),
                                recipe_version = recipe_version + CASE
                                  WHEN ${soul}::text <> soul OR ${instructions}::text <> instructions THEN 1 ELSE 0 END,
                                soul = COALESCE(${soul}, soul),
                                instructions = COALESCE(${instructions}, instructions),
                                model = CASE WHEN ${change.model === undefined} THEN model ELSE ${model}::jsonb END,
                                avatar = CASE WHEN ${change.avatar === undefined} THEN avatar ELSE ${avatar}::jsonb END,
                                privacy_url = CASE WHEN ${change.privacyUrl === undefined} THEN privacy_url ELSE ${change.privacyUrl ?? null}::text END,
                                website_url = CASE WHEN ${change.websiteUrl === undefined} THEN website_url ELSE ${change.websiteUrl ?? null}::text END
                WHERE id = ${botId}`
              // In the same step as the model: no turn runs on the new one with the old company's answers.
              if (company !== null) yield* setCompany(botId, company)
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        return yield* announce(botId)
      })

      const planMove = Effect.fn("BotService.planMove")(function* (
        me: PersonId,
        botId: BotId,
        connectorId: ConnectorId,
        t3ProjectId: T3ProjectId | null,
      ) {
        const { model, ...bot } = yield* requireOwner(me, botId)
        const t3ProjectName = yield* connectors.projectName(me, connectorId, t3ProjectId)
        const [skilled] = yield* sql`SELECT 1 FROM bots WHERE id = ${botId} AND template_skills <> '[]'`.pipe(
          Effect.orDie,
        )
        if (skilled) yield* connectors.requireSkills(me, connectorId, t3ProjectId)
        if (bot.connectorId === connectorId && bot.t3ProjectId === t3ProjectId) return null
        const there =
          model === null || bot.connectorId === connectorId
            ? null
            : ((yield* connectors.models(me, connectorId)).find(
                ({ selection }) => selection.instanceId === model.instanceId && selection.model === model.model,
              ) ?? "missing")
        const keepModel = there !== "missing"
        const company =
          bot.connectorId === connectorId
            ? bot.company
            : aiCompanyOf(keepModel ? model : null, there === null || !keepModel ? null : there.provider, bot.ownerId)
        return { connectorId, t3ProjectId, t3ProjectName, keepModel, company }
      })

      const audience = Effect.fn("BotService.audience")(function* (botId: BotId) {
        const rows = yield* sql<{ memberId: string }>`
          SELECT DISTINCT other.member_id FROM participants mine
          JOIN conversations pc ON pc.id = mine.conversation_id AND pc.kind <> 'channel'
          JOIN participants other ON other.conversation_id = mine.conversation_id AND other.member_id LIKE 'p\\_%'
          WHERE mine.member_id = ${botId}
          UNION SELECT owner_id FROM bots WHERE id = ${botId}`
        return rows.map((r) => asPerson(r.memberId))
      }, Effect.orDie)

      const setStatus = Effect.fn("BotService.setStatus")(function* (
        botId: BotId,
        status: Pick<BotStatus, "state" | "detail">,
      ) {
        yield* sql`
          INSERT INTO bot_status (bot_id, state, detail) VALUES (${botId}, ${status.state}, ${status.detail})
          ON CONFLICT (bot_id) DO UPDATE SET state = EXCLUDED.state, detail = EXCLUDED.detail`.pipe(Effect.orDie)
        yield* events.publish(yield* audience(botId), { _tag: "BotStatusChanged", status: { botId, ...status } })
      })

      const announce = Effect.fn("BotService.announce")(function* (botId: BotId) {
        const [found] = yield* loadBots(sql, [botId], null).pipe(Effect.orDie)
        const { ownerId } = found!.bot
        const [mine] = yield* loadBots(sql, [botId], ownerId).pipe(Effect.orDie)
        yield* events.publish([ownerId], { _tag: "BotStatusChanged", ...mine! })
        const others = (yield* audience(botId)).filter((p) => p !== ownerId)
        yield* events.publish(others, { _tag: "BotStatusChanged", ...found! })
        return mine!.bot
      })

      const openChat = Effect.fn("BotService.openChat")(function* (me: PersonId, botId: BotId) {
        const bot = yield* load(botId)
        if (bot?.kind === "group")
          return yield* new Forbidden({ message: "This Bot answers only in its Group: it has no Bot Chat" })
        yield* access.require(botId, me, "chat", null)
        return yield* conversations.openBotChat(me, botId)
      })

      const activity = Effect.fn("BotService.activity")(function* (
        me: PersonId,
        botId: BotId,
        before: number | null,
        limit: number,
      ) {
        yield* requireOwner(me, botId)
        const rows = yield* sql<{
          id: string
          askerId: string
          askerName: string | null
          state: string
          t3ThreadId: string | null
          startedAt: number
          endedAt: number | null
          kind: string
          roomName: string | null
          groupName: string | null
          ownerIn: boolean
          here: boolean
        }>`
          SELECT t.id, t.asker_id, a.display_name AS asker_name, t.state, t.t3_thread_id, t.started_at, t.ended_at,
                 t.connector_id = b.connector_id AS here,
                 c.kind, r.name AS room_name, g.name AS group_name,
                 EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id = ${me}) AS owner_in
          FROM bot_turns t JOIN conversations c ON c.id = t.conversation_id JOIN bots b ON b.id = t.bot_id
            LEFT JOIN accounts a ON a.id = t.asker_id
            LEFT JOIN rooms r ON r.conversation_id = c.id
            LEFT JOIN groups g ON g.id = c.group_id
          WHERE t.bot_id = ${botId} AND t.asker_id IS NOT NULL AND t.asker_id <> ${me}
            AND ${workspace.groupShown(sql`c.group_id`)}
            AND (${before === null} OR t.started_at < ${before ?? 0})
          ORDER BY t.started_at DESC, t.id DESC LIMIT ${limit}`.pipe(Effect.orDie)
        return rows.map((r): BotActivityItem => ({
          turnId: r.id as BotActivityItem["turnId"],
          botId,
          personId: r.askerId as PersonId,
          personName: r.askerName ?? "",
          where:
            r.kind === "room" && r.groupName
              ? r.ownerIn
                ? `#${r.roomName ?? ""} · ${r.groupName}`
                : r.groupName
              : "a Chat",
          state: r.state,
          ranOn: "owner",
          // A thread on another computer (from before a move) can't be opened on this one.
          t3ThreadId: (r.here ? r.t3ThreadId : null) as BotActivityItem["t3ThreadId"],
          startedAt: r.startedAt,
          endedAt: r.endedAt,
        }))
      })

      const remove = Effect.fn("BotService.remove")(function* (me: PersonId, botId: BotId) {
        yield* requireOwner(me, botId)
        const people = yield* audience(botId)
        const chats = yield* sql<{ id: string }>`SELECT id FROM conversations WHERE bot_id = ${botId}`.pipe(
          Effect.orDie,
        )
        const groups = yield* sql<{
          groupId: string
        }>`SELECT group_id FROM group_members WHERE member_id = ${botId}`.pipe(Effect.orDie)
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Asked again here: one may have been opened since.
              for (const c of yield* sql<{
                id: string
              }>`SELECT id FROM conversations WHERE bot_id = ${botId} ORDER BY id`)
                yield* eraseConversation(c.id)
              // Deleting the account cascades to the Bot's rows (turns, approvals, rules, status) and memberships, and
              // frees its handle.
              yield* sql`DELETE FROM accounts WHERE id = ${botId}`
              // Last: when the store fails, the Bot is still there to delete again.
              yield* photos.remove(accountPhotoKey(botId))
            }),
          )
          .pipe(Effect.orDie, Effect.provideService(SqlClient.SqlClient, sql))
        const t = yield* now
        for (const c of chats)
          yield* events.publish([me], { _tag: "HomeRowRemoved", conversationId: c.id as ConversationId, groupId: null })
        for (const g of dedupe(groups.map((x) => x.groupId)))
          yield* events.publish(people, {
            _tag: "MemberChanged",
            member: { groupId: g as GroupId, memberId: asMember(botId), role: "member", joinedAt: t, roleIds: [] },
            removed: true,
          })
      })

      return BotService.of({
        load,
        list,
        create,
        update,
        planMove,
        remove,
        openChat,
        setStatus,
        setCompany,
        announce,
        audience,
        requireOwner,
        activity,
      })
    }),
  )
}
