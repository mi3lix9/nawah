import { it } from "@effect/vitest"
import {
  type ChannelId,
  type MediaId,
  type NewContent,
  type Person,
  type PersonId,
  WORKSPACE_RULES,
} from "@nawah/contracts"
import { Effect, Fiber, Layer } from "effect"
import type { Sharding } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, fakeConnector, makeConnector, thread as threadOf } from "../../test/bots.ts"
import {
  eventually,
  freshDatabaseUrl,
  groupWith,
  listen,
  makeAdmin,
  makeTestApp,
  person,
  send,
  TestApp,
  testAppOn,
} from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { BotService } from "../bots/BotService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupDeletion } from "../groups/GroupDeletion.ts"
import { GroupService } from "../groups/GroupService.ts"
import { accountPhotoKey, PhotoStore } from "../groups/PhotoStore.ts"
import { RoleService } from "../groups/RoleService.ts"
import { MediaService } from "../media/MediaService.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { ProfileService } from "../people/ProfileService.ts"
import { Presence } from "../presence/Presence.ts"
import { Decisions } from "../reports/Decisions.ts"
import { purgeReports } from "../reports/ReportKeeper.ts"
import { ReportService } from "../reports/ReportService.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { StoryService } from "../stories/StoryService.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { AccountDeletion, DELETE_TRIES } from "./AccountDeletion.ts"
import { eraseAccount } from "./eraseAccount.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])
const PASSWORD = "correct horse"

const upload = (who: string) =>
  Effect.map(
    Effect.flatMap(MediaService, (m) => m.upload(who, "image/png", PNG, { name: "pic", durationMs: 900 })),
    (m) => m.id,
  )
const album = (...ids: ReadonlyArray<MediaId>): NewContent => ({
  _tag: "media",
  items: ids.map((mediaId) => ({ _tag: "upload", mediaId })) as never,
})
const tag = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => e._tag)

const deleteMine = (me: PersonId, password = PASSWORD) =>
  Effect.flatMap(AccountDeletion, (d) => d.deleteMine(me, password))
/** Deletes, and waits until the job that this started has erased everything. */
const deleted = (me: PersonId) =>
  Effect.gen(function* () {
    yield* deleteMine(me)
    // One round at a time: this one starts when the other is over.
    yield* (yield* AccountDeletion).eraseAll
    const sql = yield* SqlClient.SqlClient
    expect(yield* sql`SELECT 1 FROM account_deletions WHERE person_id = ${me}`).toEqual([])
  })

/** A row with these values; whatever else the table wants gets something harmless. */
const row = (table: string, values: Record<string, unknown>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const columns = yield* sql<{ name: string; type: string; needed: boolean }>`
      SELECT column_name AS name, data_type AS type, is_nullable = 'NO' AND column_default IS NULL AND is_identity = 'NO' AS needed
      FROM information_schema.columns WHERE table_name = ${table} AND table_schema = 'public' AND is_generated = 'NEVER'`
    const made = columns
      .filter((c) => c.name in values || c.needed)
      .map((c) => {
        const value =
          c.name in values
            ? values[c.name]
            : c.type === "text"
              ? `${table}_${Math.random().toString(36).slice(2)}`
              : c.type === "boolean"
                ? false
                : c.type === "jsonb"
                  ? {}
                  : 1
        const param = c.type === "jsonb" && value !== null ? JSON.stringify(value) : value
        return [c.name, sql`${param as string}::${sql.literal(c.type === "ARRAY" ? "text[]" : c.type)}`] as const
      })
    yield* sql`INSERT INTO ${sql(table)} (${sql.csv(made.map(([n]) => sql`${sql(n)}`))})
               VALUES (${sql.csv(made.map(([, v]) => v))}) ON CONFLICT DO NOTHING`
  })

/** Where `needle` still is: every text and JSON column of every table, as `table.column`. */
const traces = (needle: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const columns = yield* sql<{ t: string; c: string }>`
      SELECT c.table_name AS t, c.column_name AS c
      FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name)
      WHERE table_schema = 'public' AND x.table_type = 'BASE TABLE'
        AND c.data_type IN ('text', 'jsonb', 'json', 'ARRAY', 'character varying', 'bytea')`
    const found = yield* Effect.forEach(
      columns,
      ({ t, c }) =>
        Effect.map(
          sql`SELECT 1 FROM ${sql(t)} WHERE strpos(lower(${sql(c)}::text), lower(${needle})) > 0 LIMIT 1`,
          (r) => (r.length > 0 ? [`${t}.${c}`] : []),
        ),
      { concurrency: 8 },
    )
    return found.flat().sort()
  })

/** The columns the spec (§4) lets keep the id. */
const SHELL = [
  "accounts.id",
  "decisions.by_id",
  "group_bans.by",
  "group_members.added_by",
  "messages.author_id",
  "messages.content",
  "messages.mentions",
  "parked_rows.data",
  "participants.member_id",
  "stories.mentions",
  "team_runs.starter_id",
]

