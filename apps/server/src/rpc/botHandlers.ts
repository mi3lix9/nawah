import {
  Invalid,
  levelAtLeast,
  NotFound,
  type Answers,
  type ApprovalDecision,
  type ApprovalId,
  type ApprovalRuleId,
  type BotAvatar,
  type BotId,
  type BotKind,
  type BotPlace,
  type BotRequestId,
  type ChatMode,
  type ConversationId,
  type GrantLevel,
  type GrantSubjectKind,
  type GroupId,
  type GuestAccess,
  type RequestAnswer,
  type ConnectorId,
  type ModelSelection,
  type NewBotTemplate,
  type Photo,
  type ReplyIn,
  type RuntimeMode,
  type T3ProjectId,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { ApprovalService } from "../bots/ApprovalService.ts"
import { Bot } from "../bots/Bot.ts"
import { BotGrants } from "../bots/BotGrants.ts"
import { BotRequests } from "../bots/BotRequests.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { BotService, type BotChange } from "../bots/BotService.ts"
import { loadBots } from "../bots/rows.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { dieCluster } from "../cluster.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { syncBot, wentOffline } from "../connectors/online.ts"
import { TemplateBots } from "../templates/TemplateBots.ts"
import { T3Hiding } from "../bots/T3Hiding.ts"

/** Connector, Bot and approval RPCs of one socket: they run as the `CurrentPerson`. */
export const botHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const connectors = yield* ConnectorService
  const bots = yield* BotService
  const photos = yield* AccountPhotos
  const approvals = yield* ApprovalService
  const grants = yield* BotGrants
  const requests = yield* BotRequests
  const access = yield* BotAccess
  const conversations = yield* ConversationService
  const botClient = yield* Bot.client
  const sql = yield* SqlClient.SqlClient
  const made = yield* TemplateBots
  const hiding = yield* T3Hiding
  const workspace = yield* Workspace

  return {
    "connectors.list": () => connectors.list(me),
    "connectors.createLink": () => connectors.createLink(me),
    "connectors.revoke": (p: { connectorId: ConnectorId }) =>
      connectors.revoke(me, p.connectorId).pipe(Effect.andThen(wentOffline(p.connectorId))),
    "connectors.projects": (p: { connectorId: ConnectorId }) => connectors.projects(me, p.connectorId),

    "connectors.models": (p: { connectorId: ConnectorId }) => connectors.models(me, p.connectorId),

    "bots.list": () => bots.list(me),
    "bots.create": (p: {
      connectorId: ConnectorId
      t3ProjectId: T3ProjectId | null
      handle: string
      displayName: string
      replyIn: ReplyIn
      chatMode?: ChatMode
      guestAccess?: GuestAccess
      soul?: string
      instructions?: string
      runtimeMode: RuntimeMode
      model: ModelSelection | null
      avatar?: BotAvatar | null
      kind?: BotKind
      homeGroupId?: GroupId | null
      template?: NewBotTemplate
    }) =>
      Effect.suspend(() => {
        const { template, ...own } = p
        return template ? made.create(me, { ...own, template }) : bots.create(me, own)
      }).pipe(Effect.tap((bot) => syncBot(bot.connectorId))),
    "bots.update": (p: { botId: BotId } & BotChange) =>
      bots
        .update(me, p.botId, p)
        .pipe(
          Effect.tap((bot) =>
            p.hideInT3 === undefined ? Effect.void : Effect.forkDetach(hiding.sync(bot.connectorId)),
          ),
        ),
    "bots.guests": (p: { conversationId: ConversationId; query: string; limit: number }) =>
      Effect.gen(function* () {
        const { conversation } = yield* conversations.require(p.conversationId, me)
        if (conversation.kind !== "chat" && conversation.kind !== "room") return []
        const prefix = `${p.query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
        // Bots whose name fits, that aren't here, and whose guest level for me is at least `user`: BotAccess.levelOf for
        // the `guest` place, as one query (my own Bots; no block either way; a person grant, else a Group grant, else the
        // guest default. Grants other than `blocked` count only where `guestAccess` isn't `off`; only an "everywhere" Bot
        // has guest mode at all, for its owner too).
        const t = yield* now
        const found = yield* sql<{ id: string }>`
          SELECT b.id FROM bots b JOIN accounts a ON a.id = b.id
          WHERE (a.handle ILIKE ${prefix} OR a.display_name ILIKE ${prefix})
            AND NOT EXISTS (SELECT 1 FROM participants pp WHERE pp.conversation_id = ${p.conversationId} AND pp.member_id = b.id)
            AND b.kind = 'everywhere'
            AND ${workspace.mayAct(sql`b.owner_id`, t)}
            AND (b.owner_id = ${me} OR (
              NOT EXISTS (SELECT 1 FROM blocks k
                WHERE (k.person_id = b.owner_id AND k.blocked_id = ${me}) OR (k.person_id = ${me} AND k.blocked_id = b.owner_id))
              AND COALESCE(
                (SELECT g.level IN ('trusted', 'user') AND b.guest_access <> 'off'
                  FROM bot_grants g WHERE g.bot_id = b.id AND g.subject_kind = 'person' AND g.subject_id = ${me}),
                CASE
                  WHEN b.guest_access <> 'off' AND EXISTS (SELECT 1 FROM bot_grants g
                    JOIN group_members m ON m.group_id = g.subject_id AND m.member_id = ${me}
                    WHERE g.bot_id = b.id AND g.subject_kind = 'group' AND g.level IN ('trusted', 'user')) THEN true
                  WHEN EXISTS (SELECT 1 FROM bot_grants g
                    JOIN group_members m ON m.group_id = g.subject_id AND m.member_id = ${me}
                    WHERE g.bot_id = b.id AND g.subject_kind = 'group' AND g.level = 'blocked') THEN false
                  WHEN b.guest_access = 'everyone' THEN true
                  WHEN b.guest_access = 'contacts' THEN ${workspace.coworkers(sql`b.owner_id`, sql`${me}`)} OR EXISTS (
                    SELECT 1 FROM contacts c WHERE c.person_id = b.owner_id AND c.contact_id = ${me})
                  WHEN b.guest_access = 'groups' THEN EXISTS (
                    SELECT 1 FROM group_members mine JOIN group_members theirs ON theirs.group_id = mine.group_id
                    WHERE mine.member_id = ${me} AND theirs.member_id = b.owner_id)
                  ELSE false
                END)))
          ORDER BY a.handle LIMIT ${Math.min(p.limit, 100)}`.pipe(Effect.orDie)
        const ids = found.map((c) => c.id)
        return yield* loadBots(sql, ids, me).pipe(Effect.orDie)
      }),
    "bots.setPhoto": (p: { botId: BotId; photo: Photo | null }) => photos.setBot(me, p.botId, p.photo),
    "bots.delete": (p: { botId: BotId }) =>
      bots
        .requireOwner(me, p.botId)
        .pipe(Effect.andThen(botClient(p.botId).Retire().pipe(dieCluster)), Effect.andThen(bots.remove(me, p.botId))),
    "bots.openChat": (p: { botId: BotId }) => bots.openChat(me, p.botId),
    "bots.skills": (p: { botId: BotId }) =>
      Effect.gen(function* () {
        const bot = yield* bots.load(p.botId)
        if (!bot) return yield* new NotFound({ what: "bot", id: p.botId })
        // Anyone who may use it somewhere: where it is a member, in a Bot Chat, or as a guest.
        let allowed = bot.ownerId === me
        // One of our shared Groups for each "Who can use it" a Group may have of its own; without any, the Bot's.
        const shared = yield* sql<{ groupId: string }>`
          SELECT DISTINCT ON (bp.use_access) theirs.group_id
          FROM group_members mine JOIN group_members theirs ON theirs.group_id = mine.group_id AND theirs.member_id = ${p.botId}
            LEFT JOIN bot_places bp ON bp.bot_id = theirs.member_id AND bp.group_id = theirs.group_id
          WHERE mine.member_id = ${me} AND ${workspace.groupShown(sql`theirs.group_id`)}`.pipe(Effect.orDie)
        const places: ReadonlyArray<readonly [BotPlace, string | null]> = [
          ...(shared.length === 0 ? [["member", null] as const] : shared.map((g) => ["member", g.groupId] as const)),
          ["chat", null],
          ["guest", null],
        ]
        for (const [where, groupId] of places)
          if (!allowed) allowed = levelAtLeast(yield* access.levelOf(p.botId, me, where, groupId), "user")
        if (!allowed) return []
        const skills = yield* connectors.skills(bot.connectorId, bot.t3ProjectId, bot.handle, bot.model)
        // Where they are on the computer is its owner's to know.
        return bot.ownerId === me ? skills : skills.map((skill) => ({ ...skill, place: null }))
      }),
    "bots.grants": (p: { botId: BotId; afterCreatedAt?: number | null; afterSubjectId?: string | null }) =>
      grants.list(me, p.botId, p.afterCreatedAt ?? null, p.afterSubjectId ?? null),
    "bots.setGrant": (p: { botId: BotId; subjectKind: GrantSubjectKind; subjectId: string; level: GrantLevel }) =>
      grants.set(me, p.botId, p.subjectKind, p.subjectId, p.level),
    "bots.removeGrant": (p: { botId: BotId; subjectKind: GrantSubjectKind; subjectId: string }) =>
      grants.remove(me, p.botId, p.subjectKind, p.subjectId),
    "bots.requests": (p: { before?: number | null } = {}) => requests.list(me, p.before ?? null),
    "bots.answerRequest": (p: { requestId: BotRequestId; answer: RequestAnswer }) =>
      Effect.gen(function* () {
        const answered = yield* requests.answer(me, p.requestId, p.answer)
        // Allowed: the turn the person asked for runs now (as a `user` for this one time, or under their new grant).
        if (answered.state === "allowed" || answered.state === "always")
          yield* botClient(answered.botId)
            .Trigger({ conversationId: answered.conversationId, messageId: answered.triggerMessageId, granted: true })
            .pipe(dieCluster)
        return answered
      }),
    "bots.activity": (p: { botId: BotId; before: number | null; limit: number }) =>
      bots.activity(me, p.botId, p.before, p.limit),
    // The Bot's entity decides who may stop a turn: the owner any, someone else the ones they asked for.
    "bots.stop": (p: { botId: BotId; turnId: TurnId }) =>
      Effect.gen(function* () {
        if (!(yield* bots.load(p.botId))) return yield* new NotFound({ what: "bot", id: p.botId })
        return yield* botClient(p.botId).Stop({ turnId: p.turnId, actor: me }).pipe(dieCluster)
      }),
    // Runners are gone; older apps still ask (specs/bot-model/SPEC.md §1).
    "bots.myRunner": () => Effect.succeed(null),
    "bots.setRunner": () => Effect.fail(new Invalid({ message: "A Bot runs only on its owner's computer" })),
    "bots.removeRunner": () => Effect.void,

    "bots.newConversation": (p: { conversationId: ConversationId }) =>
      Effect.gen(function* () {
        const [row] = yield* sql<{ botId: string | null }>`
          SELECT bot_id FROM conversations WHERE id = ${p.conversationId} AND kind = 'bot-chat'`.pipe(Effect.orDie)
        if (!row?.botId) return yield* new NotFound({ what: "conversation", id: p.conversationId })
        return yield* botClient(row.botId as BotId)
          .NewConversation({ conversationId: p.conversationId, actor: me })
          .pipe(dieCluster)
      }),

    "approvals.get": (p: { approvalId: ApprovalId }) => approvals.get(me, p.approvalId),
    "approvals.pending": (p: { before?: number | null } = {}) => approvals.pending(me, p.before ?? null),
    "approvals.decide": (p: { approvalId: ApprovalId; decision: ApprovalDecision }) =>
      Effect.gen(function* () {
        const found = yield* approvals.find(p.approvalId)
        if (!found) return yield* new NotFound({ what: "approval", id: p.approvalId })
        // The entity checks ownership again; this keeps a stranger from poking any Bot's entity.
        return yield* botClient(found.approval.botId)
          .Decide({ approvalId: p.approvalId, decision: p.decision, actor: me })
          .pipe(dieCluster)
      }),
    "approvals.answer": (p: { approvalId: ApprovalId; answers: Answers }) =>
      Effect.gen(function* () {
        const found = yield* approvals.find(p.approvalId)
        if (!found) return yield* new NotFound({ what: "approval", id: p.approvalId })
        return yield* botClient(found.approval.botId)
          .Answer({ approvalId: p.approvalId, answers: p.answers, actor: me })
          .pipe(dieCluster)
      }),
    "approvals.rules": (p: { botId: BotId }) => approvals.rules(me, p.botId),
    "approvals.removeRule": (p: { ruleId: ApprovalRuleId }) => approvals.removeRule(me, p.ruleId),
  }
})
