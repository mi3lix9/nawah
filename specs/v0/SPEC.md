# Nawah v0 spec: an open-source, agentic Slack where every Bot is a T3 agent

Status: draft for owner review · 2026-12-13 · branch `feat/agentic-slack-t3-bots`

Sources: UX prototype `prototypes/nawah-ux-prototype/PROTOTYPE.md` (vocabulary and shell), Rat Stack (`https://github.com/joelhooks/rat-stack`, `AGENTS.md`), T3 Code (`/workspace/t3code`), opencode (Effect code style reference).

## 1. Goal

A minimal chat app, built daily, where people and Bots talk in chats, Groups and Group rooms. A Bot is a T3 Code agent that runs on its owner's machine through the **Nawah connector**. The same web build runs in a browser and inside T3 desktop as a custom frontend.

**Done for v0** means a developer can:

1. Sign up, create a Group with two rooms, invite a second person and chat live with them, including threads, @mentions and status.
2. Connect their own T3 with one command and make a Bot from one of their T3 projects.
3. DM the Bot or @mention it in a room, watch the reply stream in, approve a tool request from Nawah, and see the Bot's status change.
4. Do all of the above in a browser and inside T3 desktop (**View → Use Custom Frontend…**).

## 2. Scope

| In v0 | Later (one slice per day) |
|---|---|
| Chats (1:1) | Voice rooms, stages, calls |
| Groups (photo, settings) → Sections → chat Rooms; a Group with one room is a group chat; Announcements and Forum rooms | Voice and Stage rooms |
| Channels: admin-only posts with comments as threads, Topics, the Feed, links into Groups (§18.16) | Channel stats, scheduled posts, paid or boosted channels |
| Threads (side replies, "Also send to room"); chat Folders, pinned and muted chats (§18.15) | Archive, Saved, shared Folder links |
| @person and @bot mentions, Inbox (mentions, replies, approvals) | Roles beyond Owner/Admin/Member, Safety, Changes log |
| Status: people (online/away/DND/custom), Bots (idle/working/needs you/off) | Kid accounts, Family, guest accounts (people without a sign-up) |
| Bots on My computer via the connector + T3 | Cloud sandboxes, Linked services, Routines, Memory |
| Approvals: Allow once / Always allow / Deny, owner only | Bot sharing in Groups (`Group.botSharing`), approvals to admins/asker |
| Edit, delete, reactions, select and forward, Markdown (read and write), bubbles | Files and images, search, translation, read aloud |
| English and Arabic (RTL), light + dark theme | More languages, accessibility settings |

Vocabulary is the prototype's §1 table: Chat, Group, Room, Section, Thread, Reply, Bot (بوت), Member, Task, Approval, Inbox, plus four (the first for Bots, §8.2; the next two for the mobile app, §10.4; the last for the chat list, §18.15):