/** Zyx, a person who did everything there is to do, among Ben and Cy. */
const lived = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const w = yield* botWorld()
  const zyx = w.owner
  const me = zyx.id
  const [ben, cy, dee] = [yield* person("ben"), yield* person("cy"), yield* person("dee")]
  yield* (yield* ProfileService).update(me, "Zyxann Quill", "zyxann_q")
  yield* sql`UPDATE people SET email = 'zyxmail@mark.test', invite_code = 'zyxcode' WHERE id = ${me}`
  yield* (yield* AccountPhotos).setMine(me, { contentType: "image/png", data: Buffer.from(PNG).toString("base64") })
  const groups = yield* GroupService
  const messages = yield* MessageService
  const threads = yield* ThreadService
  const pins = yield* PinService
  const channels = yield* ChannelService
  const conversations = yield* ConversationService

  // Ben's Group, with a Bot of his and one of Zyx's.
  const { group, room } = yield* groups.create(ben.id, "Team", "general", [me, cy.id])
  const cid = room.conversationId
  yield* makeAdmin(group.id, me)
  yield* groups.addBot(me, group.id, w.bot.id)
  const bensComputer = yield* makeConnector(ben)
  yield* fakeConnector(bensComputer.connectorId)
  const bensBot = yield* (yield* BotService).create(ben.id, {
    connectorId: bensComputer.connectorId,
    t3ProjectId: "proj-1" as never,
    handle: `bens_${ben.handle}`.slice(0, 30),
    displayName: "Bens",
    replyIn: "mention",
    runtimeMode: "auto",
    model: null,
  })
  // Made from a template of Zyx's.
  yield* sql`
    UPDATE bots SET template_source = ${JSON.stringify({ ref: { _tag: "server", id: "tp_zyx" }, name: "T", version: 1, commit: null, digest: "d", repositoryId: null, ownerId: null })}::jsonb,
      template_package = ${JSON.stringify({ author: { name: "Zyxann Quill" } })}::jsonb WHERE id = ${bensBot.id}`
  const text = yield* send(me, cid, "zebramark https://zebramark.test hi @ben", { clientId: "zebramark-client" })
  const [alone, shared, story] = [yield* upload(me), yield* upload(me), yield* upload(me)]
  yield* send(me, cid, "zebramark two", { content: album(alone, shared) })
  const toForward = yield* send(me, cid, "kept by whoever forwarded it", { content: album(shared) })
  const poll = yield* send(me, cid, "", {
    content: {
      _tag: "poll",
      poll: {
        question: "zebramark?",
        options: [
          { id: "a", text: "zebramark a" },
          { id: "b", text: "b" },
        ],
        multiple: false,
        anonymous: false,
      },
    },
  })
  yield* messages.vote(ben.id, poll.id, ["a"])
  const bensPoll = yield* send(ben.id, cid, "", {
    content: {
      _tag: "poll",
      poll: {
        question: "Lunch?",
        options: [
          { id: "a", text: "a" },
          { id: "b", text: "b" },
        ],
        multiple: false,
        anonymous: false,
      },
    },
  })
  yield* messages.vote(me, bensPoll.id, ["a"])
  const todo = yield* send(ben.id, cid, "", {
    content: { _tag: "todo", todo: { title: "Do", items: [{ id: "x", text: "x" }], othersCanMark: true } },
  })
  yield* messages.mark(me, todo.id, "x", true)
  const root = yield* send(me, cid, "zebramark root")
  const reply = yield* send(ben.id, cid, "a reply that stays", { threadRootId: root.id })
  const bensRoot = yield* send(ben.id, cid, "Ben starts, hi @zyxann_q!", {})
  const myReply = yield* send(me, cid, "zebramark reply", { threadRootId: bensRoot.id })
  yield* send(me, cid, "zebramark also", { threadRootId: bensRoot.id })
  yield* threads.setClosed(me, bensRoot.id, true)
  yield* messages.react(me, bensRoot.id, "👍", true)
  yield* messages.react(ben.id, text.id, "👍", true)
  yield* pins.pin(me, bensRoot.id, true, true, true)
  yield* pins.pin(ben.id, text.id, true, true, true)
  const card = yield* send(ben.id, cid, "", {
    content: {
      _tag: "contact",
      contact: { name: "Zyxann Quill", phone: "+1", email: "zyxmail@mark.test", memberId: me as never },
    },
  })
  const [forward] = yield* messages.forward(ben.id, [toForward.id], cid, false, "f1")
  yield* (yield* PrivacySettingsService).set(me, "forwards", { base: "nobody", allow: [], deny: [] })
  const [nameOnly] = yield* messages.forward(cy.id, [toForward.id], cid, false, "f2")
  yield* conversations.markRead(me, cid, bensRoot.seq)

  // Chats: with Ben, an unanswered request to Dee, one with Ben's Bot, one with somebody who left before.
  const chat = yield* conversations.openChat(me, ben.id)
  yield* sql`DELETE FROM chat_requests WHERE conversation_id = ${chat.id}`
  yield* send(me, chat.id, "zebramark to ben")
  const bens = yield* send(ben.id, chat.id, "ben's own words")
  const request = yield* conversations.openChat(me, dee.id)
  yield* send(me, request.id, "zebramark to dee")
  const withBot = yield* conversations.openBotChat(me, bensBot.id)
  yield* send(me, withBot.id, "zebramark to a bot")

  // Groups and Channels of their own, nobody else inside; one deleted already; one of Ben's deleted.
  const mine = yield* groups.create(me, "Zebramark Group", "general", [])
  yield* send(me, mine.room.conversationId, "zebramark alone")
  const gone = yield* groups.create(me, "Zebramark gone", "general", [ben.id])
  yield* (yield* GroupDeletion).remove(me, gone.group.id)
  const bensGone = yield* groups.create(ben.id, "Gone", "general", [me, cy.id])
  yield* sql`UPDATE group_members SET added_by = ${me} WHERE group_id = ${bensGone.group.id} AND member_id = ${cy.id}`
  yield* (yield* GroupDeletion).remove(ben.id, bensGone.group.id)
  const own = yield* channels.create(me, {
    name: "Zebramark Channel",
    handle: "zebramark_ch",
    about: "zebramark",
    visibility: "public",
  })
  yield* send(me, own.channel.conversationId, "zebramark post")
  const other = yield* channels.create(ben.id, {
    name: "News",
    handle: `news_${ben.handle}`.slice(0, 30),
    about: null,
    visibility: "public",
  })
  const news = other.channel
  yield* channels.update(ben.id, { ...news, channelId: news.id, signPosts: true, comments: true })
  yield* channels.join(me, { channelId: news.id, code: null, showIn: "both", topics: null })
  yield* channels.setRole(ben.id, news.id, me as never, "admin")
  const postFile = yield* upload(me)
  const post = yield* send(me, news.conversationId, "a post that stays", { content: album(postFile) })
  const comment = yield* send(me, news.conversationId, "zebramark comment", { threadRootId: post.id })
  yield* channels.setSavedPost(me, post.id, true)

  // People, Stories, stickers.
  const contacts = yield* ContactsService
  yield* contacts.add(me, ben.id, "zebramark ben")
  yield* contacts.add(ben.id, me, "Zyxann my friend")
  yield* contacts.add(ben.id, cy.id, null)
  yield* row("blocks", { person_id: cy.id, blocked_id: me })
  yield* (yield* PrivacySettingsService).set(ben.id, "photo", { base: "nobody", allow: [me, cy.id], deny: [] })
  const stories = yield* StoryService
  const posted = {
    caption: "zebramark",
    audience: { _tag: "contacts", except: [] },
    groupId: null,
    hours: 24,
    keepOnProfile: true,
    allowSaving: true,
  } as const
  yield* stories.post(me, { ...posted, content: { _tag: "media", mediaId: story } })
  const bensStory = yield* stories.post(ben.id, {
    ...posted,
    caption: "with @zyxann_q",
    content: { _tag: "text", text: "hey", background: 1 },
    audience: { _tag: "selected", personIds: [me, cy.id] },
  })
  yield* sql`UPDATE stories SET mentions = ${JSON.stringify([{ memberId: me, start: 5, end: 14 }])}::jsonb WHERE id = ${bensStory.id}`
  yield* stories.react(me, bensStory.id, "🔥")
  const stickers = yield* StickerService
  const pack = yield* stickers.createPack(me, "Zebramark pack", "link", null)
  const stickerFile = yield* upload(me)
  const sticker = yield* stickers.add(me, pack.id, stickerFile, { name: "cat", tags: ["😺"], soundMediaId: null })
  yield* stickers.addPack(ben.id, pack.id, true)
  const stuck = yield* send(ben.id, cid, "😺", { stickers: [{ stickerId: sticker.id, start: 0, end: 2 }] })

  // Everything else, by hand.
  const t = yield* now
  const mark = "zebramark"
  for (const [table, values] of [
    ["chat_folders", { person_id: me, name: mark }],
    ["status_places", { id: "pl_z", person_id: me, name: mark }],
    ["person_place_state", { person_id: me, place_id: "pl_z" }],
    ["status_rule_groups", { person_id: me, name: mark }],
    ["person_rules", { person_id: me, manual_custom: { text: mark } }],
    ["feed_prefs", { person_id: me }],
    ["mute_exceptions", { person_id: me, group_id: group.id, words: mark }],
    ["chat_levels", { person_id: me, group_id: group.id, level: "all" }],
    ["chat_mutes", { person_id: me, group_id: group.id }],
    ["close_friends", { owner_id: ben.id, person_id: me }],
    ["story_hidden", { viewer_id: ben.id, owner_key: me }],
    ["story_settings", { person_id: me }],
    ["thread_mutes", { person_id: me, root_id: bensRoot.id }],
    ["message_hides", { member_id: me, message_id: bensRoot.id, conversation_id: cid }],
    ["group_leavers", { group_id: gone.group.id, person_id: me }],
    [
      "group_overwrites",
      { group_id: group.id, scope_kind: "room", scope_id: room.id, target_kind: "member", target_id: me },
    ],
    ["group_bans", { group_id: group.id, member_id: dee.id, by: me, reason: mark }],
    ["group_bans", { group_id: bensGone.group.id, member_id: me, by: ben.id }],
    ["invites", { group_id: group.id, created_by: me, code: mark }],
    ["email_codes", { email: "zyxmail@mark.test", purpose: "reset" }],
    ["push_settings", { person_id: me }],
    ["saved_stickers", { person_id: me, sticker_id: sticker.id }],
    ["summary_choices", { person_id: me, group_id: group.id }],
    ["summary_changes", { id: 999_999, person_id: me, group_id: group.id }],
    ["bot_templates", { id: "tp_zyx", author_id: me, bot_id: w.bot.id, listed: true, delisted: false }],
    [
      "bot_template_versions",
      {
        template_id: "tp_zyx",
        version: 1,
        name: mark,
        author_name: "Zyxann Quill",
        package: { name: mark, description: mark, category: mark, author: { name: "Zyxann Quill" } },
      },
    ],
    ["bot_template_delistings", { author_id: me }],
    [
      "template_previews",
      { person_id: ben.id, source: { ref: { _tag: "server", id: "tp_zyx" } }, package: { name: mark } },
    ],
    ["bot_grants", { bot_id: bensBot.id, subject_kind: "person", subject_id: me, level: "user", by: ben.id }],
    ["bot_requests", { bot_id: bensBot.id, person_id: me, conversation_id: cid, state: "open" }],
    [
      "bot_turns",
      {
        id: "t_1",
        bot_id: bensBot.id,
        conversation_id: cid,
        asker_id: me,
        state: "completed",
        level: "user",
        trigger_message_id: text.id,
      },
    ],
    [
      "approvals",
      {
        id: "a_1",
        bot_id: bensBot.id,
        turn_id: "t_1",
        conversation_id: cid,
        state: "allowed",
        decided_by: me,
        answers: [mark],
      },
    ],
    ["approval_rules", { bot_id: w.bot.id, created_by: me, match: "exact" }],
    [
      "automations",
      {
        id: "au_1",
        bot_id: bensBot.id,
        created_by: "owner",
        thread: "fresh",
        when_json: { _tag: "interval", minutes: 30 },
        target_json: { _tag: "quiet" },
      },
    ],
    [
      "automation_runs",
      {
        automation_id: "au_1",
        bot_id: bensBot.id,
        outcome: "queued",
        reason: "New message",
        payload: mark,
        summary: mark,
        place_thread_root_id: text.id,
      },
    ],
    [
      "automation_runs",
      {
        automation_id: "au_1",
        bot_id: bensBot.id,
        outcome: "posted",
        reason: "Zyxann Quill joined",
        payload: "Zyxann Quill",
      },
    ],
    [
      "team_runs",
      {
        conversation_id: cid,
        root_message_id: text.id,
        starter_id: me,
        starter_level: "user",
        state: "running",
        pending: { mark },
        origin: "person",
      },
    ],
    [
      "readings",
      {
        id: "rd_1",
        conversation_id: cid,
        group_id: group.id,
        bot_id: bensBot.id,
        state: "published",
        now_line: mark,
        through_seq: 1000,
      },
    ],
    ["reading_items", { id: "ri_1", reading_id: "rd_1", conversation_id: cid, kind: "fyi", title: mark, text: mark }],
    ["reading_item_sources", { item_id: "ri_1", message_id: bensRoot.id }],
    [
      "private_messages",
      {
        conversation_id: cid,
        bot_id: bensBot.id,
        person_id: cy.id,
        kind: "answer",
        content: { question: "?", answer: mark, failed: false },
        first_seq: 1,
        through_seq: 1000,
      },
    ],
    [
      "private_messages",
      { conversation_id: cid, bot_id: bensBot.id, person_id: me, kind: "answer", content: { question: mark } },
    ],
    ["policy_agreements", { person_id: me, version: "1" }],
    ["ai_consents", { person_id: me, bot_id: bensBot.id, company: "openai", allowed: true }],
    ["ai_consents", { person_id: cy.id, group_id: group.id, company: `owner:${me}`, allowed: true }],
    ["connections", { id: "cn_1", group_id: group.id, room_id: room.id, kind: "email", created_by: me }],
    ["email_outbox", { connection_id: "cn_1", message_id: text.id, body: mark, subject: mark }],
    ["push_events", { message_id: text.id }],
    ["channel_links", { channel_id: news.id, group_id: group.id, linked_by: me }],
    // Reports: they sent one about Cy, one about them is closed, and they decided about Dee as a trusted person.
    ["report_cases", { id: "rp_1", kind: "message", target_id: "m_x", subject_id: cy.id, excerpt: "x", closed_at: 1 }],
    [
      "reports",
      {
        case_id: "rp_1",
        reporter_id: me,
        reason: "spam",
        note: mark,
        item: { words: "x" },
        earlier: [{ by: { id: me, name: "Zyxann Quill" }, words: mark }],
      },
    ],
    [
      "report_cases",
      { id: "rp_2", kind: "person", target_id: me, subject_id: me, author_id: me, excerpt: mark, closed_at: t },
    ],
    ["reports", { case_id: "rp_2", reporter_id: cy.id, reason: "spam", note: "", item: { name: mark }, earlier: [] }],
    ["report_files", { case_id: "rp_2", media_id: alone }],
    ["report_reviewers", { person_id: me }],
    ["withheld", { item_id: comment.id, by: "reports", author_id: me }],
    [
      "decisions",
      {
        id: "dc_1",
        case_id: "rp_2",
        subject_id: me,
        action: "suspend",
        target_id: me,
        excerpt: mark,
        reason: mark,
        by_id: ben.id,
      },
    ],
    ["decisions", { id: "dc_2", subject_id: dee.id, action: "delete", excerpt: "x", reason: "x", by_id: me }],
    ["sanctions", { person_id: me, kind: "suspended", until: t + 1e9, decision_id: "dc_1" }],
    ["parked_channels", { channel_id: news.id, decision_id: "dc_2", source: "channel_links", data: { linked_by: me } }],
  ] as ReadonlyArray<readonly [string, Record<string, unknown>]>)
    yield* row(table, values)
  yield* row("outside_contacts", { id: "x_1", connection_id: "cn_1", ai_companies: ["openai", `owner:${me}`] })
  // A phone of each: theirs, and Ben's with a notification that waits.
  for (const p of [me, ben.id]) {
    yield* row("sessions", { id: `s_${p}`, token_hash: `h_${p}`, person_id: p, expires_at: t + 1e9, device: mark })
    yield* row("push_devices", {
      id: `d_${p}`,
      person_id: p,
      session_id: `s_${p}`,
      kind: "web",
      p256dh: "k",
      auth: "a",
    })
  }
  yield* sql`UPDATE sessions SET device = NULL WHERE person_id = ${ben.id}`
  yield* row("push_deliveries", {
    device_id: `d_${ben.id}`,
    message_id: text.id,
    message_ids: [text.id],
    body: mark,
    reason: "message",
  })
  yield* row("ws_tickets", { person_id: me, session_hash: `h_${me}` })
  yield* row("media_tickets", { person_id: me, session_id: `s_${me}` })
  yield* row("connector_links", { owner_id: me })
  return {
    ...w,
    sql,
    zyx,
    me,
    ben,
    cy,
    dee,
    group,
    cid,
    text,
    root,
    reply,
    bensRoot,
    myReply,
    card,
    forward: forward!,
    nameOnly: nameOnly!,
    chat,
    bens,
    request,
    withBot,
    mine,
    gone,
    own: own.channel,
    news,
    post,
    comment,
    bensStory,
    stuck,
    files: { alone, shared, story, postFile, stickerFile },
  }
})

