import {
  NotFound,
  type Answers,
  type ApprovalDecision,
  type ApprovalId,
  type ApprovalRuleId,
  type BotId,
  type ChatMode,
  type ConversationId,
  type GuestAccess,
  type ConnectorId,
  type ModelSelection,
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
import { guestAllowed } from "../bots/guest.ts"
import { BotService } from "../bots/BotService.ts"
import { loadBots } from "../bots/rows.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { dieCluster } from "../cluster.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { syncBot, wentOffline } from "../connectors/online.ts"

/** Connector, Bot and approval RPCs of one socket: they run as the `CurrentPerson`. */
export const botHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const connectors = yield* ConnectorService
  const bots = yield* BotService
  const photos = yield* AccountPhotos
  const approvals = yield* ApprovalService
  const conversations = yield* ConversationService
  const botClient = yield* Bot.client
  const sql = yield* SqlClient.SqlClient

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
      t3ProjectId: T3ProjectId
      handle: string
      displayName: string
      replyIn: ReplyIn
      chatMode?: ChatMode
      guestAccess?: GuestAccess
      runtimeMode: RuntimeMode
      model: ModelSelection | null
    }) => bots.create(me, p).pipe(Effect.tap((bot) => syncBot(bot.connectorId))),
    "bots.update": (p: {
      botId: BotId
      displayName: string
      replyIn: ReplyIn
      chatMode?: ChatMode
      guestAccess?: GuestAccess
      runtimeMode: RuntimeMode
      model: ModelSelection | null
    }) => bots.update(me, p.botId, p),
    "bots.guests": (p: { conversationId: ConversationId; query: string; limit: number }) =>
      Effect.gen(function* () {
        const { conversation } = yield* conversations.require(p.conversationId, me)
        if (conversation.kind !== "chat" && conversation.kind !== "room") return []
        const prefix = `${p.query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
        const ids = yield* sql<{ id: string }>`
          SELECT b.id FROM bots b JOIN accounts a ON a.id = b.id
          WHERE ${guestAllowed(sql, me)} AND (a.handle ILIKE ${prefix} OR a.display_name ILIKE ${prefix})
            AND NOT EXISTS (SELECT 1 FROM participants pp WHERE pp.conversation_id = ${p.conversationId} AND pp.member_id = b.id)
          ORDER BY a.handle LIMIT ${p.limit}`.pipe(Effect.orDie)
        return yield* loadBots(
          sql,
          ids.map((r) => r.id),
        ).pipe(Effect.orDie)
      }),
    "bots.setPhoto": (p: { botId: BotId; photo: Photo | null }) => photos.setBot(me, p.botId, p.photo),
    "bots.delete": (p: { botId: BotId }) =>
      bots
        .requireOwner(me, p.botId)
        .pipe(Effect.andThen(botClient(p.botId).Retire().pipe(dieCluster)), Effect.andThen(bots.remove(me, p.botId))),
    "bots.openChat": (p: { botId: BotId }) => bots.openChat(me, p.botId),
    "bots.stop": (p: { botId: BotId; turnId: TurnId }) =>
      bots
        .requireOwner(me, p.botId)
        .pipe(Effect.andThen(botClient(p.botId).Stop({ turnId: p.turnId, actor: me }).pipe(dieCluster))),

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
    "approvals.pending": () => approvals.pending(me),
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
