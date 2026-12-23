import { type ActionName, type ApprovalAction, fromBits } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import type { Fragment } from "effect/sql/Statement"
import { AutomationService } from "../automations/AutomationService.ts"
import { type ContentRow, textOf } from "../messages/content.ts"
import { Workspace } from "../workspace/Workspace.ts"
import type { BotThread } from "./mcp.ts"

// What a call of one of our tools will do, for the Approval card of the Bot's owner (specs/bot-model/SPEC.md §1): the very
// arguments that run, and what the ids in them name. A name is one the owner may see, or null: never a guess.

/** Every id in the arguments, by the field it is in, at any depth (a message's content, a private room's members). */
const idsIn = (input: unknown) => {
  const found = new Map<string, Set<string>>()
  const walk = (value: unknown, field: string) => {
    if (typeof value === "string") {
      if (/Ids?$/.test(field) || field === "id") found.set(field, (found.get(field) ?? new Set()).add(value))
    } else if (Array.isArray(value)) for (const v of value) walk(v, field)
    else if (typeof value === "object" && value !== null) for (const [k, v] of Object.entries(value)) walk(v, k)
  }
  walk(input, "")
  return (...fields: ReadonlyArray<string>) => fields.flatMap((f) => [...(found.get(f) ?? [])])
}