- **Guest**: a Bot answering in a conversation it is not a member of, because someone @mentioned it there.
- **Server**: one Nawah server, at one address. The app signs in to the default one unless the person changes it.
- **Account**: one person signed in on one server. The same person on two servers is two accounts.
- **Folder**: a named tab over the chat list holding chats picked by type or one by one; "All chats" is always the first tab.
- **Channel**: one-to-many posts that people subscribe to; only its admins post. Comments are Threads on a post.
- **Post**: a Channel's root message. **Comment**: a Thread reply on a Post.
- **Topic**: a label that sorts a Channel's Posts (Releases, Tips); a subscriber can follow only some.
- **Feed**: the tab that streams Posts of the Channels I subscribe to.
- **Subscriber**: someone who follows a Channel (a Channel's people never see each other).
- **Story**: a photo, video or text card a person (or a Group's admins) posts for a set time (6 to 48 hours). It shows as a ring on their photo; a reply or reaction becomes a Chat message quoting it.

UI copy uses only these words. In Arabic: محادثة (Chat), مجموعة (Group), غرفة (Room), قسم (Section), سلسلة (Thread), ردّ (Reply), بوت (Bot), عضو (Member), مهمة (Task), موافقة (Approval), الوارد (Inbox), خادم (Server), حساب (Account), ضيف (Guest), مجلد (Folder), كل المحادثات (All chats), قناة (Channel), منشور (Post), تعليق (Comment), موضوع (Topic), الموجز (Feed), مشترك (Subscriber), قصة (Story). The product name stays "Nawah" in both.

## 3. Stack

Rat Stack, with Cloudflare swapped out for Effect Cluster on Bun.

| Area | Choice | Note |
|---|---|---|
| Runtime | **Bun 1.4.5** (runtime, package manager, workspaces with catalog), Turborepo | owner decision 2026-12-14: Bun instead of pnpm and Node |
| Effect | `effect` `4.2.0` + `@effect/platform-bun` `4.2.0`, one runtime | pin exact; `effect/rpc`, `effect/cluster`, `effect/sql`, `effect/http`, `effect/ui` |
| Durable actors | `effect/cluster` (Entity, `SingleRunner`, `SqlMessageStorage`) | replaces Durable Objects |
| Database | Postgres 17 in Docker, `@effect/sql-pg` | replaces D1; also holds Cluster messages and runners |
| RPC | `effect/rpc` over WebSocket (`RpcServer`, `RpcClient`, JSON serialization) | `NawahRpcs` and `ConnectorRpcs` in contracts |
| Auth | Email + password (`Bun.password`, argon2id), opaque session tokens stored hashed, one-use 60 s WebSocket tickets; `CurrentPerson` per socket | see §19 |
| Lifecycles | a pure transition function for the Bot turn (`bots/turnMachine.ts`), see §19 | XState dropped for now |
| UI | Effect UI (`effect/ui`, `effect/ui/html`, `effect/ui/kit`) on Vite, Tailwind 4 on CSS tokens | unstable API; pin exact |
| Tests | `@effect/vitest` (`it.effect`, `it.layer`), Testcontainers Postgres for integration | |
| Lint and types | effect-tsrs strict, oxlint (+ anti-slop, landmines), oxfmt, lefthook | copy Rat Stack config |
| Infra | `docker-compose.yml` (Postgres). No Alchemy in v0 | |
| License | MIT | |

Removed from Rat Stack: Cloudflare Workers, Durable Objects, D1, KV, R2, Alchemy, and the catalog, events, flags, og, lore, learn, crash, subscriber-delivery and turbo-cache cartridges.

## 4. Architecture

```
 Browser ─┐                                    ┌─ Postgres (app tables, cluster storage)
          ├─ WebSocket RPC ─▶ Nawah server ────┤
 T3 desktop (custom frontend) ┘   (Bun)        └─ Cluster entities: Conversation, Bot, Presence
                                     ▲
                                     │ outbound WebSocket RPC (connector token)
                                     │
                         developer machine: nawah connector ── localhost ──▶ T3 server
```

- The **Nawah server** is the only thing clients talk to. It owns people, groups, rooms, messages and Bots.
- The **connector** runs on the Bot owner's machine. It dials out to the Nawah server, so the machine needs no open port, Tailscale or T3 Connect. It talks to the local T3 server over `localhost`.
- **Cluster entities** serialize all writes per conversation and per Bot, and survive restarts. The Nawah server runs as a single Cluster runner in v0. More runners only need more processes.

## 5. Repository layout

Modeled on T3 Code (`apps/*`, `packages/*`, `src/<domain>/` folders, `Context.Service` + Layer per service) and Rat Stack (contracts → capabilities → projections).

```
nawah/
├─ apps/
│  ├─ server/               Nawah server (Bun)
│  │  └─ src/
│  │     ├─ main.ts         composition root: layers, HTTP, RPC, cluster runner
│  │     ├─ config/         ServerConfig (effect Config, local defaults)
│  │     ├─ db/             SqlClient layer, migrations/
│  │     ├─ auth/           email + password, sessions, ws tickets, CurrentPerson
│  │     ├─ people/         PeopleService
│  │     ├─ groups/         GroupService (groups, sections, rooms, members, invites)
│  │     ├─ conversations/  ConversationService + Conversation entity
│  │     ├─ messages/       MessageStore, mentions parser, threads
│  │     ├─ inbox/          InboxService
│  │     ├─ presence/       Presence entity, status
│  │     ├─ bots/           BotService, Bot entity, turn machine, approval rules
│  │     ├─ connectors/     ConnectorRegistry, connector RPC handlers, tokens
│  │     ├─ events/         LiveEvents (per-person event stream fan-out)
│  │     └─ rpc/            handlers binding contracts to services
│  ├─ web/                  Effect UI app
│  │  └─ src/
│  │     ├─ main.ts
│  │     ├─ platform/       env detection: browser vs T3 desktop bridge
│  │     ├─ client/         session and token storage (the client is packages/client)
│  │     ├─ shell/          list | rooms | conversation layout, mobile stack
│  │     └─ features/       chats, groups, conversation, threads, inbox, bots, approvals, status, settings, onboarding
│  └─ mobile/               Expo app (§10.4): app/ routes, accounts/, bridge/, features/
├─ packages/
│  ├─ contracts/            schemas + RpcGroups (client API and connector API)
│  ├─ client/               NawahClient (real + fake), store, selectors, form rules; web and mobile
│  ├─ connector/            `nawah-connector` CLI: T3 client + Nawah connector RPC client
│  └─ ui/                   tokens, primitives (Avatar, Badge, StatusDot, Button, Sheet) for Effect UI
├─ docker-compose.yml
├─ specs/v0/SPEC.md         this file
└─ prototypes/              existing, untouched
```

Rules:
- `packages/contracts` imports only `effect`. Shared code lives only in `packages/contracts`, `packages/client` (the client, shared by web and mobile) and `packages/ui`; apps and the connector import those, never each other.
- `packages/connector` is the only code that speaks T3's protocol, through its vendored schemas (§19).
- One service per file, `export class X extends Context.Service<X, {...}>()("@nawah/server/<domain>/X")`, a `layer` export, and a `<X>.test.ts` beside it.
- Errors are `Schema.TaggedError` classes in contracts when they cross the wire, local otherwise.

## 6. Domain model

All ids are branded strings (`Schema.String.pipe(Schema.brand("PersonId"))`), UUID v7 so they sort by time.

| Entity | Fields (v0) |
|---|---|
| **Person** | id, handle (unique, `a-z0-9_`, 3–30; case-insensitive: sign-up takes any case and stores it lowercase, the handle fields lowercase as you type, and `@Ann` mentions `ann`), displayName, avatarColor, photoUpdatedAt? (null without a photo; the cache key for `accounts.photo`), createdAt |
| **Status** | personId, presence `online \| away \| dnd \| offline` (derived), custom `{ emoji?, text?, until? }` |
| **Group** | id, name, ownerId, photoUpdatedAt? (null without a photo; the cache key for `groups.photo`; the image is in S3, §12), createdAt |
| **Section** | id, groupId, name, position |
| **Room** | id, groupId, sectionId?, name (1–40 characters in any language, spaces inside, no control characters, no space at either end; unique per Group), topic?, position, kind `chat \| announcements \| forum` (set at creation, never changes), tags (forum only: id + name, ≤ 20) |
| **GroupMember** | groupId, memberId (PersonId or BotId), role `owner \| admin \| member`, joinedAt |
| **Invite** | code (random 10 chars), groupId, createdBy, expiresAt, maxUses?, uses |
| **Conversation** | id, kind `chat \| room \| bot-chat \| channel`, roomId?, channelId? (kind `channel`; migration 0032), createdAt |
| **Channel** | id (`ch_…`), conversationId (its Posts are root messages there; Comments are Thread replies), name (1–80), handle? (3–30 `a-z0-9_`, in the **same namespace as people and Bots**: a clash is refused both ways, by the checks and by triggers on `accounts` and `channels`; required when public), about? (≤ 255), photoUpdatedAt?, visibility `public \| private` (public: found by @handle, readable before joining; private: invite link only), signPosts (a signed Post shows its admin's name; an unsigned one shows the Channel as author to everyone but admins), comments (on: subscribers and members of linked Groups comment; off: nobody), topics (`{ id, name, emoji? }`, ≤ 20, ids kept on rename), inviteCode? (one, rotated by `resetInvite`), subscriberCount, createdAt |
| **ChannelMember** | channelId, memberId (PersonId or BotId), role `owner \| admin \| subscriber` (one owner; a Bot is an admin, added by its owner), showIn `chats \| feed \| both`, topics? (followed ids; null follows all, new topics too), mutedUntil?, joinedAt. Every member also has a `participants` row in the Channel's conversation (read marks, Thread following); someone who only reads (public, or through a link) gets a participants row on their first read mark or Comment and **never** a ChannelMember row |
| **ChannelLink** | channelId, groupId, sectionId?, position, topicIds? (null: all Topics), linkedBy. The Channel shows in the Group as a read-only room; members read and comment without subscribing |
| **FeedPrefs** | personId, tab `auto \| shown \| hidden`, defaultShowIn, askOnJoin, view (unused since the Feed redesign; kept for older clients), markReadOnScroll (default `DEFAULT_FEED_PREFS`) |
| **Participant** | conversationId, memberId, lastReadSeq, lastDeliveredSeq (≥ lastReadSeq, ≤ the conversation's last seq), mutedUntil? |
| **ReceiptLog** | conversationId, memberId, kind `delivered \| read`, seq, at. One row each time a mark moves forward. **Kept 48 hours** (`RECEIPT_TIMES_MS`), then pruned |
| **Message** | id, conversationId, seq (per conversation, assigned gaplessly; deleting a thread removes its replies and leaves gaps), authorId, body (text ≤ 8,000 chars), threadRootId?, alsoSentToRoom, mentions[], editedAt?, deletedAt?, createdAt, botTurnId? |
| **Reaction** | messageId, memberId, emoji |
| **Thread** | rootMessageId, replyCount, lastReplyAt, threadTitle? (1–120 chars, on the root; set by a member or by T3 Code's generated title, a member's name wins), threadClosedAt? and threadClosedBy? (on the root; null while open), participantIds (derived). A root is a thread once it has had a reply (`lastReplyAt` set). Per member: how far they read it (`thread_reads`); a thread is **unread** for me while its newest reply is past my mark (no mark: any reply counts; my own reply moves my mark). Per member: whether they **follow** it (`thread_subscriptions`, Discord-style): the root's author when the thread starts, everyone who replies, and every person @mentioned in a reply follow it; a member can follow or unfollow by hand, and replying or being mentioned follows again. Only followed threads show in the rooms sidebar and count as unread |
| **InboxItem** | id, personId, kind `mention \| reply \| approval \| invite`, refs, createdAt, readAt? |
| **Connector** | id, ownerId, name (machine name), t3Version, lastSeenAt, revokedAt? |
| **Bot** | id, ownerId, handle, displayName, connectorId, t3ProjectId, t3ProjectName (both `""` with `ownFolder`), runtimeMode `approval-required | auto-accept-edits | auto | full-access` (new Bots `auto`; Bots made before it existed `approval-required`), model? `{ instanceId, model }` (null: the project's default), replyIn `mention \| mention-or-reply`, chatMode `threads \| single` (how its bot-chat runs, §8.2; new Bots and Bots made before it existed `threads`), guestAccess `off \| groups \| everyone` (who may summon it as a guest in a chat or room it isn't in, §8.2; default `off`), photoUpdatedAt? (cache key for `accounts.photo`), createdAt |
| **BotStatus** | botId, state `idle \| working \| needs-you \| off`, detail? |
| **BotTurn** | id, botId, conversationId, triggerMessageId, t3ThreadId, state, guest (the Bot wasn't a participant: a guest turn, §8.2), startedAt, endedAt? |
| **Approval** | id, botId, turnId, t3RequestId, tool (`question` for an agent's questions), summary, detail (tool, command or path), questions? `{ id, header, question, options[{ label, description, value? }], multiSelect, allowCustomAnswer }[]`, answers? `{ [questionId]: string | string[] }`, state `pending \| allowed \| denied \| expired`, decidedBy?, decidedAt? |
| **ApprovalRule** | id, botId, tool, pattern, match `exact \| prefix` (§9.5), createdBy, createdAt |

Conversation rules:
- A **chat** has exactly 2 people. Opening a chat with someone reuses the existing one.
- A **bot-chat** is the 1:1 between a person and a Bot. Only the Bot owner can open one in v0.
- A **room** conversation is created with its Room, and its participants are all Group members.
- A **channel** conversation is created with its Channel and never shows on `home.list` (older clients can't decode it; Channels come from `channels.mine`). Rules:
  - **Posting:** only the owner and admins send root messages (`Forbidden` otherwise; a Bot admin posts through `messages.send` and its MCP tools). `topicId` must be one of the Channel's topics and is the post's single `tags` entry (`Invalid` anywhere else). A main-flow reply or "also send to room" is never allowed.
  - **Comments** are Thread replies on a Post: open to subscribers, admins and members of any linked Group while `comments` is on (`Forbidden` otherwise). A Bot admin @mentioned in a Comment answers in that thread like in a room thread.
  - **Reading:** subscribers; anyone for a public Channel; members of a linked Group, limited to the link's Topics. Reading never subscribes: `conversations.markRead` creates a participants row for a reader, who counts as a view and not as a Subscriber.
  - **Author masking:** a Post's `authorId` is the Channel id and `signature` null for everyone but the Channel's admins, in every payload (`messages.list`, `MessageUpserted`, `threads.list`, Feed, search, a quote's author; a forward names the Channel); signed: the real author and `signature` = display name.
  - **Views:** `views` on a Post is the number of distinct people whose read mark in the conversation is ≥ its seq (one grouped query per page).
  - **Unread:** `ChannelRow.unreadPosts` and `lastPost` count only followed Topics (a Post without a Topic always counts).
- A Group with one room opens straight into that room. The rooms sidebar shows from the second room on.

Unread rules (prototype decision 5): unread counts conversations, not messages. A Group row's badge is the number of its rooms with unread messages. An `@` marker shows when any room mentions me.

## 7. Contracts (`packages/contracts`)

### 7.1 Files

```
src/
  ids.ts          branded ids
  person.ts       Person, Status, Presence
  group.ts        Group, Section, Room, GroupMember, Invite
  conversation.ts Conversation, Participant, ConversationSummary (with unread, mention flag)
  message.ts      Message, Reaction, Mention, Thread, MessageBody limits
  inbox.ts        InboxItem
  bot.ts          Bot, BotStatus, BotTurn, Approval, ApprovalRule, ApprovalDecision
  connector.ts    Connector, connector RPC group, T3 project and turn event payloads
  events.ts       LiveEvent union (what the server pushes to a person)
  errors.ts       NotFound, Forbidden, Invalid, Unauthenticated, ConnectorOffline, Conflict
  rpc.ts          NawahRpcs (client API)
  index.ts
```

### 7.2 Client API (`NawahRpcs`)

**Source of truth: `packages/contracts/src/rpc.ts`.** The table is the summary; where they differ, the code wins. Auth is HTTP, not RPC: `POST /api/auth/sign-up`, `/sign-in`, `/sign-out`, `/ws-ticket`.

Every RPC except `auth.*` requires a session; the middleware provides `CurrentPerson`. Every handler checks membership and returns `Forbidden` otherwise.

| Method | Input | Output |
|---|---|---|
| `me.get` | – | Person, Status |
| `me.setStatus` | custom `{ emoji?, text?, until? }`, dnd, dndUntil? (the server ends Do not disturb then; left out keeps an end already set) | Status (`dndUntil` only on my own) |
| `me.update` | displayName, handle? (unique across people and Bots: `Conflict` when another account has it; pushes `PersonChanged`) | Person |
| `me.changePassword` | current, next (≥ 8; wrong current → `Invalid` "Wrong password"; signs out my other sessions) | – |
| `me.sessions` | – | SessionInfo[] (id, device from the User-Agent at sign-in, createdAt, expiresAt, current) |
| `me.revokeSession` | sessionId (mine only, else `NotFound`; closes its socket) | – |
| `me.revokeOtherSessions` | – (keeps the current session) | – |
| `people.search` | query (≥ 2 chars), limit ≤ 20 | Person[] |
| `home.list` | – | ConversationSummary[] (chats, Groups, bot-chats; a one-room Group carries `singleRoomConversationId`) |
| `folders.*`, `chats.mute` | see §18.15; a draft also carries `channels` (picked Channels, whole or some Topics) and `types.channels` (every Channel I subscribe to); a pick must be a Channel I subscribe to. `chats.mute` doesn't cover Channels | |
| `channels.create` | name, handle?, about?, visibility (public needs a free handle; `Conflict` on a taken one) | ChannelRow (I am the owner) |
| `channels.update` / `setPhoto` / `photo` / `setTopics` | admins (`photo`: anyone who can read). `setTopics` replaces the list; a removed Topic leaves its Posts without one and drops out of followed and linked lists | Channel / Photo |
| `channels.setPostTopic` | messageId, topicId? (admins) | Message |
| `channels.delete` | owner only; removes its links, Posts and Comments | void |
| `channels.mine` / `get` | – / channelId (subscribed, public, or linked into a Group of mine; else `NotFound`) | ChannelRow[] / ChannelRow |
| `channels.resolve` / `previewInvite` | handle (public only) / invite code (private too) | ChannelPreview (newest Posts of a public Channel; none for a private one) |
| `channels.join` / `leave` / `setMembership` / `mute` | join: channelId (public) or code, showIn, topics? (again: updates them; a new Subscriber starts at the newest Post). The owner can't leave. `mute` is separate from `chats.mute` | ChannelRow / void |
| `channels.inviteCode` / `resetInvite` | admins; one code, made on first call, rotated by reset (the old one stops working) | code |
| `channels.subscribers` | admins only (admins first, then newest) | ChannelSubscriber[] |
| `channels.setRole` / `addBot` / `remove` | setRole: owner only (admin ⇄ subscriber). addBot: the owner adds one of their own Bots as admin. remove: admins remove subscribers, the owner also admins | void |
| `channels.link` / `unlink` / `links` | link: `ManageRooms` in the Group, plus a Channel admin for a private Channel; unlink: `ManageRooms` or a Channel admin; links: admins. A link shows in `groups.get.channelLinks` and `GroupChanged.channelLinks` | ChannelLink / void / `{ groupId, groupName, topicIds }[]` |
| `feed.posts` | folderId?, channelId?, before? `{ createdAt, id }`, limit: Posts of my Channels set to Feed or Both, in followed Topics, newest first; with a folder, its picks (and Topics) or all Channels; with a channel, every Topic of it, whatever it is set to. Grouping "2 per channel, + N more" is the client's | Message[] |
| `feed.saved` / `savedIds` / `setSaved` | before? `{ savedAt, id }`, limit / – / messageId, saved: the Posts I saved, last saved first, while I can read their Channel (pushes `SavedPostChanged`) | (Post, savedAt)[] / ids / – |
| `feed.prefs` / `setPrefs` | – / FeedPrefs (per account; pushes `FeedPrefsChanged`) | FeedPrefs |
| `messages.send` | … plus `topicId?` (Channel Posts) | Message |
| `groups.create` | name, firstRoomName = "general", memberIds (people, optional) | Group, Room |
| `groups.update` | groupId, name (owner or admin) | Group |
| `groups.setPhoto` | groupId, photo `{ contentType, data }` (base64, ≤ 512 KB, 512 px square) \| null (owner or admin; needs S3, else `Invalid`) | Group |
| `groups.photo` | groupId | GroupPhoto (any member) |
| `me.setPhoto` | photo `{ contentType, data }` \| null (same limits as `groups.setPhoto`; needs S3, else `Invalid` "Photos need a bucket (S3_*)"; pushes `PersonChanged` to me and everyone who shares a conversation with me) | Person |
| `bots.setPhoto` | botId, photo \| null (owner only; needs S3) | Bot |
| `accounts.photo` | memberId | Photo (a person's: any signed-in person; a Bot's: its owner and people who share a conversation with it, else `Forbidden`; `NotFound` without one) |
| `groups.get` | groupId | Group, Section[], Room[], members (with status), per-room unread |
| `groups.createSection` / `groups.createRoom` / `groups.renameRoom` / `groups.moveRoom` | … | Section / Room |
| `groups.createInvite` | groupId, expiresIn ≤ 30 days, maxUses? | Invite |
| `groups.join` | inviteCode | Group |
| `groups.addBot` | groupId, botId (owner only) | GroupMember |
| `groups.leave` / `groups.removeMember` | … | void |
| `chats.open` | personId | Conversation (`request` set while it is a Chat request, see specs/permissions §B) |
| `chats.acceptRequest` / `chats.deleteRequest` | conversationId (whoever was asked) | Conversation / void |
| `messages.list` | conversationId, before? seq, limit ≤ 100 | Message[] (main flow only: no thread replies unless `alsoSentToRoom`) |
| `messages.send` | conversationId, body, clientId (idempotency), threadRootId?, alsoSentToRoom? | Message |
| `messages.edit` | messageId, body (author only) | Message |
| `messages.delete` | messageId (author or Group admin) | void |
| `messages.hide` | messageIds (1–100, any author; not a channel's) | void. "Delete only for me": gone from my lists, search, pins, Threads, previews and unread counts on every device; nobody else is told |
| `messages.deleteItem` | messageId, mediaId (author only) | Message. One item of an album; the last one deletes the message |
| `messages.shared` | conversationId, kind `photos \| files \| links \| voice`, beforeSeq, limit | Message[] (newest first, Thread replies too; whoever may call `messages.list`) |
| `messages.forward` | messageIds (1–100, in order), toConversationId, hideSender, clientId (idempotency) | Message[] (the copies, in the target's main flow; each carries `forwardedFrom` = the first author, or null when `hideSender`). Caller must be in every source and the target; only undeleted text and finished Bot replies; copies mention no one; one rate-limit charge per call |
| `messages.react` / `messages.unreact` | messageId, emoji | void |
| `threads.list` | rootMessageId, before?, limit | Message[] |
| `threads.rename` | rootMessageId, title \| null (any member; null clears) | Message (the root; pushes `MessageUpserted`) |
| `threads.inConversation` | conversationId, closed (bool), subscribed (bool: only threads I follow), before? `{ lastReplyAt, id }`, limit ≤ 100 | ThreadSummary[] `{ root, unread, subscribed }`, newest reply first: open threads, or closed ones when `closed`. Members only |
| `threads.close` / `threads.reopen` | rootMessageId | Message (the root; pushes `MessageUpserted`). The thread's starter or a Group owner/admin; anyone else gets Forbidden |
| `threads.delete` | rootMessageId | void. Starter or Group owner/admin. Removes every reply (and their reactions and Inbox items) and the thread's name and state; the root stays a plain message. Refused (Invalid) while a Bot turn runs in the thread. Pushes `ThreadDeleted`, then `MessageUpserted` of the root |
| `threads.markRead` | rootMessageId | void. Moves my read mark of the thread to its newest reply |
| `threads.subscribe` | rootMessageId, on (bool) | void. I follow or unfollow the thread. Members only. Pushes `ThreadSubscribed` to my sessions |
| `conversations.markRead` | conversationId, seq | void |
| `conversations.markDelivered` | marks `{ conversationId, seq }[]` (≤ 100; conversations I'm not in are skipped) | void |
| `conversations.markAllDelivered` | – | void (delivered up to the last seq in every conversation I'm in) |
| `messages.receipts` | messageId (author only) | MessageReceipt[] `{ memberId, state, deliveredAt?, readAt? }`, the other members |
| `inbox.list` | before?, limit | InboxItem[] |
| `inbox.markRead` | ids | void |
| `connectors.list` | – | Connector[] (mine) |
| `connectors.createLink` | – | `{ code, command, expiresAt }` (10 min, one use) |
| `connectors.revoke` | connectorId | void |
| `connectors.projects` | connectorId | `{ id, name, path }[]` from T3 (live) |
| `connectors.models` | connectorId (owner only) | `{ selection, label, provider, runtimeModes }[]` from T3's `server.getConfig` (live) |
| `bots.create` | connectorId, t3ProjectId (null: the Bot's own folder), handle, displayName, replyIn, chatMode? (default `threads`), guestAccess? (default `off`), runtimeMode, model | Bot |
| `bots.update` / `bots.delete` | … (owner only; a patch: a field left out is unchanged) | Bot / void |
| `bots.guests` | conversationId, query, limit ≤ 20 | Bots I may @mention as a guest here (members of the conversation only; kind chat or room; not already members; handle or name starts with `query`; by handle) |
| `bots.openChat` | botId | Conversation |
| `bots.stop` | botId, turnId | void |
| `bots.newConversation` | conversationId (a `single` bot-chat; owner only, `Invalid` while a turn waits or runs there) | void. The next turn gets a new T3 thread; posts a `system` message "New conversation" (`ref` `new-conversation`) in the flow, drawn as a divider |
| `approvals.decide` | approvalId, decision `allow-once \| always-allow \| deny`, rule? | Approval |
| `approvals.answer` | approvalId, answers (owner only; every question answered, a choice must be an option unless free text is allowed) | Approval |
| `approvals.rules` / `approvals.removeRule` | botId / ruleId | ApprovalRule[] / void |
| `events.subscribe` | – | **stream** of LiveEvent |

Receipt rules (checks on my messages, "Read by"):
- A member has two marks, `lastReadSeq ≤ lastDeliveredSeq ≤ lastSeq`. Marks only move forward and are clamped to `lastSeq`. Reading a message also delivers it.
- **Delivered** means the member's app has the message: the app calls `conversations.markDelivered` for each live message and each conversation it loads, and `conversations.markAllDelivered` once after bootstrap (every conversation I'm in, every room of every Group, one statement). **Read** is `conversations.markRead`. Sending counts as reading what came before: the sender's own marks move inside the send's transaction.
- A mark that moves publishes `ReceiptChanged` (the member's two marks) to the people who wrote the main-flow messages it newly covers. Only the newest 1,000 covered messages are searched for authors (a first mark on a huge conversation must not scan it; older authors have no check on screen). A mark that doesn't move publishes nothing.
- The checks on a message are the weakest mark across the other members: one check = sent, two = delivered to all, filled = read by all. **A room's ✓✓ leaves Bots out** (a Bot reads only what it is asked about and would hold the checks back for ever); in a bot-chat the Bot counts.
- A Bot is **delivered** while its computer is online: when a message lands in one of its conversations, and, when the connector says hello, in all of its conversations at once (`markAllDelivered` for the Bot). It has **read** a message when the turn that includes it starts.
- `messages.receipts` (author only) lists every other member with a `state` (`sent | delivered | read`, always exact, from the member's marks) and `deliveredAt` / `readAt` from the ReceiptLog. Times exist only for a message younger than 48 hours, because older log rows are pruned (an hourly singleton job deletes rows with `at < now − 48 h`, 10,000 per statement); for an older message, or a state not reached, they are null.

`events.subscribe` is the single live stream for a client. The server sends only events for conversations, Groups, Bots and inbox items the person can see.

### 7.3 LiveEvent

```
message.created | message.updated | message.deleted | reaction.changed
thread.updated (rootId, replyCount, lastReplyAt)   // MessageUpserted of the root: counters, name, closed state
thread.deleted (conversationId, rootMessageId)     // ThreadDeleted: drop the replies (also-sent ones too) and the thread
thread.subscribed (conversationId, rootMessageId, subscribed)  // ThreadSubscribed: I started or stopped following it
conversation.read (conversationId, personId, seq)
receipt.changed (conversationId, receipt)   // ReceiptChanged: a member's delivered and read marks, to the authors they cover
conversation.added | conversation.removed
group.updated | room.created | room.updated | member.joined | member.left
presence.changed (memberId, presence, custom)
person.changed (person)                  // name or photo; to them and everyone sharing a conversation
typing (conversationId, threadRootId|null, memberId)   // shows in that thread when set, else the main flow        // v0 optional
bot.status (botId, state, detail)
bot.stream (turnId, messageId, delta)    // streamed reply text
bot.step (turnId, step)                  // tool call / output summary, grouped under the reply
approval.created | approval.decided
inbox.created
channel.upserted (row)      // ChannelUpserted: a Channel in my lists changed (join, new Post, settings, my membership, a link I can read); each person gets their own row
channel.removed (channelId) // ChannelRemoved: I left, was removed, or it was deleted
feed.prefs.changed (prefs)  // FeedPrefsChanged, to my own sessions
feed.saved.changed (messageId, saved)  // SavedPostChanged, to my own sessions
```

A Channel's messages reach its audience (Subscribers, members of linked Groups within the link's Topics) as `MessageUpserted`, each recipient with the masking their role allows.

On reconnect, the client calls `home.list` and `messages.list` for the open conversation again. v0 has no event replay.

## 8. Cluster entities

Every entity is an `Entity.make(name, [Rpc...])` with handlers in a Layer. Messages are persisted (SQL message storage), so a crash replays unacknowledged ones.

### 8.1 `Conversation` (key: conversationId)

- `Send`, `Edit`, `Delete`, `React`, `MarkRead`, `MarkDelivered`.
- Serializes writes: assigns `seq`, writes the row, parses mentions, updates the thread counters, then publishes LiveEvents and InboxItems.
- `DeleteThread` runs here too, so no reply lands between deleting a thread's replies and resetting its counters.
- After a write it notifies `Bot` entities: every Bot mentioned, plus the Bot of a bot-chat, plus Bots with `replyIn = mention-or-reply` when the message is a reply in a thread where that Bot already answered.

### 8.2 `Bot` (key: botId)

- `Trigger(conversationId, messageId)`, `Stop(turnId)`, `Decide(approvalId, decision)`, `ConnectorUp`, `ConnectorDown`, `TurnEvent(event)`.
- Holds a FIFO queue of triggers. One turn runs at a time per Bot in v0. Later triggers wait and show "queued".
- Turn lifecycle (pure function `bots/turnMachine.ts`: state × event → next state + effects; the entity runs the effects):

```
queued → starting → running ⇄ awaiting-approval → completed
                        ↘ failed      ↘ stopped
offline (connector down): queued triggers wait; status "off, messages wait"
```

Triggers are stored as `bot_turns` rows in state `queued`, so the queue survives a restart. A turn that waits for an Approval outlives a restart (§9.4); any other one in flight becomes `interrupted`.

- **Chat mode** (`Bot.chatMode`, set in Bot settings › General): `threads` (below) or `single`. In a `single` bot-chat a top-level message's turn runs in the **main flow** (`bot_turns.thread_root_id` null, `in_flow` true): its reply, steps and approval card have `threadRootId` null, and every such turn goes to the bot-chat's one T3 thread (`conversations.bot_t3_thread_id`, saved when the first turn starts) until `bots.newConversation` clears it. Switching modes changes only new top-level messages: a reply in an older thread still goes to that thread and its T3 thread. Rooms are always `threads`.
- In `threads` mode a Bot never writes in the main flow. A turn's **thread root** is the trigger message if it is top-level, else the root of the thread it is in; it is stored on `bot_turns.thread_root_id`, and every message of the turn (reply, steps, approval card, "busy" notice) has `threadRootId` = that root. A requeued or restarted turn keeps it.
- Maps each Nawah **thread** to one T3 thread: the first turn of a thread creates it (`thread.create` with the Bot's project, created with the placeholder title `Nawah · <where> · <first 60 chars of the root message> thread 1` (T3's placeholder rule is `/ thread \d+$/`) and a first `message.dispatch` carrying `titleSeed`, so T3 Code replaces it with a title from the user's title model; the connector forwards T3's title as `ThreadTitled`), and later turns in that thread send `message.dispatch` to it. A new top-level message starts a new Nawah thread and so a new T3 thread.
- Prompt sent to T3: the trigger message, plus context. In a bot-chat, nothing else is needed (T3 keeps the history). In a room, a turn from a top-level mention includes the last 20 main-flow messages since the Bot's previous turn in that conversation, as `name: text` lines. A turn inside a thread includes that thread's messages (root and replies, not the Bot's own) since the Bot's previous trigger in that thread, at most 20; the first turn in a thread someone else started includes the thread so far.
- The reply is a Nawah Message authored by the Bot, created when the turn starts (empty body, `botTurnId` set) in the turn's thread. `bot.stream` deltas fill it, and it is finalized at the end. Tool steps are compact step messages in the same thread (threads are one level deep), grouped under their reply by the `BotStep` event's `replyMessageId`.
- **Guest mode** (`Bot.guestAccess`, Bot settings › General; Telegram's `supports_guest_queries`): `off` (nobody, default), `groups` (people who share a Group with the owner, and the owner) or `everyone` (anyone signed in). An @mention of a Bot that is not a participant resolves, at send and at edit, when the author is a person, the conversation is a `chat` or `room` (never a `bot-chat`) and the access allows them; at most 3 guest Bots per message (further handles stay text). Otherwise the handle is plain text. A guest turn (`bot_turns.guest`) runs like any other (queue, status, steps, approvals to the owner, streaming reply, thread under the trigger; `MessageService.send` skips the membership check only for the Bot entity's `guest` flag) but the Bot is **not** added to `participants`, gets no read marks, and is not woken by `mention-or-reply` follow-ups. Its prompt is the trigger plus the message it quotes (`replyToId`, if not deleted), not the last 20 messages. Its Nawah MCP tools still refuse conversations it is not in. Turning access off later does not stop a running turn. `ConversationMembers.guests` lists Bots that answered here as guests (and are not members), at most 20 per conversation. `accounts.photo` of a Bot is also visible when its access is not `off` or it answered as a guest where I am.
- Status: `working` while a turn runs, `needs-you` while any approval is pending, `off` while no connector is up, `idle` otherwise.

### 8.3 `Presence` (key: personId)

- `Heartbeat(clientId)`, `Disconnect(clientId)`, `SetCustom`, `SetDnd`.
- Online while any client sent a heartbeat in the last 60 s (heartbeat every 25 s). Away after 10 min without input (the client sends `idle: true`). DND and custom status are stored. A custom status with `until` clears itself on a timer.
- Publishes `presence.changed` only on a real change.

### 8.4 `ReceiptPruner` (singleton)

One `Singleton` (not an entity): about hourly it deletes `receipt_log` rows older than 48 hours, 10,000 per statement. A failed round is logged and retried the next hour.

## 9. Nawah connector (`packages/connector`)

### 9.1 What it is

A CLI for Node and Bun, to be published on npm as `nawah-connector`. It holds two connections: an outbound WebSocket to the Nawah server, and a localhost connection to the T3 server on the same machine.

### 9.2 Connect flow

1. In Nawah: **Settings → My computers → Connect this computer** calls `connectors.createLink` and shows:
   `nawah-connector connect https://<nawah-host> <code>`
2. The connector:
   1. Finds the local T3 server: `T3_URL` env var, else `t3 environment` / the T3 CLI's default local address. It fails with a clear message if T3 isn't running ("Start T3 Code or run `t3 serve`").
   2. Gets its own T3 session on the same machine: `t3 auth session issue --scope orchestration:read --scope orchestration:operate --scope providers:manage` (label `Nawah connector`; `providers:manage` is what T3 0.1.16 asks for `server.updateSettings`, §9.6). It never asks the user to copy a T3 code. It verifies the exact CLI flags against the pinned T3 version.
   3. Exchanges the Nawah link code for a long-lived **connector token** (`POST /api/connectors/claim`, body `{ code, machineName }`). The code is `XXXX-XXXX-XXXX` (60 bits, valid 10 minutes, one use, stored as a sha-256 hash, at most 5 per hour per person). The token is random 32 bytes, stored as a sha-256 hash, and bound to one person and one machine. A wrong, used or expired code all answer 401.
   4. Saves both credentials in `~/.config/nawah/connector.json` (file mode 0600).
3. `nawah-connector start` (or `connect` keeps running) opens the WebSocket and registers the machine name and T3 version. It reconnects with backoff (1 s → 30 s, jitter).
4. `nawah-connector install-service` writes a systemd user unit / launchd agent, so Bots work after logout. Optional in v0; document it.

Revoking: `connectors.revoke` (owner only) marks the token revoked, ends the live session and sets the owner's Bots to `off`. The connector's open `connector.commands` stream fails with `ConnectorRevoked`, and a revoked token that dials in again is let through the HTTP upgrade and answered `ConnectorRevoked` on `connector.hello` (an unknown token, or a session token, is refused with 401 at the upgrade). The connector deletes its config file only on `ConnectorRevoked`. Results and events from a session that is no longer the connector's current one are dropped quietly. The T3 session can be revoked in T3 under **Settings → Sharing & access** (`t3 auth session revoke`, or `nawah-connector forget`).

### 9.3 T3 calls the connector makes

From `@t3tools/contracts` (pinned). Names checked in `/workspace/t3code/packages/contracts/src/orchestrationV2.ts`:

| Purpose | T3 call |
|---|---|
| WebSocket auth | `POST /api/auth/websocket-ticket/rpc` with the bearer session → short-lived ticket for the socket URL |
| List projects | `orchestration.subscribeShell` (first snapshot) or `GET /api/orchestration/shell` |
| New T3 thread for a conversation | `orchestration.dispatchCommand` with `{ type: "thread.create", projectId, title: "Nawah · <conversation>" , … }` |
| Run a turn | `orchestration.dispatchCommand` with `{ type: "message.dispatch", threadId, runId, text }` |
| Follow a turn | `orchestration.subscribeThread` → `message.updated`, `turn-item.updated`, `provider-turn.updated`, `runtime-request.updated` |
| Answer an approval | `orchestration.dispatchCommand` with `{ type: "runtime-request.respond", threadId, requestId, decision }` |
| Stop | `orchestration.dispatchCommand` with `{ type: "thread.stop", threadId }` |
| Hide a Bot's thread (T3 0.1.18+) | `orchestration.dispatchCommand` with `{ type: "thread.tag.set", threadId, tag: "bot", tagged }` |

T3's MCP endpoint is **not** used, because it cannot approve permission requests (`apps/server/src/mcp/toolkits/thread/tools.ts:152`: "this cannot approve a permission request"). The connector also calls `server.updateSettings` once per `start`, to give T3's agents the Nawah MCP server (§9.6), and once ever to turn on T3's `hideTaggedThreads` with `bot` added to `hiddenThreadTags` (others kept).

**Hidden Bot threads.** Each Bot has "Hide its threads in T3 Code" (`hideInT3`, on by default). Its `StartTurn` carries `hideInT3`, and the connector tags the thread `bot` on every such turn, before its message; a failed tag never fails the turn. Summary turns are always hidden. Threads from earlier turns are tagged, or untagged when it is turned off, with `HideThreads` when the Bot's computer comes on (`bots.t3_hidden_synced`, `T3Hiding`); a computer without `CAPABILITY_HIDE_THREADS` (T3 before 0.1.18) gets neither.

### 9.4 Connector API (`ConnectorRpcs`, server ⇄ connector)

The connector is the RPC client and the Nawah server is the server. Commands flow server → connector through one long-lived stream.

| Method | Direction | Payload |
|---|---|---|
| `connector.hello` | C → S | machineName, t3Version, connectorVersion → `{ connectorId }` |
| `connector.commands` | S → C stream | `ListProjects`, `ListModels`, `StartTurn { turnId, t3ThreadId \| null, projectId, text, title, titleSeed?, runtimeMode, model }` (the connector runs a stand-in for a mode the model's provider lacks, `specs/bot-model/SPEC.md` §1, and moves a reused T3 thread to the Bot's model and mode), `Respond { turnId, t3ThreadId, requestId, decision }`, `Answer { turnId, t3ThreadId, requestId, answers }`, `Stop { turnId, t3ThreadId }`, `ResumeTurn { turnId, t3ThreadId, t3MessageId }` (below); each with a `commandId` |
| `connector.result` | C → S | `{ commandId, ok, error, projects?, t3ThreadId?, t3MessageId?, openRequests? }`. `projects` has each project once and never a Bot's own folder |
| `connector.turnEvent` | C → S | `Text { text }` (the **full** reply so far, not a delta), `Step { step }` (sent once), `ApprovalRequested { requestId, tool, summary, detail }` (`tool` is T3's request kind, e.g. `command`; the command is in `summary`), `QuestionAsked { requestId, questions }` (T3 `user_input_request`; the turn waits for the answers), `Todos { items }` (the agent's whole to-do list on each change; the server sends it to members as `BotTodos`, not stored), `Completed { text }`, `Failed { reason }`, `Stopped`, `ThreadTitled { title }` (T3's generated title; the server names the thread root with it unless a member did, and republishes the root) |

Each command has an id. The connector answers each command exactly once; the server waits for the result with a timeout (`ListProjects` 15 s, `StartTurn` 60 s, `Respond` and `Stop` 20 s). `ConnectorOffline` is not in `ApiError`, so a person asking for projects or an answer while their computer is down gets `Invalid("Your computer is offline")`.

When the socket drops, a turn that never got a `t3ThreadId` result goes back to the front of the queue and its `StartTurn` is sent again after the reconnect, into the same reply message. The Bot is `off` until the computer is back. What happens to a turn that had a thread, when the socket drops or the server restarts:

- **It waits for an Approval, and its connector has the capability `resume-turn`**: it goes on waiting, with its card (an answer meanwhile gets "Your computer is offline"). On the reconnect the server sends `ResumeTurn { turnId, t3ThreadId, t3MessageId }` (`t3MessageId` is from the `StartTurn` result). The connector finds the run in T3, also after a restart of its own, follows it again, and answers `openRequests`: the requests T3 still holds. It asks those again, so the server has their whole text. Cards of other requests expire: they were answered in T3, or T3 restarted. T3 gives every request its own id and takes one answer for it, so an old card never answers another request. A turn T3 doesn't have becomes `interrupted`.
- **Anything else** becomes `interrupted` (its reply says so), and T3's run is stopped: `Stop` goes out on the reconnect (`bot_turns.stop_owed`), and no turn of this Bot starts before it was answered. The same holds for a Stop that couldn't reach the computer. If T3 refuses for a minute, the Bot goes on in a new T3 thread. This works with every connector.

A computer its owner removed ends the turn at once. Events for a turn that is not the running one are ignored. If T3 reports a failed `StartTurn` (for example a brand-new project with no thread, which has no model to use), the error text becomes the Bot's reply and the turn is `failed`.

A turn's reply message is created when the turn starts (kind `bot-reply`, empty, `streaming: true`) and is rewritten by each `Text`; there is no separate `bot.stream` event, clients see `MessageUpserted` of the same message. Each `Step` becomes a `bot-step` message in the turn's thread, next to the reply (`body` = title, then detail on a second line; `ref` = the step kind) plus a `BotStep` event. Status changes go to everyone who shares a conversation with the Bot (`BotStatusChanged`).

### 9.5 Approval mapping

| Nawah button | T3 `ProviderApprovalDecision` | Nawah side effect |
|---|---|---|
| Allow once | `accept` | none |
| Always allow | `acceptAlways` | also store an `ApprovalRule` for this Bot (tool + command prefix or path), shown under Bot settings › Permissions with a remove button |
| Deny | `decline` | none |

- Before showing an approval, the Bot entity checks its `ApprovalRule`s and answers `accept` automatically on a match (and posts a one-line "Allowed by your rule" step).
- A rule is `tool` plus a pattern. Always allow stores the whole command (from an older connector, or for anything else, the `summary`), trimmed at both ends and otherwise unchanged (inner spaces and newlines stay, because they can change what a command does), however long. A rule matches only a request with the same tool and the same trimmed summary, so approving one command never allows another. "Always allow similar" stores a `prefix` rule instead, only for a single simple command (`specs/bot-model/SPEC.md` §1).
- Approval cards go only to the Bot owner. The conversation gets a message of kind `approval` (`ref` = approvalId, body "Needs approval", or "Asks a question" for questions; later "Allowed", "Always allowed", "Denied", "Expired" or "Answered") that does not contain the command, so other members see "Waiting for <owner>". `approvals.get`, `approvals.pending`, `ApprovalUpserted` and the Inbox item are the owner's alone. Deciding and answering are serialized in the Bot entity: the first answer wins, a second gets `Conflict`. A decided card leaves the conversation (zen, §10).
- A pending approval expires when the turn ends or is stopped.

### 9.6 Nawah tools for Bots (MCP)

A Bot's agent reads and acts in Nawah through MCP tools, with nothing to install:

1. `start` writes T3's `settings.mcpServers.<name>` (`nawah_` and 12 random hex digits, kept in the connector's config; the one named `nawah` from before is removed) = stdio `<bun> <connector bin.ts> mcp` (plus `NAWAH_CONNECTOR_CONFIG` when set). T3 starts it for every agent; its tools are `mcp__<name>__*`, shown as `mcp__nawah__*`. A T3 session without `providers:manage` (linked before this) logs "run `connect` again" and Bots keep answering without tools.
2. `nawah-connector mcp` is a pipe: each stdin JSON-RPC line goes to `POST /api/mcp` with the connector token and the agent's T3 thread (`T3CODE_THREAD_ID`, header `x-nawah-t3-thread`). Offline or not linked, it answers `initialize` and an empty tool list itself.
3. The server picks the Bot from the thread: the latest `bot_turns` row with that `t3_thread_id` whose Bot runs on **that** connector. Any other thread (the owner's own T3 work, another computer, another owner) gets no tools. A call works only while that turn is in flight (`starting`, `running`, `awaiting-approval`); a T3 thread used by hand later cannot act as the Bot. A new turn in a reused T3 thread counts before its start result arrives (the current turn is the latest of that Nawah thread). Only while a turn on that computer is starting without a thread does an unknown thread wait (≤ 3 s) on `initialize` / `tools/list`; any other thread is answered at once.
4. Tools are Nawah endpoints run **as the Bot** through the same handlers as a person's socket, so membership and role checks apply unchanged: a Bot sees only conversations it is in, and Group admin actions need the Bot to be an admin. `apps/server/src/mcp/tools.ts` (`BOT_ENDPOINTS`) lists them; adding an endpoint there is all it takes (its JSON Schema comes from the RPC payload). Plus `nawah_context`: the Bot, its owner, and the conversation, thread and message of the turn. Left out: sign-in and sessions, presence, photos, computers, Bots and approvals, the event stream.
5. A turn the **owner** started may reach every conversation the Bot is in. A turn anyone else started may act only in its own conversation and that conversation's Group (every `conversationId`, `groupId`, message, room and section id in the arguments is checked; `home_list` is refused), so a member can't make the Bot read out the owner's other chats.
6. Through tools a Bot edits or deletes only its plain `text` messages (never replies, approval cards or pages), and `messages_send` has the person rate (20 per 10 s).
7. Some tools run without the provider's approval card: `specs/bot-model/SPEC.md` §1 "Nawah's own tools".
8. `initialize` tells the agent its final answer is already posted as its reply, so `messages_send` is for writing elsewhere.

## 10. Web app (`apps/web`)

### 10.1 Platform modes

| Mode | Detection | Behaviour |
|---|---|---|
| Browser | default | Talks to the Nawah server set by `VITE_NAWAH_URL` (default same origin) |
| Inside T3 desktop | `window.desktopBridge` (T3 preload) present and origin `t3code://app` | Same app. Adds a **Connect this T3** shortcut in Settings → My computers that shows the connector command prefilled for this machine. Uses hash routing, absolute asset URLs (`/assets/…`), and never sets `VITE_HTTP_URL` / `VITE_WS_URL` |

How the owner uses it inside T3: build `apps/web` (`cd apps/web && bun run build`), then **View → Use Custom Frontend…** → pick `apps/web/dist` → **Trust and Use**. For live edits, paste the Vite URL (requires T3's Vite plugin, so v0 documents the build-folder route). **View → Restore Bundled Frontend** goes back to T3's own UI.

Routing is hash-based in both modes (`#/c/<conversationId>`, `#/g/<groupId>/r/<roomId>`, `#/inbox`, `#/me`) so the same build works in both.

### 10.2 Effect UI structure

Per Rat Stack: each feature owns a Model, Messages, `update`, and named Commands. Commands call the `RpcClient`. Views read the Model and send Messages. One app-level store holds the session, home list, open conversation, LiveEvents reducer and presence.

### 10.3 Screens (from the prototype shell, prototype §2)

| Screen | Content |
|---|---|
| Welcome, sign in, sign up | Welcome: 4 feature slides as a story, each with a Lottie animation (local LottieFiles assets, Lottie Simple License; a still frame under reduced motion; the art itself does not mirror) (segmented progress bars, ~5 s each, tap right/left for next/previous, mirrored in RTL, hold to pause, no auto-advance under reduced motion), Skip, Get started → sign up, I have an account → sign in. Sign in: email, password (show/hide). Sign up in 2 steps with progress and Back: Account (email, password) → Profile (display name, handle optional: typed in any case, stored lowercase; empty, the server picks one from the name, else the email, adding `_1234` when taken). Every error sits under its field; the server's 400/409 name the field (`{ error, message, field }`: taken email, taken handle) and sign-up returns to that field's step. After a sign-up (not a sign-in), a ~2 s confetti celebration with "Welcome, {name}!" (tap, click, Escape or Back skips it; none under reduced motion), then the app |
| Shell (desktop) | **list** (chats, Groups, Bots; unread badges, @ marker, status dots) · **rooms sidebar** (Group header + menu: Settings, Invite, Members, Add room, Add Bot, Leave; Sections with rooms, each with its 5 newest open threads I joined under it on a tree line (unread bold with an edge mark, the open one highlighted, "N more" opens the Threads list; closed threads hidden); hidden while the Group has one room, which opens straight into its conversation) · **conversation** · optional **thread panel** on the right. Resizable list; on any page but the list itself it shrinks to an avatar rail with unread dots that peeks open on hover or keyboard focus, unless pinned open (header toggle or ⌘/Ctrl+B, remembered per browser) and resizable thread panel (drag its left edge; 320 px to 60% of the window; remembered per browser) |
| Shell (mobile ≤ 767 px) | stacked: list → rooms → conversation, with Back. Bottom bar: Chats, Inbox, Settings |
| Conversation | **bubbles**: my messages on the right in the chat theme's bubble colors (the accent by default) on its wallpaper, others on the left with avatar and name (name on the first of a run; same author within 5 min groups). Day dividers, edit/delete/react menu, thread reply count. Header icon row (room and chat): **Threads** first — a popover with Active / Closed tabs, a search on thread names, rows with name, reply count, last reply time and an unread dot (only on threads I joined); a row opens the thread panel. The thread panel's "…" menu: Join thread / Leave thread, Rename (any member), Close / Reopen and Delete (starter or Group owner/admin; Delete asks first); a closed thread shows "This thread is closed. A reply reopens it." with Reopen. Bot turns follow T3 Code's zen mode: only the final reply shows; while the Bot works, one status line shows its to-do progress or latest step; an approval or question card shows only while it waits, then leaves. Steps stay in the turn's thread. Bodies render Markdown (§10.5). Composer with @mention picker (people and Bots in this conversation), "Also send to room" in threads. A one-room Group's header shows the Group photo and name, and a menu: Settings, Add room, Invite, Add Bot, Leave |
| Group settings | popup: photo (cropped square, resized to 512 px), name, members (people and Bots, with role). Owner and admins edit; members see it read-only. **Bots** (needs `ManageBots`): each Bot with its owner, whose computer it runs on, its modes here, a limit, Remove, and Add a Bot. Without S3 a photo change shows "Group photos need a bucket (S3_*)" |
| Bot chat | **threads** mode, laid out like a Group with rooms: a threads pane beside the page (Bot avatar-as-status and state, owner's settings gear, a prominent **New thread**, search, Active / Closed tabs, rows with the thread's name, a state mark — working spinner, "Needs you", "Waiting" for a message the Bot hasn't started — last activity and an unread dot); the open thread fills the page (centred column, header `Bot › thread name` with the thread "…" menu and Stop); with none open, a start screen (who the Bot is, where it runs, the composer that starts a thread, the 4 latest threads as cards). Opening the chat opens its last active thread on desktop; a phone shows the start screen with the whole list, and a thread with Back. **single** mode: a plain 1:1 column, the Bot's replies in the flow with their steps folded under them, **New conversation** in the header (owner, off while it works) and a divider where it started over. Both: a "needs you" strip while approvals are pending. Bot settings show the mode as two cards (Threads / One chat) with a small drawing and one line each |
| Approval card | Bot and computer, what it wants to do (command or path), why it asks in one line with a link to that setting, **Allow once · Always this command · All `git status` commands · Deny** (only the answers that hold, `approvalChoices`); others see only that the Bot waits for its owner |
| Question card | the agent's questions: one or several choices, free text when allowed, **Send answers** once all are answered; others see "Waiting for <owner>" |
| Inbox | mentions, replies to me, approvals, invites; click opens the message |
| Settings | `#/settings` and `#/settings/<page>` (`#/me` still opens it). Desktop: section list (profile card on top) beside the page, Profile by default; phone: the list, then a page with Back. **You**: Profile (a card with the photo beside the name: clicking the photo, marked by a camera badge, opens View photo / Change photo / Remove photo, View and Remove only with a photo; same crop as Group photos, "Photos need a bucket (S3_*)" without S3; a second card with the @handle, changeable: typed lowercase, 3–30 `a-z0-9_`, "That handle is taken" inline on Conflict; one Save for name and handle). Status lives in the account menu at the bottom of the chat list (avatar, name, status line): Set a status (emoji + text, suggestions with durations, "clear after", Do not disturb), Automatic / Do not disturb, Profile, Settings, Sign out; `#/settings/status` opens Set a status. **App**: Chat › Theme (Light/Dark/System; preset chat themes drawn as mini chats: Classic (the default, after Telegram: AA blue #2a77c5, its green-gold doodle gradient, a light green bubble by day, Telegram Night's blue-black and #2b5278 bubble by night), Telegram's accent swatches (Blue, Violet, Green, Cyan, Orange, Rose, Slate) with its soft gradients, Mono (monochrome, no wallpaper) and Clay (warm paper, terracotta), which also retint the app's chrome, the gradient-bubble ones (Sunset, Ocean, Aurora, Peach), and Teal, the old default, last; Wallpaper: a grid of ready tiles (None, each preset's fill + doodles, Upload photo), a pattern picker (None / Chat / Tech / Nature / Shapes / Space: original line-art SVG tiles from `@nawah/ui`), a pattern-strength slider (0–100), and the fill's 1–4 colors + rotation; every preset theme but Mono, the default too, has a soft fill and a pattern, so a chat is never flat; dark mode draws the same hues deep and the doodles pale and fainter, and dims a photo; a photo is downscaled (≤1600 px JPEG, ≤15 MB picked, ≤1.5 MB kept) and stays on this device, never in the JSON. Custom: accent, my bubbles 1–4 colors; Copy/Paste theme JSON, the `@nawah/ui/theme` format shared with mobile (v2: `wallpaper.pattern` by id and `wallpaper.intensity`; optional `light` / `dark` objects with a scheme's own `accent`, `bubble`, wallpaper `fill`, and `bg` + `surface` + `ink` for the chrome, which older apps ignore, and an edit of accent, bubbles or wallpaper drops the scheme's own one; v1 JSON still pastes: a v1 preset becomes today's preset, a v1 Custom keeps its colors; an unknown pattern id falls back to Chat); saved per device) · Language (System / English / العربية; follows the system until chosen, and switching reloads the app). **Bots**: My computers (connectors list, Connect this computer, Revoke) · My Bots (create, settings, Always-allow rules). **Account**: Security (change password: current + new + confirm, min 8, signs out my other sessions; active sessions with device, sign-in time, "This device", Sign out each or all others; Sign out). People's photos show wherever their avatar does and refresh on `PersonChanged` |
| New | chat with a person, Group (name, optional people, first room `general`), Bot. The link is labelled "New Chat, Group or Bot" |
| Join | `#/join/<code>` → Group preview → Join |

### 10.3.1 Markdown (`packages/client/src/markdown.ts`)

Message bodies stay Markdown source (≤ 8,000 chars). The same code serves web and mobile.

| Piece | Behavior |
|---|---|
| Read | `parseMarkdown`: CommonMark + GFM (headings, bold, italic, strike, inline and fenced code, links, lists, task lists, quotes, tables, hr) into a typed tree the views render. @mentions still render as mentions. Never HTML: raw tags show as text |
| Write, inline | `highlightMarkdown`: the composer styles Markdown as you type, markers kept and dimmed. The text stays the source |
| Write, selection | A floating menu on selected text: bold, italic, strike, code, link (`applyFormat`) |
| Write, full editor | A composer button opens a larger editor: toolbar (bold, italic, strike, code, link, bullet, numbered, quote, code block), ⌘/Ctrl+B, I, K, E, ⇧X (strike), same live styling, no preview pane. Send from it, or collapse keeping the draft |

### 10.4 Mobile app (`apps/mobile`)

Expo (React Native) with the web's phone layout (§10.3), sharing `packages/client` with the web.

| Rule | As built |
|---|---|
| Default server | `EXPO_PUBLIC_NAWAH_URL`, else `http://localhost:4410` |
| Change server | Sign-in → **Change server**: the address must answer `GET /api/info` with `{ app: "nawah" }` within 5 s. No scheme means https, then http once if https is unreachable |
| Account | (server, person). Signing in again to the same pair updates it; the same person on another server is another account |
| Labels | Default server: the person's name. Other servers: name · server name (`NAWAH_SERVER_NAME`), or the host when it has none |
| Settings | The web's Settings pages (§10.3) as a grouped list and stack pages: Profile, Status, Chat (theme), Language, My computers, My Bots, Security. The theme is the same JSON as the web (`@nawah/ui/theme`), kept on the phone; gradient bubbles and wallpapers draw with `expo-linear-gradient`. Follow-up: the wallpaper's doodle pattern and a photo (the phone draws the fill only; `react-native-svg` isn't installed yet) |
| Switch, add, sign out | **Settings → Accounts**. Sign out ends that account's server session (best effort) and keeps the others; the next one becomes active |
| Session ended | When a server refuses an account's session, that account is removed and the app returns to the chat list |
| Invites | `nawah://join/<code>?server=<url>`. For a server with another account here: switch to it; with none: sign in there, then the invite opens |

## 11. Server HTTP surface

| Route | Purpose |
|---|---|
| `GET /rpc?ticket=` (WebSocket) | `NawahRpcs`, one-use ticket from `/api/auth/ws-ticket` |
| `GET /connector` (WebSocket) | `ConnectorRpcs`, connector token in `Authorization: Bearer`; 401 for an unknown token (a session token is one); a revoked token is let in and answered `ConnectorRevoked` (see §9.2) |
| `POST /api/mcp` | MCP (JSON-RPC, one message per request) for Bot agents, §9.6: connector token in `Authorization: Bearer` (401 when unknown or revoked), T3 thread in `x-nawah-t3-thread`; 202 for a notification |
| `POST /api/connectors/claim` | `{ code, machineName }` → `{ connectorId, token }` (one use, 10 min; 400 for a malformed body, 401 for any bad code) |
| `GET /api/info` | `{ app: "nawah", name }`, no auth; `name` from `NAWAH_SERVER_NAME` |
| `GET /api/og?path=` | `PageMeta` (title, description, photo URL) for a shared web path, no auth: a public Channel (`/ch/…`, `/feed/…`), a Channel invite (`/cj/…`), a valid Group invite (`/join/…`); 404 for anything else. Cached 10 min |
| `GET /api/og/photo?path=` | that page's photo bytes, no auth; 404 without one |
| `GET /healthz` | liveness |
| `GET /*` | serves `apps/web/dist` in production |

CORS allows the configured web origin and `t3code://app`.

## 12. Storage

Postgres schema in `apps/server/src/db/migrations/` (Effect SQL migrator, one file per change). Tables follow §6 one to one, plus `sessions`, `ws_tickets` and the Cluster's message and runner tables.

People and Bots share an `accounts` table (`id`, `kind` person or bot, `handle`, `display_name`, `avatar_color`, `photo_updated_at`): its unique index keeps a handle unique across both. `people` keeps email, password hash and `created_at`; `bots` keeps owner, connector, project and `reply_in`. Both point at their account, and deleting a Bot deletes its account, which frees the handle. `participants`, `group_members` and `reactions` reference `accounts`; message authors and Inbox actors don't, so a deleted Bot's messages stay.

Indexes v0 needs:
- `messages (conversation_id, seq)` unique; `messages (thread_root_id, seq)` partial where not null.
- `messages_threads_open` / `messages_threads_closed`: `(conversation_id, last_reply_at DESC, id DESC)` partial on roots with a reply, one per closed state, for `threads.inConversation` (one range scan that stops at the page). `inbox_items (message_id)` partial, for rewriting or dropping a message's Inbox items.
- `participants (member_id)`, `group_members (member_id)`.
- `receipt_log (conversation_id, member_id, kind, seq) include (at)` for `messages.receipts` (migration 0012); `receipt_log (at)` for the prune (migration 0013).
- `inbox_items (person_id, created_at desc)` partial where `read_at is null`.
- `bot_turns (bot_id, state)`; `approvals (bot_id, state)`.

Channels (migration `0034_channels`): `channels`, `channel_members` (one owner by a partial unique index), `channel_links`, `feed_prefs`, `conversations.channel_id` (kind `channel`), `chat_folders.channels`, and a partial index `messages (conversation_id, created_at DESC, id DESC)` on roots for the Feed. A Post's Topic is `messages.tags[1]`. Handle triggers on `accounts` and `channels` refuse a handle the other table holds (the same unique violation as the plain index). Channel photos are in the bucket at `channels/<id>`.

Group, person and Bot photos live in an S3-compatible bucket (`S3_*`, optional), never in Postgres (keys `groups/<id>`, `accounts/<id>`); `groups.photo_updated_at` and `accounts.photo_updated_at` are the cache keys. Migration `0009_account_photos` adds the account column. Migration `0011_sessions` gives each session an id (not its token) and a device label, so a person can list and revoke them. Migration `0007_groups_only` turns each group chat into a one-room Group (room `general`, same conversation id, the earliest person owns it, every other person is admin) and drops group chats with no person left. Migration `0008_thread_titles` adds the thread name and who set it (`member` or `t3`). Migration `0017_bot_chat_mode` adds `bots.chat_mode`, `conversations.bot_t3_thread_id` and `bot_turns.in_flow`. Migration `0016_thread_state` adds `last_reply_seq`, `thread_closed_at`, `thread_closed_by`, the `thread_reads` table and the indexes above. Migration `0022_guest_bots` adds `bots.guest_access`, `bot_turns.guest` and the index `bot_turns (conversation_id) WHERE guest`.

Every list query is paged (limit ≤ 100) and scoped by the caller's membership. No query reads a whole table.

## 13. Security

- Closing, reopening and deleting a thread is for its starter or an owner/admin of the conversation's Group (a chat has no Group: only the starter). Renaming stays open to any member.
- Every RPC checks the caller's membership of the conversation, Group or Bot. Deny tests cover: a non-member reading or sending, a member editing someone else's message, a non-owner deciding an approval, a non-owner creating a Bot on someone else's connector, a revoked or expired connector token, a used or expired link code and invite.
- The connector token can only call `ConnectorRpcs`, and only for its own Bots' turns. A session cookie can't call `ConnectorRpcs`.
- Message bodies are rendered as text with autolinks, never as HTML. The one exception is a Bot's HTML page (kind `bot-html`, from T3's `html_render`): it renders only inside an iframe with `sandbox="allow-scripts"` (opaque origin, no access to the app, its cookies or storage), from `srcdoc`, under a CSP that blocks network requests (`connect-src 'none'`, `form-action 'none'`, no remote images: specs/rich-messages/SPEC.md "Remote images in a Bot's page"); its source never enters the app's DOM or previews. On mobile it renders in a `react-native-webview` with the same CSP document at origin `null`, every navigation after the first load refused, and no file access, cookies, DOM storage, new windows or permissions.
- Bot replies from T3 are untrusted text. The Bot entity never executes anything from them.
- A Bot only runs on its owner's connector. A Bot in a Group answers only when someone mentions it. Any member may trigger it in v0 (§18.3).
- Rate limits: 20 messages / 10 s per person per conversation; 5 connector link codes per hour per person.

## 14. Testing

| Layer | Tests |
|---|---|
| contracts | schema round-trips, limits (body length, handle pattern) |
| server services | `it.effect` with Testcontainers Postgres: send/edit/delete/react, seq is gapless under 50 concurrent sends, thread counters, mention parsing, unread and @ marker, inbox items, invites (expired, used up), presence timeouts, receipts (marks only move forward, `markAllDelivered`, the 48 h prune, concurrent marks), all deny tests from §13 |
| Bot entity | with a fake connector: queue order, one turn at a time, room context, streaming into one message, approval → decide → T3 decision mapping, Always-allow rule auto-accept, connector down → "off" and resume, stop |
| connector | against a fake T3 RPC server built from `@t3tools/contracts`: create thread, dispatch, map events, respond, reconnect; one opt-in e2e against a real local T3 (`NAWAH_E2E_T3=1`) |
| web | Effect UI update functions as pure tests; one Playwright run: two people chat, thread, mention, Bot reply with approval |

Gate: `bun run check`.

## 15. Acceptance checklist (v0)

- [ ] `bun install && bun run db:up && bun run dev` starts the server and web app on a clean clone.
- [ ] Two browsers: sign up two people, create a Group, invite, join, chat live in two rooms.
- [ ] Thread reply with "Also send to room" shows in both places, reply count updates live.
- [ ] `@person` puts an item in their Inbox and an @ marker on the room; `@bot` triggers the Bot.
- [ ] Status: closing the second browser turns the person away/offline in ≤ 90 s; a custom status with "clear after 1 min" clears itself.
- [ ] `nawah-connector connect …` on a machine with T3 running shows the machine under My computers within 5 s.
- [ ] Create a Bot from a T3 project; DM it; the reply streams in; the T3 thread exists in T3.
- [ ] A Bot turn that needs a tool approval shows the card to the owner only; Allow once continues; Always allow stores a rule and the next identical request is auto-allowed; Deny ends with the Bot reporting the denial.
- [ ] Stop the connector: the Bot shows "off, messages wait"; a message sent meanwhile runs once it reconnects.
- [ ] The same `apps/web/dist` loads in T3 desktop via **Use Custom Frontend…**, and everything above works there.
- [ ] Gate passes; screenshots of desktop, mobile and the T3 window attached to the PR.

## 16. Build plan

| Round | Who | Work |
|---|---|---|
| 0 | lead | Bun workspace and tooling, `docker-compose.yml`, all of `packages/contracts` (done, tested) |
| 1 (parallel) | **S1 server core** | `apps/server`: skeleton (Bun HTTP, `/rpc`, auth, Postgres, migrations, Cluster `SingleRunner`), people, status and Presence entity, groups, conversations, messages, threads, mentions, inbox, LiveEvents; bot RPCs answer `Invalid("not yet")` |
| | **S2 connector** | `packages/connector`: CLI, T3 client over T3's WebSocket RPC, `ConnectorRpcs` client, fake-T3 tests, opt-in e2e against the local T3 |
| | **W1 web** | `apps/web` + `packages/ui`: every screen in §10 on Effect UI, against an in-memory fake of `NawahRpcs` so it runs without the server |
| 2 | **S3 server bots** | on S1: `/connector` socket, claim, connector registry, Bot entity and turn machine, approvals and rules, bot and connector RPCs |
| 3 | lead + reviewers | integrate, run end to end in a browser and in T3, Qannas review and QA, fix |

After v0, one slice per day: voice rooms, forums, Bot permissions, files, search.

## 17. Risks

| Risk | Mitigation |
|---|---|
| Effect UI API changes (unstable export) | pin exact; keep views thin; logic lives in update functions with tests |
| T3 internal RPC changes between releases | only the connector imports `@t3tools/contracts`; pin the version; connector reports `t3Version` and refuses unknown majors with a clear message |
| `t3 auth session issue` flags differ by version | connector checks `t3 --version` and falls back to asking the user to run `t3 auth pairing create` and paste the code |
| Effect Cluster is unstable too | single runner in v0; entity code behind services so it can move to plain Effect + SQL if needed |
| A custom frontend replaces T3's whole window | documented; **View → Restore Bundled Frontend** switches back |

## 18. Owner decisions (2026-12-14)

1. **Repo:** build in this repo on a clean branch `feat/nawah-v0` from `main`. The earlier rat-stack clone (`chore/clone-ratstack-template`) and the prototype branch stay as they are; the prototype is read with `git show prototype/nawah-ux:<path>`.
2. **Hosting:** everything runs on this machine for now: Postgres in Docker, the Nawah server, the web app, the connector and the local T3 (`t3` v0.1.16).
3. **Bot permissions:** no permission system in v0. Any member of a conversation the Bot is in can trigger it with an @mention. Approvals still go to the Bot owner. A permission system (who may use a Bot, `Group.botSharing`) is a later day. This replaces the owner-only rule in §13.
4. **Bots answer in threads (2026-12-15):** a Bot never replies in the main flow (in a `threads` bot-chat and in rooms; a `single` bot-chat answers in the flow, see 11). Opening a Bot shows its last active thread, and you can switch or start a new one; in a Group every new message that mentions the Bot starts a thread and the Bot answers there.

5. **Groups replace group chats (2026-12-17):** no `group-chat` kind and no `groupChats.create`. New Group = name, optional people, first room. A one-room Group opens straight into its room and hides the rooms sidebar until a 2nd room. Existing group chats became one-room Groups in migration 0007.
6. **Group photos in S3 (2026-12-17):** the client crops and resizes to 512 px (≤ 512 KB); the server keeps the image in an S3-compatible bucket and the timestamp in Postgres. Without a bucket, `groups.setPhoto` fails with "Group photos need a bucket (S3_*)" and everything else works.
7. **Markdown (2026-12-17):** messages are Markdown source, rendered as CommonMark + GFM and never as HTML. The composer styles it live, with a selection menu and a full editor (§10.3.1).
8. **Thread names (2026-12-17):** a thread root can carry a name. Any member renames it (`threads.rename`); a T3 Code generated title names it only if no member did. Migration 0008.

9. **Receipt times kept 48 hours (2026-12-17):** delivered and read marks are exact for ever, but the times behind "Read by" live in `receipt_log` for 48 hours only. Older messages show who read them without a time.

10. **Threads open and closed, Discord-style (2026-12-17):** a thread is open or closed. Its starter or a Group owner/admin closes, reopens or deletes it. A person's reply in a closed thread reopens it (Discord unarchives on a new message); a Bot's turn keeps working in a closed thread and leaves it closed. Delete removes the replies and keeps the root as a plain message (like deleting a Discord thread keeps its starter message), so the main flow never loses a message someone else wrote there; it waits until no Bot turn runs in the thread. The rooms sidebar shows each Room's newest open threads I joined under it; closed ones show only in the Threads list's Closed tab.

11. **Bot chat modes (2026-12-17):** a Bot is set to `threads` (each new message is its own task, a T3 thread each; the chat reads like a Group with rooms, or ChatGPT's chat list) or `single` (one ongoing conversation in one T3 thread, reset with New conversation). Existing and new Bots start as `threads`, today's behaviour. A switch affects only new messages, since moving history between a thread and the flow would rewrite what people already read.

12. **Bot HTML pages (2026-12-18):** when a Bot's agent calls T3 Code's `html_render`, the connector reads the page from T3's attachments and sends it (`TurnEvent` `Html`, ≤ 512,000 chars); the server posts it as a `bot-html` message (body = source, ref = title). Web shows it as a card with a sandboxed iframe and full screen, like T3; mobile does the same in a locked-down WebView; previews show the title, and Copy text copies the page source.

13. **Select messages, Telegram-style (2026-12-18):** "Select" in a message's menu starts selection in that flow (main flow or one thread); on a phone a tap on a message opens its menu and a long press starts selection (Telegram Android). While selecting, a tap or click toggles a message. On web the pane's header becomes a bar: "N selected", Copy, Forward, Delete, Cancel (Esc too); on a phone the header shows Cancel and "N selected", and Copy, Forward, Delete take the composer's place. A selection belongs to its flow: switching or closing that conversation or thread ends it, and a message deleted or no longer selectable drops out (none left ends it). Copy puts the selected messages on the clipboard oldest first, each as `Name, time:` and its text. Delete shows only when I may delete every selected message (mine, or any as Group owner/admin), asks once, then deletes them one by one, stopping at the first failure; the selection stays until it succeeds. Forward (also in a single message's menu) opens a picker of my Chats (Bot chats too) and Rooms with "Show sender names" (default) or "Hide sender names", then calls `messages.forward` once and opens the target. A copy shows "Forwarded from Name" above its body (on web the name opens their profile). A copy mentions no one (Telegram: forwards don't notify), so it starts no Bot turn by mention; a forward into a Bot chat still reaches that Bot. One forward counts once against the send rate limit, for up to 100 copies. Approvals, steps, HTML pages and Bot replies still being written cannot be selected or forwarded.

14. **Bot guest mode, Telegram-style (2026-12-18):** the owner picks who may @mention a Bot in a chat or room it isn't in: nobody (default), people who share a Group with the owner, or everyone. The Bot answers like in a Group, in a thread under the mention, after it has thought, and sees only the mention and the message it quotes (Telegram's `reference_messages`), so it never reads a conversation it isn't in. It doesn't join the conversation, and the owner still approves its actions from the Inbox. Never in another Bot's chat, never started by a Bot, at most 3 per message. Migration 0022.

15. **Chat folders, pins and mute, Telegram-style (2026-12-20):** folders are named tabs (1–12 characters, an optional emoji) in one row under the search pill, the same on desktop, phone web and Android; "All chats" comes first and isn't a folder. A folder takes chats by type (Contacts, Not in contacts, Groups, Bots) and one by one (≤ 100 each in Included, Excluded and Pinned), can hide read and muted chats, and shows the count of its unread, unmuted chats. At most 10 folders, saved on the server per account and pushed to my other apps (`FoldersChanged`). The search pill's filter stays and narrows the open folder. Pins belong to a tab: ≤ 5 in All chats, ≤ 100 in a folder; pinned chats sit on top in pin order. Mute (1 hour, 8 hours, 1 day, 7 days, Forever) is per chat or whole Group: the row greys its badge and leaves the tab counts, and nothing else changes (messages, @mentions, Inbox, approvals). Settings › Chat folders lists, reorders, creates and suggests folders (Unread, People, Groups, Bots). A Room never shows alone: its Group is the row. Shared folder links and Archive come later; Telegram's channel type and folder tags don't apply. Migration 0030.

16. **Channels, Telegram-style with Nawah's changes (2026-12-20):** a Channel is one-to-many: admins post, people subscribe (public by @handle, private by invite link). Comments are Threads on the Post (no linked discussion group). A Channel can be linked into any number of Groups as a read-only room (all Topics or some), where members read and comment without subscribing. Topics sort Posts; a subscriber follows all or some, and only followed Topics count as unread. Each Channel shows in Chats, in the Feed tab, or both, per subscriber; the Feed streams Posts newest first, one card per run of a channel's Posts (2 shown, then "+ N more" in place). It opens where the reader left off, with new Posts above and a "N new posts" button; feeds are All, each folder with channels, and Saved (Posts a person saved, private to them); per-account Feed settings. Posts are unsigned (the Channel is the author for everyone but admins) or signed. Views count people whose read mark passed a Post. A Bot can be an admin: it posts and answers when @mentioned in Comments. Handles are shared with people and Bots. Migration 0032.
17. **Pinned messages, every chat type (2026-12-20):** "Pin" in a message's menu pins it in its own flow: the main flow and each thread have their own pins (≤ 100 shared, and ≤ 100 of my own "for me only" ones). Who may pin for everyone: either person in a 1:1 Chat; the person, the Bot and the Bot's owner in a Bot chat; `PinMessages` (bit 20, a room flag, not in `@everyone` by default; the migration gives it to every role and overwrite that has `ManageMessages`) in a room. The dialog has one checkbox by chat type: "Notify members" in a room (on by default: each member gets an Inbox item: kind "mention" with `pin` true, so older clients still decode it), "Also pin for Name" in a 1:1 Chat (off pins it for me only, no notice). A pin for everyone posts a "pinned" notice in that flow; unpinning posts nothing. The chat header is three glass capsules over the wallpaper, Telegram macOS-style: who (larger name), the newest pin ("Pinned message 2 of 3", segment marks; a click jumps to it and steps to the next older one; a list icon opens the Pinned side sheet), and the actions. On a phone the pin capsule sits on its own line under the header. The Pinned side sheet (one side sheet at a time, like Members and Threads) lists the flow's pins newest first, jumps on click, unpins with Undo, and has "Unpin all". A pinned message shows a pin mark by its time. Bots get the flow's shared pins as standing context in each turn, and may pin or unpin through the MCP tools `pin_message` / `unpin_message` with the same rights. Approvals, steps, HTML pages, notices, requests and replies still being written can't be pinned; deleting a message unpins it. Pinning Forum Posts to the top of the Posts list comes later. Migration 0033. Wire compatibility: no new live event or Inbox kind; every `Message` carries `pinnedAt`/`pinnedBy` (the shared pin only, defaults null), and a shared pin change republishes the message as `MessageUpserted`; clients refetch the flow's pins when `pinnedAt` disagrees with what they hold. A "for me only" pin publishes nothing.
18. **Link previews, both ways (2026-12-20):** *Outsiders:* a Nawah link shared in WhatsApp, Telegram, Slack or X unfurls. The web app's server (`apps/one/routes/_middleware.ts`) writes Open Graph and Twitter tags into every page's HTML: a public Channel and any invite link (Channel or Group, as `previewInvite` shows them to whoever holds the code) get their name, photo and counts from `GET /api/og`; every other page (Chats, rooms, threads, private Channels by id) gets Nawah's generic card, so nothing private leaks. *Insiders:* WhatsApp/Telegram-style previews. While I type, the composer previews the first https link (`links.preview`, 60 a minute) with an × that sends the message without one (`linkPreview: null`); absent previews the first link (Bots, older clients), and a finished Bot reply previews its first link too. The server fetches the page through the image proxy's rules (https, no private addresses, 3 redirects, 10 s, 1 MB of HTML), keeps its tags a day (an empty page an hour) in `link_previews`, and keeps its og:image as media that any signed-in viewer may open; viewers never contact the site. Sending never waits: a preview not kept yet is fetched in the background and the message is republished (`MessageUpserted`). An edit keeps the preview while its link is still in the text, else moves to the new first link. The author removes a sent preview for everyone (`messages.removeLinkPreview`, Telegram's "Remove preview"), and an edit never brings it back. Forwarding keeps the source's choice. Wire compatibility: `Message.linkPreview` defaults to null. Migration 0035.

## 19. Drift from the stack contract (recorded, not silent)

| Rat Stack says | v0 does | Why |
|---|---|---|
| effect-tsrs strict, tsgo patch, anti-slop and landmines lint rules, lefthook fence | `tsc --noEmit` with `@effect/language-service`, oxlint, oxfmt | Keep day 1 small; the full fence lands as its own day |
| varlock `.env.schema` | `Config` from `effect` with defaults for local dev | same |
| Better Auth cartridge | own email + password auth (§3) | Better Auth's cookie sessions don't fit a cross-origin socket from `t3code://app`; ours is ~150 lines with tests |
| pnpm + Node | Bun | owner decision |
| XState `6` + `@xstate/effect` for the Bot turn and connector session | `bots/turnMachine.ts`, a pure `(machine, event) → (machine, effects)` function with an exhaustive state × event unit test; the Bot entity runs the effects under one lock. The connector session is `ConnectorRegistry`, no machine | The turn is one small table, and a pure function is easier to test than an actor; XState can wrap it later without changing the entity |
| `bot.stream` live event | the streamed reply is a `MessageUpserted` of the same message (contracts have no `bot.stream`) | one path for clients, the message list and the live stream agree |
| `Conversation` entity serializes every write to a conversation (§8.1) | `conversations.markAllDelivered` and a Bot's catch-up run one SQL statement outside the entity | they span many conversations; the `participants` row lock keeps each mark monotonic, and the marks don't depend on `seq` assignment |
| `Always allow` = "command prefix" | the exact request, or a parsed prefix the owner picks (§9.5) | a prefix or first-word rule would let `git commit …` allow `git push --force` |
| `ConnectorOffline` to the client | `Invalid("Your computer is offline")`; `ConnectorOffline` is not in `ApiError` | contracts are frozen for this slice |
| Entity passivation | the Bot entity's `maxIdleTime` is 12 hours instead of `Entity.keepAlive` while a turn waits | an approval can wait; a turn lost anyway becomes `interrupted` |
| Deleting a Bot | removes its bot-chat, its Group memberships and its rows; messages it wrote in rooms stay | no soft delete in v0 |
| `@t3tools/contracts` import | `packages/connector/src/t3/schema.ts` vendors only the T3 schemas the connector calls, decoded leniently | `@t3tools/contracts` is private and not on npm |
| `nawah-connector` from npm | the app prints `bun packages/connector/src/bin.ts connect <url> <code>`, run from a clone of this repo | the CLI is not published to npm yet; `CONNECTOR_ON_NPM` switches to `npx -y nawah-connector@latest` when it is (`docs/13-publish-the-connector.md`) |
