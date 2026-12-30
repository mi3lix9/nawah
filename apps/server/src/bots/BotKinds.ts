import {
  type BotId,
  type BotKind,
  type BotKindChanges,
  type ConversationId,
  type Forbidden,
  type GroupId,
  type Invalid,
  type NotFound,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { GroupNotices } from "../groups/GroupNotices.ts"
import { dropRows, goneMember, joinBotRows, lockGroups, memberPersons, tellBotJoined } from "../groups/membership.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { asMember, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { BotService, homeOf } from "./BotService.ts"
import { lockBots, lostAutomations, pauseAutomations } from "./kinds.ts"

/** Switches where a Bot can be used (specs/bot-model/SPEC.md §2). Owner only. */
export class BotKinds extends Context.Service<
  BotKinds,
  {
    /** What `set` would take away now. */
    changes(
      me: PersonId,
      botId: BotId,
      kind: BotKind,
      homeGroupId: GroupId | null,
    ): Effect.Effect<BotKindChanges, NotFound | Forbidden | Invalid>
    /**
     * Leaves the places the kind has no room for, pauses the automations that need them, and joins a new home Group, all
     * at once. The caller `settleBots` it.
     */
    set(
      me: PersonId,
      botId: BotId,
      kind: BotKind,
      homeGroupId: GroupId | null,
    ): Effect.Effect<void, NotFound | Forbidden | Invalid>
  }
>()("@nawah/server/bots/BotKinds") {
  static readonly layer = Layer.effect(
    BotKinds,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const bots = yield* BotService
      const events = yield* LiveEvents
      const notices = yield* GroupNotices
      const permissions = yield* GroupPermissions
      const workspace = yield* Workspace

      /** The places the Bot is in now that a Bot of this kind can't be in. */
      const lost = Effect.fnUntraced(function* (me: PersonId, botId: BotId, kind: BotKind, home: GroupId | null) {
        if (kind === "everywhere") return { groups: [], channels: [], chats: [], automations: [] }
        const groups = yield* sql<BotKindChanges["groups"][number]>`
          SELECT g.id, g.name FROM group_members m JOIN groups g ON g.id = m.group_id
          WHERE m.member_id = ${botId} AND g.id IS DISTINCT FROM ${home} ORDER BY g.name, g.id`
        const channels = yield* sql<BotKindChanges["channels"][number]>`
          SELECT ch.id, ch.name FROM channel_members m JOIN channels ch ON ch.id = m.channel_id
          WHERE m.member_id = ${botId} ORDER BY ch.name, ch.id`
        const chats = yield* sql<{ id: ConversationId; personId: PersonId }>`
          SELECT c.id, p.member_id AS person_id FROM conversations c
            JOIN participants p ON p.conversation_id = c.id AND p.member_id <> ${botId}
          WHERE c.kind = 'bot-chat' AND c.bot_id = ${botId} AND (${kind === "group"} OR p.member_id <> ${me})`
        return { groups, channels, chats, automations: yield* lostAutomations(sql, botId, kind, home) }
      }, Effect.orDie)

      const changes = Effect.fn("BotKinds.changes")(function* (
        me: PersonId,
        botId: BotId,
        kind: BotKind,
        homeGroupId: GroupId | null,
      ) {
        const bot = yield* bots.requireOwner(me, botId)
        const { chats, groups, ...rest } = yield* lost(me, botId, kind, yield* homeOf(kind, homeGroupId))
        const others = chats.filter((c) => c.personId !== me).length
        return {
          ...rest,
          groups: yield* Effect.filter(groups, (g) => workspace.shows(g.id)),
          myBotChat: others < chats.length,
          otherBotChats: others,
          guestMode: kind !== "everywhere" && bot.guestAccess !== "off",
        }
      })

      const set = Effect.fn("BotKinds.set")(function* (
        me: PersonId,
        botId: BotId,
        kind: BotKind,
        homeGroupId: GroupId | null,
      ) {
        yield* bots.requireOwner(me, botId)
        const home = yield* homeOf(kind, homeGroupId)
        const { left, chats, joined } = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockBots(sql, me)
              if (home !== null) {
                const [inside] = yield* sql`
                  SELECT 1 FROM group_members WHERE group_id = ${home} AND member_id = ${botId}`
                if (inside) yield* permissions.requireMember(home, me)
                else yield* permissions.require(inGroup(home), me, "AddBots")
              }
              const { groups, channels, chats, automations } = yield* lost(me, botId, kind, home)
              // Together and in order, before any of them is touched: its owner may be leaving the company just now.
              yield* lockGroups(
                sql,
                yield* workspace.homeGroupId,
                [...groups.map((g) => g.id), ...(home === null ? [] : [home])],
                "SHARE",
              )
              for (const g of groups) yield* dropRows(sql, g.id, botId)
              for (const ch of channels) {
                yield* sql`DELETE FROM channel_members WHERE channel_id = ${ch.id} AND member_id = ${botId}`
                yield* sql`DELETE FROM participants WHERE member_id = ${botId}
                           AND conversation_id = (SELECT conversation_id FROM channels WHERE id = ${ch.id})`
              }
              // The messages stay: `openBotChat` brings the chat back when the Bot can have one again.
              for (const c of chats) yield* sql`DELETE FROM participants WHERE conversation_id = ${c.id}`
              yield* pauseAutomations(
                sql,
                automations.map((a) => a.id),
              )
              yield* sql`
                UPDATE bots SET kind = ${kind}, home_group_id = ${home},
                  chat_access = CASE WHEN ${kind === "everywhere"} THEN chat_access ELSE 'owner' END,
                  guest_access = CASE WHEN ${kind === "everywhere"} THEN guest_access ELSE 'off' END
                WHERE id = ${botId}`
              const joined = home === null ? null : yield* joinBotRows(sql, permissions, home, botId, me)
              return { left: groups.map((g) => g.id), chats, joined }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))

        const t = yield* now
        for (const groupId of left) {
          yield* events.publish(yield* memberPersons(sql, groupId), {
            _tag: "MemberChanged",
            member: goneMember(groupId, botId, t),
            removed: true,
          })
          yield* notices.post(groupId, { type: "left", member: asMember(botId) })
        }
        for (const c of chats)
          yield* events.publish([c.personId], { _tag: "HomeRowRemoved", conversationId: c.id, groupId: null })
        if (joined !== null) yield* tellBotJoined(sql, events, notices, me, joined)
      })

      return BotKinds.of({ changes, set })
    }),
  )
}