export const actionOf = Effect.fn("BotMcp.actionOf")(function* (
  thread: BotThread,
  call: { readonly name: string; readonly input: unknown },
) {
  const sql = yield* SqlClient.SqlClient
  const workspace = yield* Workspace
  const { ownerId, botId } = thread
  const ids = idsIn(call.input)
  const names: Record<string, ActionName | null> = {}
  const inGroup = (groupId: Fragment) =>
    sql`EXISTS (SELECT 1 FROM group_members me WHERE me.group_id = ${groupId} AND me.member_id = ${ownerId}) AND ${workspace.groupShown(groupId)}`

  /** Conversations the owner is in, as a place. */
  const places = Effect.fnUntraced(function* (wanted: ReadonlyArray<string>) {
    const out = new Map<string, ActionName>()
    if (wanted.length === 0) return out
    const rows = yield* sql<{
      id: string
      kind: string
      room: string | null
      groupName: string | null
      channel: string | null
      other: string | null
    }>`
      SELECT c.id, c.kind, r.name AS room, g.name AS group_name, ch.name AS channel,
             (SELECT string_agg(a.display_name, ', ' ORDER BY a.display_name) FROM participants o JOIN accounts a ON a.id = o.member_id
              WHERE o.conversation_id = c.id AND c.kind NOT IN ('room', 'channel') AND o.member_id NOT IN (${ownerId}, ${botId})) AS other
      FROM conversations c JOIN participants me ON me.conversation_id = c.id AND me.member_id = ${ownerId}
        LEFT JOIN rooms r ON r.conversation_id = c.id LEFT JOIN groups g ON g.id = c.group_id
        LEFT JOIN channels ch ON ch.conversation_id = c.id
      WHERE ${sql.in("c.id", wanted)} AND ${workspace.conversationShown(sql`c.id`)}`
    for (const r of rows)
      out.set(r.id, {
        kind: r.kind,
        name: r.room ?? r.channel ?? r.other ?? "",
        ...(r.groupName !== null ? { inside: r.groupName } : {}),
      })
    return out
  })

  const conversationIds = ids("conversationId", "toConversationId")
  for (const [id, name] of yield* places(conversationIds)) names[id] = name

  const groupIds = ids("groupId")
  if (groupIds.length > 0)
    for (const g of yield* sql<{ id: string; name: string }>`
      SELECT g.id, g.name FROM groups g WHERE ${sql.in("g.id", groupIds)} AND ${inGroup(sql`g.id`)}`)
      names[g.id] = { kind: "group", name: g.name }

  const roomIds = ids("roomId")
  if (roomIds.length > 0) {
    const rooms = yield* sql<{ id: string; conversationId: string }>`
      SELECT id, conversation_id FROM rooms WHERE ${sql.in("id", roomIds)}`
    const seen = yield* places(rooms.map((r) => r.conversationId))
    for (const r of rooms) names[r.id] = seen.get(r.conversationId) ?? null
  }

  const sectionIds = ids("sectionId")
  if (sectionIds.length > 0)
    for (const s of yield* sql<{ id: string; name: string; groupName: string }>`
      SELECT s.id, s.name, g.name AS group_name FROM sections s JOIN groups g ON g.id = s.group_id
      WHERE ${sql.in("s.id", sectionIds)} AND ${inGroup(sql`g.id`)}`)
      names[s.id] = { kind: "section", name: s.name, inside: s.groupName }

  const roleIds = ids("roleId", "roleIds")
  if (roleIds.length > 0)
    for (const r of yield* sql<{ id: string; name: string; groupName: string; permissions: string }>`
      SELECT r.id, r.name, g.name AS group_name, r.permissions::text AS permissions
      FROM group_roles r JOIN groups g ON g.id = r.group_id WHERE ${sql.in("r.id", roleIds)} AND ${inGroup(sql`g.id`)}`)
      names[r.id] = {
        kind: "role",
        name: r.name,
        inside: r.groupName,
        permissions: [...fromBits(BigInt(r.permissions))],
      }

  const messageIds = ids("messageId", "messageIds", "rootMessageId", "threadRootId", "replyToId")
  /** Where the messages the call names are: their polls, lists and tags belong to it. */
  const around = [...conversationIds]
  if (messageIds.length > 0) {
    const rows = yield* sql<
      { conversationId: string; author: string; body: string; threadTitle: string | null } & ContentRow
    >`
      SELECT m.id, m.conversation_id, COALESCE(a.display_name, oc.name, '') AS author, m.thread_title,
             CASE WHEN m.kind = 'bot-html' THEN COALESCE(m.ref, '') ELSE m.body END AS body, m.content, m.poll_closed_at, m.deleted_at
      FROM messages m LEFT JOIN accounts a ON a.id = m.author_id LEFT JOIN outside_contacts oc ON oc.id = m.author_id
      WHERE ${sql.in("m.id", messageIds)} AND m.deleted_at IS NULL`
    const seen = yield* places(rows.map((r) => r.conversationId))
    const texts = yield* textOf(sql, rows)
    const [options, items] = [new Set(ids("optionIds")), new Set(ids("itemId"))]
    for (const r of rows) {
      const place = seen.get(r.conversationId)
      if (!place) continue
      around.push(r.conversationId)
      names[r.id] = { kind: "message", name: r.author, text: texts.get(r.id) ?? r.body }
      // Where it is, beside it: the call names only the message.
      names[`@in:${r.id}`] = place
      if (r.threadTitle !== null) names[`@title:${r.id}`] = { kind: "thread", name: r.threadTitle }
      const content = r.content as {
        readonly poll?: { readonly question: string; readonly options: ReadonlyArray<{ id: string; text: string }> }
        readonly todo?: { readonly items: ReadonlyArray<{ id: string; text: string }> }
      } | null
      for (const o of content?.poll?.options ?? [])
        if (options.has(o.id)) names[o.id] = { kind: "option", name: o.text }
      for (const i of content?.todo?.items ?? []) if (items.has(i.id)) names[i.id] = { kind: "item", name: i.text }
    }
  }

  const tagIds = [...ids("tagIds"), ...ids("topicId")]
  const seenAround = yield* places(around)
  if (tagIds.length > 0 && seenAround.size > 0)
    for (const t of yield* sql<{ tags: ReadonlyArray<{ id: string; name: string }> | null }>`
      SELECT tags FROM rooms WHERE ${sql.in("conversation_id", [...seenAround.keys()])}
      UNION ALL SELECT topics FROM channels WHERE ${sql.in("conversation_id", [...seenAround.keys()])}`)
      for (const { id, name } of t.tags ?? []) if (tagIds.includes(id)) names[id] = { kind: "tag", name }

  const memberIds = ids("memberId", "memberIds")
  if (memberIds.length > 0)
    for (const p of yield* sql<{ id: string; name: string; handle: string }>`
      SELECT a.id, a.display_name AS name, a.handle FROM accounts a WHERE ${sql.in("a.id", memberIds)} AND (
        a.id = ${ownerId}
        OR EXISTS (SELECT 1 FROM participants x JOIN participants me ON me.conversation_id = x.conversation_id
                   WHERE x.member_id = a.id AND me.member_id = ${ownerId})
        OR EXISTS (SELECT 1 FROM (SELECT group_id, member_id FROM group_members UNION ALL SELECT group_id, member_id FROM group_bans) x
                     JOIN groups g ON g.id = x.group_id
                   WHERE x.member_id = a.id AND ${inGroup(sql`g.id`)}))`)
      names[p.id] = { kind: "person", name: p.name, inside: `@${p.handle}` }

  const mediaIds = ids("mediaId")
  if (mediaIds.length > 0)
    for (const m of yield* sql<{ id: string; name: string; kind: string }>`
      SELECT id, name, kind FROM media WHERE ${sql.in("id", mediaIds)} AND uploader_id = ${botId}`)
      names[m.id] = { kind: m.kind, name: m.name }

  if (call.name === "automations_cancel")
    for (const a of yield* sql<{ id: string; name: string; prompt: string }>`
      SELECT id, name, prompt FROM automations WHERE bot_id = ${botId} AND ${sql.in("id", ["", ...ids("id")])}`)
      names[a.id] = { kind: "automation", name: a.name, text: a.prompt }

  if (call.name === "automations_create" || call.name === "notes_write")
    names["@place"] = (yield* places([thread.conversationId])).get(thread.conversationId) ?? null
  if (call.name === "notes_write") {
    const [g] = yield* sql<{
      name: string
    }>`SELECT name FROM groups g WHERE g.id = ${thread.groupId} AND ${inGroup(sql`g.id`)}`
    names["@notes"] =
      thread.groupId === null ? { kind: "bot-chat", name: "" } : g ? { kind: "group", name: g.name } : null
  }
  if (call.name === "automations_create") {
    const target = yield* (yield* AutomationService).defaultTarget(botId).pipe(Effect.option)
    names["@target"] =
      target._tag === "None"
        ? null
        : target.value._tag === "conversation"
          ? ((yield* places([target.value.conversationId])).get(target.value.conversationId) ?? null)
          : { kind: "bot-chat", name: "" }
    names["@zone"] = { kind: "zone", name: yield* ownerZone(ownerId) }
  }

  // Named, but not to be seen by the owner, or nothing: said so.
  for (const id of [
    ...conversationIds,
    ...groupIds,
    ...roomIds,
    ...sectionIds,
    ...roleIds,
    ...messageIds,
    ...tagIds,
    ...memberIds,
    ...mediaIds,
    ...ids("optionIds", "itemId"),
    ...(call.name === "automations_cancel" ? ids("id") : []),
  ])
    names[id] ??= null
  return { tool: call.name, input: call.input, names } satisfies ApprovalAction
}, Effect.orDie)

/** The owner's time zone (their status rules know it), else UTC: an automation's when its Bot names none. */
export const ownerZone = (ownerId: string) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ timeZone: string | null }>`SELECT time_zone FROM person_rules WHERE person_id = ${ownerId}`.pipe(
      Effect.map((r) => r[0]?.timeZone ?? "UTC"),
      Effect.orDie,
    ),
  )