it.layer(TestApp, { timeout: 120_000 })("deleting an account", (it) => {
  it.effect(
    "nothing of the person is left but the empty shell, and what others made stays",
    () =>
      Effect.gen(function* () {
        const w = yield* lived
        const { sql, me, ben } = w
        const messages = yield* MessageService
        const before = yield* traces(me)
        // The world above is worth nothing if it leaves out a column that names people.
        expect(
          before.filter((c) => !["account_deletions.person_id", "server_state.owner_id"].includes(c)).length,
        ).toBeGreaterThan(55)
        expect((yield* traces("zebramark")).length).toBeGreaterThan(25)
        const bensEvents = yield* listen(ben.id)
        const deesEvents = yield* listen(w.dee.id)

        yield* deleted(me)
        yield* emptyTrash()

        expect((yield* traces(me)).filter((c) => !SHELL.includes(c))).toEqual([])
        for (const word of ["zebramark", "zyxann", "zyxmail", "zyxcode", "Quill", w.bot.id])
          expect([
            word,
            (yield* traces(word)).filter(
              (c) => word !== w.bot.id || !["messages.author_id", "messages.body"].includes(c),
            ),
          ]).toEqual([word, []])
        expect(yield* sql`SELECT * FROM accounts WHERE id = ${me}`).toEqual([
          {
            id: me,
            kind: "person",
            handle: null,
            displayName: "Deleted account",
            avatarColor: null,
            photoUpdatedAt: null,
            deletedAt: expect.any(Number),
          },
        ])

        // Messages: theirs read as deleted, with an author; what others wrote is there.
        const root = (yield* threadOf(ben, w.root.id)).root
        expect(root).toMatchObject({ authorId: me, body: "", replyCount: 1, deletedAt: expect.any(Number) })
        const bensThread = yield* threadOf(ben, w.bensRoot.id)
        expect(bensThread.root).toMatchObject({
          body: "Ben starts, hi @deleted_account!",
          replyCount: 0,
          reactions: [],
          pinnedAt: null,
          mentions: [{ memberId: me, start: 15, end: 31 }],
          threadClosedAt: expect.any(Number),
          threadClosedBy: null,
        })
        const all = yield* messages.list(ben.id, w.cid, null, 100)
        const seen = (id: string) => all.find((m) => m.id === id)
        expect(seen(w.forward.id)).toMatchObject({
          body: "kept by whoever forwarded it",
          forwardedFrom: null,
          forwardedFromName: null,
        })
        expect(seen(w.nameOnly.id)).toMatchObject({ body: "kept by whoever forwarded it", forwardedFromName: null })
        expect(seen(w.card.id)!.content).toEqual({
          _tag: "contact",
          contact: { name: "Deleted account", phone: null, email: null, memberId: me },
        })
        expect(seen(w.stuck.id)!.stickers).toHaveLength(1)

        // The Chat stays for Ben, with someone called "Deleted account" in it, and takes no more messages.
        const chat = yield* (yield* ConversationService).get(ben.id, w.chat.id)
        expect(chat.members.people.find((p) => p.person.id === me)?.person).toMatchObject({
          deleted: true,
          displayName: "Deleted account",
          handle: "deleted_account",
        })
        expect(
          (yield* messages.list(ben.id, w.chat.id, null, 10)).filter((m) => m.deletedAt === null).map((m) => m.body),
        ).toEqual(["ben's own words"])
        expect(yield* tag(send(ben.id, w.chat.id, "still there?"))).toBe("Forbidden")
        const gone = [
          w.request.id,
          w.withBot.id,
          w.mine.room.conversationId,
          w.gone.room.conversationId,
          w.own.conversationId,
          w.chat.id,
        ]
        expect(
          (yield* sql<{ id: string }>`SELECT id FROM conversations WHERE id = ANY(${gone}::text[])`).map((r) => r.id),
        ).toEqual([w.chat.id])

        // A post is the Channel's own; the comment under it isn't.
        const post = yield* threadOf(ben, w.post.id)
        expect(post.root).toMatchObject({
          authorId: w.news.id,
          body: "a post that stays",
          signature: null,
          deletedAt: null,
        })

        // Files: those others still show stay.
        const media = yield* MediaStore
        const files = yield* Effect.forEach(Object.entries(w.files), ([name, id]) =>
          Effect.map(sql`SELECT 1 FROM media WHERE id = ${id}`, (r) => (r.length > 0 ? [name] : [])),
        )
        expect(files.flat().sort()).toEqual(["postFile", "shared", "stickerFile"])
        expect(yield* media.open(w.files.alone)).toBeNull()
        expect(yield* (yield* PhotoStore).get(accountPhotoKey(me))).toBeNull()
        expect(
          yield* sql`SELECT caption, audience -> 'personIds' AS ids FROM stories WHERE id = ${w.bensStory.id}`,
        ).toEqual([{ caption: "with @deleted_account", ids: [w.cy.id] }])

        // What an outside visitor allowed another company stays.
        expect(yield* sql`SELECT ai_companies FROM outside_contacts WHERE id = 'x_1'`).toEqual([
          { aiCompanies: ["openai"] },
        ])

        // Open apps heard it.
        expect(bensEvents.find((e) => e._tag === "PersonChanged")).toMatchObject({ person: { id: me, deleted: true } })
        expect(
          bensEvents.some((e) => e._tag === "MemberChanged" && e.removed && e.member.memberId === (me as string)),
        ).toBe(true)
        expect(deesEvents.map((e) => e._tag)).toContain("HomeRowRemoved")

        // Again, the round finds nothing to do and breaks nothing.
        yield* eraseAccount({ personId: me, handle: "zyxann_q", displayName: "Zyxann Quill" })
        // Email and handle are free, once the suspension is over.
        yield* sql`DELETE FROM banned_emails`
        const again = yield* (yield* AuthService).signUp({
          email: "zyxmail@mark.test",
          password: PASSWORD,
          handle: "zyxann_q",
          displayName: "New",
        })
        expect(again.person.id).not.toBe(me)
        expect((yield* (yield* PeopleService).search(ben.id, "deleted", 10)).length).toBe(0)
      }),
    120_000,
  )

  it.effect("an open report about them keeps its evidence, and nothing else of theirs, until it is closed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const [zed, ben, cy] = [yield* person("zed"), yield* person("ben"), yield* person("cy")]
      const me = zed.id
      yield* (yield* ProfileService).update(me, "Zorkmid Quux", "zorkmid_q")
      const { room } = yield* (yield* GroupService).create(ben.id, "Team", "general", [me, cy.id])
      const file = yield* upload(me)
      const other = yield* upload(me)
      yield* send(me, room.conversationId, "quuxmark earlier", { content: album(other) })
      const bad = yield* send(me, room.conversationId, "quuxmark reported", { content: album(file) })
      yield* sql`UPDATE server_state SET owner_id = ${ben.id}`
      const reports = yield* ReportService
      yield* reports.send(cy.id, { kind: "message", id: bad.id }, "harassment", "", true)
      yield* deleted(me)
      // Exactly the report: its row, and the copy with the words said before it.
      expect((yield* traces(me)).filter((c) => !SHELL.includes(c))).toEqual([
        "report_cases.author_id",
        "report_cases.subject_id",
        "reports.earlier",
        "reports.item",
      ])
      expect(yield* traces("quuxmark")).toEqual(["report_cases.excerpt", "reports.earlier", "reports.item"])
      expect(yield* traces("zorkmid")).toEqual(["reports.earlier", "reports.item"])
      const files = sql<{ id: string }>`SELECT id, uploader_id FROM media WHERE id IN (${file}, ${other})`
      expect(yield* files).toEqual([{ id: file, uploaderId: "" }])
      const [open] = yield* reports.list(ben.id, false, 0)
      expect((yield* reports.get(ben.id, open!.id)).versions[0]).toMatchObject({
        words: "quuxmark reported",
        files: [{ id: file }],
      })

      yield* (yield* Decisions).decide(ben.id, open!.id, {
        action: "dismiss",
        reason: "",
        days: null,
        deleteItem: false,
        madeUp: false,
      })
      yield* purgeReports()
      expect((yield* traces(me)).filter((c) => !SHELL.includes(c))).toEqual([])
      expect([yield* traces("quuxmark"), yield* traces("zorkmid"), yield* files]).toEqual([[], [], []])
      yield* sql`UPDATE server_state SET owner_id = NULL`
    }),
  )

  it.effect("the owner of Groups and Channels hands them over first; one with nobody else goes along", () =>
    Effect.gen(function* () {
      const { people, group } = yield* groupWith(["ann", "ben"])
      const [ann, ben] = people as [Person, Person]
      const channels = yield* ChannelService
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: null,
        about: null,
        visibility: "private",
      })
      yield* channels.join(ben.id, {
        channelId: null,
        code: yield* channels.inviteCode(ann.id, channel.id),
        showIn: "both",
        topics: null,
      })
      const alone = (yield* (yield* GroupService).create(ann.id, "Alone", "general", [])).group
      const deletion = yield* AccountDeletion
      expect(yield* deletion.plan(ann.id)).toEqual({
        handOver: [
          { kind: "group", id: group.id, name: "Team" },
          { kind: "channel", id: channel.id, name: "News" },
        ],
        goes: [{ kind: "group", id: alone.id, name: "Alone" }],
      })
      expect(yield* tag(deleteMine(ann.id))).toBe("Conflict")
      yield* (yield* RoleService).transferOwnership(ann.id, group.id, ben.id)
      expect(yield* tag(deleteMine(ann.id))).toBe("Conflict")
      expect((yield* (yield* PeopleService).get(ann.id)).displayName).toBe("ann")
      yield* channels.transferOwnership(ann.id, channel.id, ben.id)
      yield* deleted(ann.id)
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT owner_id FROM groups WHERE id = ANY(${[group.id, alone.id]}::text[])`).toEqual([
        { ownerId: ben.id },
      ])
      expect((yield* channels.get(ben.id, channel.id)).membership?.role).toBe("owner")
    }),
  )

  it.effect("the password decides, for the right person, and only so many tries", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const deletion = yield* AccountDeletion
      for (let i = 1; i < DELETE_TRIES.perAccount; i++)
        expect(yield* tag(deletion.deleteMine(ann.id, "wrong horse"))).toBe("Unauthenticated")
      expect(yield* tag(deletion.deleteByEmail(`${ann.handle}@test.dev`, "wrong horse", "1.1.1.1"))).toBe(
        "Unauthenticated",
      )
      expect(yield* tag(deletion.deleteByEmail("nobody@test.dev", PASSWORD, "1.1.1.1"))).toBe("Unauthenticated")
      yield* tag(deletion.deleteMine(ann.id, "wrong horse"))
      expect(yield* tag(deletion.deleteMine(ann.id, PASSWORD))).toBe("RateLimited")
      expect((yield* (yield* PeopleService).get(ann.id)).id).toBe(ann.id)
    }),
  )

  it.effect(
    "what runs at the same moment is over before the account goes, or fails",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const groups = yield* GroupService
        const roles = yield* RoleService
        const channels = yield* ChannelService
        for (let round = 0; round < 6; round++) {
          const { people, group, rooms } = yield* groupWith(["ben", "ann"])
          const [ben, ann] = people as [Person, Person]
          const cid = rooms[0]!.conversationId
          const deleting = yield* Effect.forkChild(Effect.exit(deleteMine(ann.id)))
          const racing = yield* Effect.forEach(
            [
              Effect.asVoid(groups.create(ann.id, "Late", "general", [ben.id])),
              Effect.asVoid(
                channels.create(ann.id, { name: "Late", handle: null, about: null, visibility: "private" }),
              ),
              Effect.asVoid(send(ann.id, cid, "late")),
              Effect.asVoid(roles.transferOwnership(ben.id, group.id, ann.id)),
            ] as ReadonlyArray<Effect.Effect<void, unknown, Sharding.Sharding>>,
            (e) => Effect.forkChild(Effect.exit(e)),
          )
          const ended = yield* Fiber.join(deleting)
          const [made] = yield* Effect.forEach(racing, Fiber.join)
          const owned = yield* sql`
          SELECT 1 FROM groups g WHERE g.owner_id = ${ann.id} AND g.id NOT IN (SELECT deleted_group_id FROM deleted_groups)`
          const alive = yield* sql`SELECT 1 FROM people WHERE id = ${ann.id}`
          if (ended._tag === "Success") {
            expect([alive, owned]).toEqual([[], []])
            expect(made!._tag).toBe("Failure")
            yield* (yield* AccountDeletion).eraseAll
            expect(yield* sql`SELECT 1 FROM messages WHERE author_id = ${ann.id} AND deleted_at IS NULL`).toEqual([])
            expect(yield* sql`SELECT 1 FROM channel_members WHERE member_id = ${ann.id}`).toEqual([])
          } else {
            // Something of theirs with other people in it was first: they are asked for a new owner.
            expect(alive).toHaveLength(1)
            expect(owned.length).toBeGreaterThan(0)
          }
        }
      }),
    120_000,
  )

  it.effect("their own sessions end, and an app that was signed in can't go on", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const s = yield* auth.signUp({ email: "ends@test.dev", password: PASSWORD, displayName: "Ends" })
      const ticket = yield* auth.redeemTicket(yield* auth.issueTicket(s.token))
      const closed = yield* Effect.forkChild(auth.sessionEnded(ticket.sessionHash))
      yield* Effect.yieldNow
      const presence = (yield* Presence.client)(s.person.id)
      yield* presence.Heartbeat({ clientId: "phone", idle: false })
      yield* deleted(s.person.id)
      // As the socket closes: there is no status left to save, and that is no error.
      const last = yield* presence.SetStatus({ custom: { text: "still here?" }, dnd: false })
      expect(last).toMatchObject({ presence: "offline", custom: null })
      yield* presence.Disconnect({ clientId: "phone" })
      yield* Fiber.join(closed)
      expect(yield* tag(auth.authenticate(s.token))).toBe("Unauthenticated")
      expect(yield* tag(auth.signIn({ email: "ends@test.dev", password: PASSWORD }))).toBe("Unauthenticated")
    }),
  )
})

it.layer(makeTestApp(PhotoStore.layerMemory, { owner: { ...OPEN_SETTINGS, rules: WORKSPACE_RULES } }), {
  timeout: 120_000,
})("in a workspace", (it) => {
  it.effect("the owner hands the Group over first, a member just goes, also one who was taken out", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const groups = yield* GroupService
      const [boss, ben, cy] = [yield* person("boss"), yield* person("ben"), yield* person("cy")]
      const home = yield* sql.withTransaction(groups.createHome(boss.id, "Acme"))
      yield* (yield* Workspace).claim(boss.id, home)
      for (const p of [ben, cy]) yield* sql.withTransaction(groups.admit(p.id, { groupId: home }))
      const deletion = yield* AccountDeletion
      expect(yield* deletion.plan(ben.id)).toEqual({ handOver: [], goes: [] })
      // From here on Cy can't see the Group they own, so they aren't asked: who joined it first gets it.
      yield* row("groups", { id: "g_old", owner_id: cy.id, show_remover: "none" })
      for (const [member, role, at] of [
        [cy.id, "owner", 1],
        [ben.id, "member", 3],
        [boss.id, "member", 2],
      ] as const)
        yield* row("group_members", { group_id: "g_old", member_id: member, role, joined_at: at })
      yield* sql`DELETE FROM group_members WHERE group_id = ${home} AND member_id = ${cy.id}`
      yield* deletion.deleteByEmail(`${cy.handle}@test.dev`, PASSWORD, "2.2.2.2")
      expect(yield* sql`SELECT owner_id FROM groups WHERE id = 'g_old'`).toEqual([{ ownerId: boss.id }])
      yield* deleted(ben.id)
      // Nobody else is left, and still the workspace's Group is never deleted.
      const plan = yield* deletion.plan(boss.id)
      expect(plan.handOver.map((o) => o.id)).toEqual([home])
      expect(yield* tag(deleteMine(boss.id))).toBe("Conflict")
    }),
  )
})

it.live(
  "a round that was cut off anywhere is finished by the next one",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDatabaseUrl
      const photos = Layer.succeed(
        PhotoStore,
        yield* Effect.provide(Effect.service(PhotoStore), PhotoStore.layerMemory),
      )
      const who = yield* Effect.gen(function* () {
        const w = yield* lived
        // The third message can't be erased: the round ends there, halfway.
        yield* w.sql.unsafe(`
          CREATE FUNCTION crash() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'cut off'; END $$`)
        yield* w.sql.unsafe(`
          CREATE TRIGGER crash BEFORE UPDATE OF body ON messages FOR EACH ROW
            WHEN (OLD.id = '${w.myReply.id}' AND NEW.body = '') EXECUTE FUNCTION crash()`)
        yield* deleteMine(w.me)
        yield* eventually(w.sql`SELECT 1 FROM bots WHERE id = ${w.bot.id}`, (r) => r.length === 0)
        yield* (yield* AccountDeletion).eraseAll
        expect(yield* w.sql`SELECT person_id FROM account_deletions`).toEqual([{ personId: w.me }])
        expect((yield* w.sql`SELECT body FROM messages WHERE id = ${w.myReply.id}`)[0]).toEqual({
          body: "zebramark reply",
        })
        yield* w.sql.unsafe(`DROP TRIGGER crash ON messages`)
        return w.me
      }).pipe(Effect.scoped, Effect.provide(testAppOn(url, photos), { local: true }))
      // The server starts again, and goes on by itself.
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        yield* eventually(sql`SELECT 1 FROM account_deletions`, (r) => r.length === 0)
        expect((yield* traces(who)).filter((c) => !SHELL.includes(c))).toEqual([])
        expect(yield* traces("zebramark")).toEqual([])
      }).pipe(Effect.scoped, Effect.provide(testAppOn(url, photos), { local: true }))
    }),
  120_000,
)

it.layer(TestApp, { timeout: 120_000 })("handing a Channel over", (it) => {
  it.effect("by its owner, to a person who subscribes; the old owner becomes a subscriber", () =>
    Effect.gen(function* () {
      const channels = yield* ChannelService
      const [ann, ben, cy] = [yield* person("ann"), yield* person("ben"), yield* person("cy")]
      const { channel } = yield* channels.create(ann.id, {
        name: "News",
        handle: null,
        about: null,
        visibility: "private",
      })
      const code = yield* channels.inviteCode(ann.id, channel.id)
      yield* channels.join(ben.id, { channelId: null, code, showIn: "both", topics: null })
      const give = (from: Person, to: string) =>
        channels.transferOwnership(from.id, channel.id as ChannelId, to as PersonId)
      expect(yield* tag(give(ben, ben.id))).toBe("Forbidden")
      expect(yield* tag(give(ann, ann.id))).toBe("Invalid")
      expect(yield* tag(give(ann, cy.id))).toBe("NotFound")
      expect(yield* tag(give(ann, "b_bot"))).toBe("NotFound")
      const heard = yield* listen(ben.id)
      expect((yield* give(ann, ben.id)).membership?.role).toBe("subscriber")
      expect((yield* channels.get(ben.id, channel.id)).membership?.role).toBe("owner")
      expect(heard).toMatchObject([{ _tag: "ChannelUpserted", row: { membership: { role: "owner" } } }])
      yield* channels.leave(ann.id, channel.id)
    }),
  )
})
