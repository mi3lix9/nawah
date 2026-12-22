# Permissions

Who can see me, who can use a Bot and on whose computer, and what a Group role allows. It ships as one PR, built in five parts:

| Part | Scope | Migration |
|---|---|---|
| 0 · Engine | Permission flags, the three server services, and the Group checks moved into them with no change in behavior | `0024_group_roles` |
| A · Group roles and rooms | Custom roles in the style of Discord, overwrites on Sections and rooms, private rooms, `@everyone` and role mentions, bans | `0025_room_overwrites` |
| B · Contacts and privacy | A Contacts list, privacy settings in the style of Telegram, blocking | `0026_contacts_privacy` |
| C · Bot access | Who can use a Bot and at what level, requests to the owner, caps on each level, Bot Chats for other people, the Activity tab | `0027_bot_access` |
| D · Bots on people's computers | A Bot's soul and instructions, templates, runners, turns on the asker's own computer | `0028_bot_runners` |

Out of scope: the changes log (audit log), timeouts, letting Trusted people approve steps, phone-number privacy (Nawah has no phone numbers), syncing contacts from the phone, and Bots that are cloned or forked from someone else's Bot.

The contract is `packages/contracts/src/permissions.ts` (flags, privacy, Bot access and runners) together with the new RPCs in `rpc.ts`. Every field this adds to a payload the server sends gets `Schema.withDecodingDefaultKey(...)`, with a test that decodes a payload without it.

## 0 · Engine

- `apps/server/src/permissions/` holds one service per file:
  - `GroupPermissions` answers `forGroup(groupId, memberId)` and `forRoom(roomId, memberId)` with a `PermissionSet`, and `require(scope, memberId, flag)`, which fails with `Forbidden` and names the missing permission.
  - `Privacy` answers `canSee(viewer, target, key)` and `isBlocked(a, b)`, in either direction.
  - `BotAccess` answers `levelOf(botId, personId, where)` and `require(...)`.
  - `BotRunners` picks the computer a turn runs on (part D).
- Every Group check goes through `GroupPermissions`. That covers the 16 `requireRole` calls in `GroupService`, the admin checks in `MessageService.delete` and `ThreadService.requireModerator`, and the owner rule in `removeMember`. Before part A lands, the tests show every RPC answers as it does today.
- **`participants` stays the access table for rooms.** Every message, receipt, event and Inbox query already checks it, so none of them change. `GroupPermissions.syncRoom(roomId)` recomputes a room's participants from `ViewRoom` whenever any of these change: membership, a role's bits, a member's roles, an overwrite, or a ban. It runs in the same transaction as the change.
  - Someone who loses `ViewRoom` is removed the same way `removeMember` removes them from a room, with the same events.
  - Someone who gains it is added with `last_read_seq` at the room's current seq.
- Permission sets travel as arrays of flag names, not as numbers. A client ignores names it doesn't know, so a new flag never breaks an older client. The server stores them as a `bigint` bitfield (`int8`).
- `packages/client` exports `can(set, flag)` and the selectors `myGroupPermissions(groupId)` and `myRoomPermissions(roomId)`. Web, One and mobile hide or disable a control based on these and never decide permissions themselves.

## A · Group roles and rooms

### Roles

- `group_roles`: `id`, `group_id`, `name` (1–32), `color` (a theme accent key or null), `position` (int, unique per Group), `permissions` (int8), `mentionable`, `hoist` (shown as its own block in the member list), `everyone` (bool), `created_at`.
  - Every Group has exactly one `everyone` role, at position 0, named `@everyone`. It can't be renamed, deleted or assigned, because every member already holds it.
- `group_member_roles`: (`group_id`, `member_id`, `role_id`). People and Bots hold roles the same way.
- **The owner** is `groups.owner_id`. The owner has every permission, can't be removed, and sits above every role. Ownership transfer is `groups.transferOwnership` (owner only; the new owner must be a person in the Group).
- **Hierarchy.** A member's top position is the highest position among their roles (0 for `@everyone` only; infinite for the owner). With `ManageRoles` a member can:
  - create roles below their top position;
  - edit, delete, assign or remove only roles strictly below their top position;
  - grant only bits they hold themselves.
  The same comparison applies to `RemoveMembers` and `BanMembers`: the target's top position must be strictly lower than the actor's.
- **Migration `0024_group_roles`.** It creates `@everyone` in every Group with today's member rights (below), and an `Admin` role at position 1 with `Administrator`. Every `admin` row gets the Admin role. `group_members.role` stays, written from now on as:
  - `owner` for the owner;
  - `admin` for a member who holds `Administrator`, or both `ManageRoles` and `ManageRooms`;
  - `member` for everyone else.
  `GroupMember` gains `roleIds` (default `[]`), so older clients keep showing a role.

### Flags

| Flag | Gates (today's rule in brackets) | `@everyone` default |
|---|---|---|
| `Administrator` | everything, including overwrites | – |
| `ManageGroup` | `groups.update`, `groups.setPhoto` (admin) | – |
| `ManageRoles` | `roles.*`, assigning roles, overwrites | – |
| `ManageRooms` | create, rename, move and delete rooms and Sections (admin) | – |
| `CreateInvites` | `groups.createInvite` (member) | ✓ |
| `RemoveMembers` | `groups.removeMember` (admin; only the owner may remove an admin) | – |
| `BanMembers` | `groups.ban` / `groups.unban` | – |
| `ViewRoom` | being a participant of the room | ✓ |
| `SendMessages` | messages in the main flow | ✓ |
| `SendInThreads` | replies in threads | ✓ |
| `CreateThreads` | the first reply under a root | ✓ |
| `ManageThreads` | close, reopen and delete other people's threads (admin) | – |
| `ManageMessages` | delete other people's messages (admin) | – |
| `AttachMedia` | content of kind image, video, file, audio or voice | ✓ |
| `CreatePolls` | content of kind poll and to-do list | ✓ |
| `React` | `messages.react` | ✓ |
| `MentionEveryone` | `@everyone`, `@room` and roles that aren't mentionable | – |
| `UseBots` | a message that starts a Bot turn: a mention, a reply, or a guest summon | ✓ |
| `AddBots` | `groups.addBot` with my own Bot (member) | ✓ |
| `ManageBots` | removing any Bot, giving roles to Bots | – |

Without `SendMessages` the composer is replaced by "You can't send messages in this room". A message without `UseBots` is still sent, but its Bot mentions stay plain text, as when a guest isn't allowed.

### Room overwrites

- `group_overwrites`: (`scope_kind` `section | room`, `scope_id`, `target_kind` `role | member`, `target_id`, `allow` int8, `deny` int8). Only room flags (`ViewRoom` through `UseBots`) may appear in an overwrite.
- **Resolution**, the same as Discord's:
  1. The owner gets everything.
  2. Start from the bits of `@everyone` and every role the member holds. `Administrator` gives everything.
  3. Apply the Section's overwrites, then the room's, each in this order: `@everyone`, then the member's roles together (all denies, then all allows), then the member.
  4. Without `ViewRoom`, every room bit is denied.
- **Private room**: the room settings have a "Private" switch. It writes an `@everyone` deny of `ViewRoom` and an allow for the roles and members picked in the same sheet.
- `groups.get` returns `myPermissions` for the Group and for each room I can see. A room I can't see isn't listed.

### Mentions and bans

- `@everyone` notifies every participant of the room and `@room` notifies those online; both need `MentionEveryone`. `@<role name>` notifies the role's members who are participants; it needs the role to be `mentionable` or the sender to hold `MentionEveryone`. Without the permission the text stays plain. These mentions don't start Bot turns.
- `group_bans` (`group_id`, `member_id`, `by`, `reason`, `created_at`). A ban removes the member and refuses `groups.join` with `Forbidden` "You're banned from this Group".

### RPCs

`roles.list` (any member) · `roles.create` / `roles.update` / `roles.delete` / `roles.move` · `roles.assign` / `roles.unassign` (memberId, roleId) · `overwrites.get` (scope) / `overwrites.set` (scope, target, allow, deny; empty both = remove) · `groups.ban` / `groups.unban` / `groups.bans` · `groups.transferOwnership`. A change pushes `GroupChanged`, and clients fetch `groups.get` again.

### UI

The Group settings tabs are General · Members · **Roles** · Bans · Invites.
- **Roles** is a list sorted by position, dragged to reorder. Opening a role shows its name, color, "Show separately" and "Allow anyone to @mention", the flags grouped as General, Rooms and Bots with a switch each and a one-line description, and its members.
- A member's row has role chips and an "Add role" picker.
- A room's or Section's settings have a **Permissions** tab: targets on the left, and an Allow / Inherit / Deny control for each room flag.

## B · Contacts and privacy

### Contacts

- `contacts`: (`person_id`, `contact_id`, `name` null (my own name for them, as in Telegram), `created_at`). Contacts are one-way: adding someone doesn't notify them and doesn't add me to theirs.
- RPCs: `contacts.list` (paged, by name) · `contacts.add` (personId, name?) · `contacts.remove` · `contacts.rename`.
- `Person.contact` gives, for the viewer, `{ name } | null` (default `null`). Where it's set, the client shows the contact name instead of the display name.
- Profiles have an "Add to contacts" button. Settings → Contacts has a list with search.
- My contacts come first in `people.search`, in the @mention picker and in the Forward picker.

### Privacy settings

`privacy_rules` (`person_id`, `key`, `base` `everybody | contacts | nobody`, `allow` PersonId[], `deny` PersonId[]). A missing row means the default.

| Key | Default | Effect for a viewer who isn't allowed |
|---|---|---|
| `lastSeen` | everybody | `Status.presence` is `offline`, and `Status.lastSeen` is rounded to `recently` (within 3 days), `week`, `month` or `long-ago`. It works both ways: someone who hides from everybody sees only rounded times for everyone else. |
| `photo` | everybody | `accounts.photo` answers `Forbidden`, and `photoUpdatedAt` is sent as `null`, so the initials avatar shows |
| `messages` | everybody | `chats.open` answers `Forbidden` "<name> doesn't accept new Chats". Existing Chats stay open. |
| `groupAdds` | everybody | `groups.create`'s `memberIds` skips them. The creator sees "Couldn't add N people. Send them an invite link." |
| `search` | everybody | `people.search` leaves them out, except for an exact handle match by a contact |
| `forwards` | everybody | `Forwarded from` shows only the name, with no link to the profile |

A rule is resolved in this order: `deny` wins, then `allow`, then `base`. `contacts` means the viewer is in the person's contacts. One exemption, for `photo` only: after `deny`, the owner of a Bot is visible to a viewer whose Bot level for one of the owner's Bots is at least `user`. Every other key follows the rule, and a block still wins.

- `Status` gains `lastSeen: { at: Millis } | { approx: "recently" | "week" | "month" | "long-ago" } | null` (default `null`). The `Presence` entity stores `last_seen_at` when someone goes offline.
- **Presence fan-out per viewer.** `PeopleService.audience` returns viewers grouped by what they may see: `full` or `rounded`. `PresenceChanged` is published once per group, never once per viewer. A test caps the number of queries at 2 for every presence change.
- **Read receipts** (`read_receipts`, a boolean, default on): when it's off, my reads don't show in `messages.readers`, and my read marks don't count towards other people's checks in Chats. In exchange, I don't see other people's reads either: their checks show "delivered" at most. Unread counts don't change.

### Blocking

- `blocks` (`person_id`, `blocked_id`, `created_at`). RPCs: `blocks.list` / `blocks.add` / `blocks.remove`.
- A blocked person can't:
  - open a Chat with me, or send in our existing Chat (`Forbidden`, without saying why);
  - add me to a Group;
  - see my photo or presence (as `nobody`);
  - find me in search;
  - start a turn on my Bots (a level of `blocked`).
- In Groups we share, both of us still see each other's messages. My client folds theirs to "Message from a blocked person" with Show.

### UI

Settings → **Privacy and Security** lists the six keys, each opening a page:
- Everybody / My contacts / Nobody;
- "Always allow" and "Never allow" lists, with a person picker;
- below them, Read receipts, Blocked people and Active sessions (sessions already exist).

## C · Bot access

### Levels

`owner > trusted > user > none`, and `blocked`. A person's level for a Bot comes from the first of these that applies:

1. The owner is `owner`.
2. A block in part B, in either direction between the owner and the person, is `blocked`. It is checked before any grant.
3. A person grant, then the highest Group grant for a Group the person belongs to. A grant applies only where the place's setting isn't owner-only: `member` unless `useAccess` is `owner`, `chat` unless `chatAccess` is `owner`, `guest` unless `guestAccess` is `off`. A `blocked` grant applies in every place.
4. The Bot's default: `user` when **Who can use it** allows the person in this place, otherwise `none`.

`bot_grants`: (`bot_id`, `subject_kind` `person | group`, `subject_id`, `level` `trusted | user | blocked`, `by`, `created_at`).

**Who can use it** sets the default for each place. It replaces nothing yet: `guestAccess` stays its own field.

| Field | Values | Default (today's behavior) |
|---|---|---|
| `Bot.useAccess`: in a conversation the Bot is a member of | `owner` · `granted` (only people with a grant) · `members` | `members` |
| `Bot.guestAccess`: in a chat or room it isn't in | `off` · `contacts` · `groups` · `everyone` | `off` |
| `Bot.chatAccess`: opening a Bot Chat | `owner` · `granted` · `everyone` | `owner` |

`contacts` is new for guest mode: the people in the owner's contacts.

In a Group room, both checks must pass: the room's `UseBots` and the Bot's level.

### Requests

- A person with level `none` who mentions the Bot gets their message sent. A `system` message of kind `bot-request` (`ref` = requestId) appears under it: "Asked <owner> to use @bot", and it changes to "Allowed" or "Declined".
- The owner gets an Inbox item with **Allow once · Always allow · Decline**.
  - Allow once runs that turn.
  - Always allow adds a person grant at `user`, then runs the turn. On a Bot whose use is owner-only it also widens `useAccess` to `granted`, since a grant has no effect there.
  - Decline ends it.
- Requests expire after 24 h. There is at most one open request per (Bot, person). `bot_requests` (`id`, `bot_id`, `person_id`, `conversation_id`, `trigger_message_id`, `state`, `created_at`, `decided_at`).
- RPCs: `bots.requests` (owner) · `bots.answerRequest` (requestId, `once | always | decline`).

### Caps by level

`Bot.levelCaps`: `{ trusted: Cap, user: Cap }`, where `Cap` is `{ runtimeMode, tools: ToolGroup[], turnsPerHour }`. Owner turns are never capped.

| | Default for `trusted` | Default for `user` |
|---|---|---|
| `runtimeMode` | the Bot's own | `approval-required` |
| `tools` | `read`, `send`, `threads`, `content` | `read`, `send` |
| `turnsPerHour` (for each person) | 60 | 10 |

- A turn runs at the lower of the Bot's mode and the cap's mode, in this order: `approval-required < auto-accept-edits < auto < full-access`.
- **Tool groups** split `BOT_ENDPOINTS` in `apps/server/src/mcp/tools.ts`:
  - `read`: `home.list`, `conversations.get`, `messages.list`, `messages.search`, `threads.*` reads, `groups.get`, `groups.members`, `people.search`
  - `send`: `messages.send`, `messages.edit`, `messages.delete` (its own), `messages.react`
  - `threads`: `threads.rename`, `threads.close`, `threads.reopen`
  - `content`: `polls.*`, `todos.mark`, `media_upload`
  - `admin`: `groups.update`, the Section and room endpoints, `groups.createInvite`, `groups.removeMember`

  A tool outside the turn's groups isn't listed in `tools/list`, and a call to it answers "not allowed for this turn". The scope rule for non-owner turns from PR #52 (their own conversation only) stays.
- Going over `turnsPerHour` posts a short reply: "@bot is busy for you. Try again in N min". No turn starts.
- `Bot.paused` (bool): while it's on, only the owner's turns run. Everyone else gets "@bot is paused".

### Bot Chats for other people

`bots.openChat` works for anyone allowed by `chatAccess` with a level of at least `user`. Each person gets their own Bot Chat (`pair_key` is already per person and Bot). The owner isn't a participant in those Chats. Turns there count as that person's turns.

### Activity

`bots.activity(botId, cursor)` (owner only) lists every turn other people started, newest first: who, where, the state, which computer it ran on, when, and how long.
- Where: the conversation's name if the owner is a participant, otherwise "a Chat" or the Group's name.
- A turn on the owner's computer links to its T3 thread.
- A turn on someone else's computer shows only this summary (part D).

### UI

In Bot settings (layout: `specs/bot-platform/SPEC.md` §1), **People** holds:
- The open requests, on top.
- Who can use it and who can message it (`useAccess`, `chatAccess`).
- People and Groups: grants, with a level picker and Remove.
- Caps for each level.

Guest mode (`guestAccess`) and the Pause switch are in **General**. Requests also show in the Inbox. People's turns are in **Activity**.

## D · Bots on people's computers

### The recipe

- `Bot.soul` (Markdown ≤ 20 000 characters: who it is, its tone), `Bot.instructions` (Markdown ≤ 50 000: what it does and how) and `Bot.recipeVersion` (raised on every edit). Bots made before this have `""` and `""`, and run exactly as they do today.
- **Templates**: `BOT_TEMPLATES` in contracts. The options are Assistant, Coder, Reviewer, Writer and Blank, each with `{ id, name, soul, instructions, runtimeMode, chatMode }`. The create flow starts with picking one. It's a copy, so a template that changes later doesn't change the Bot.
- The recipe is delivered with `StartTurn` as `recipe: { version, soul, instructions } | null` (optional key). The connector puts it in place in one of two ways:
  - **In the Bot's own folder** (`~/.nawah/bots/<handle>/`), the connector writes `AGENTS.md` (the soul, then the instructions) and a `CLAUDE.md` that holds `@AGENTS.md`. Every provider T3 runs reads one of them. The folder is registered once with T3's `project.create` (`workspaceRoot`, `createWorkspaceRootIfMissing`) and is written again when the version changes.
  - **In a project the person picked**, the connector never writes files. The recipe goes in front of the first message of each T3 thread, as a "Bot instructions" block.

  > Checked at the pinned T3 v0.1.16: the `project.create` mutation (`ProjectCreatePayload`, `packages/contracts/src/project.ts`) takes `workspaceRoot` and `createWorkspaceRootIfMissing`. The connector's vendored `t3/schema.ts` gains it beside `thread.create`.

### Where it runs

`Bot.runsOn` is one of:
- `owner`: the default, and today's behavior;
- `user-then-owner`: the asker's computer when they've set one up and it's online, otherwise the owner's;
- `user`: only the asker's computer.

A **runner** is one person's setup for one Bot: `bot_runners` (`bot_id`, `person_id`, `connector_id`, `t3_project_id` null (null means the Bot's own folder), `t3_project_name`, `model` null, `runtime_mode`, `created_at`, PK (`bot_id`, `person_id`)).
- RPCs: `bots.myRunner(botId)` · `bots.setRunner(botId, connectorId, projectId?, model?, runtimeMode)` (needs a level of at least `user` and `runsOn` ≠ `owner`; the connector must be mine and support recipes) · `bots.removeRunner(botId)`.
- The UI is a "Run on my computer" card in the Bot's profile and Bot Chat. It lets the person pick a computer, a project (default "The Bot's own folder"), a model and a mode.
- **Model:** the runner's model, else the Bot's model when that computer lists it, else that computer's default. Each turn uses the person's own provider accounts.
- **Mode:** the runner's choice, which defaults to the Bot's mode. Level caps don't apply, because it's the person's own machine. Tool groups still do, because they decide what the Bot can do on Nawah.

### Routing a turn

The trigger's author is the **asker**.
1. The owner's turns run on the owner's computer.
2. If `runsOn` ≠ `owner` and the asker has a runner whose connector is online, the turn runs there. Otherwise, under `user-then-owner` it runs on the owner's computer. Under `user` the turn fails with "Set up @bot on your computer to use it", with a button that opens the runner card.
3. A T3 thread is only reused on the computer it lives on. When a Nawah thread continues on a different computer, the turn starts a new T3 thread with the last 20 messages of that thread as context, the way a room turn does.

`bot_turns` gains `connector_id` and `runner_person_id` (null means the owner).

### Approvals, steps and privacy

- A turn on the asker's computer sends its approval and question cards, Inbox items, steps and to-dos to the asker only. `approvals.answer` checks `bot_turns.runner_person_id` instead of the Bot's owner, and the "Waiting for <name>" line names the asker.
- **Always allow** rules on a runner are stored for that (Bot, person) pair: `bot_rules.person_id`. They never apply to the owner's computer, and the owner's rules never apply to theirs.
- The owner sees these turns in Activity as a summary only.
- `BotStatusChanged` reflects only the owner's computer. A person sees their own runner's state on the Bot's avatar in their own Bot Chat.
- MCP: the connector's bridge already carries the Bot's credentials. The server finds the turn by T3 thread among the turns on **that** connector. That turn acts as the Bot, with the asker's level, tool groups and the scope for non-owner turns.

### Connector

- `connector.hello` gains `capabilities: string[]` (default `[]`). A connector that ships this sends `["bot-recipes"]`. `bots.setRunner` refuses a computer without it: "Update nawah-connector on this computer".
- A runner's computer gets `ListProjects` / `ListModels` through `connectors.projects` / `connectors.models`. Those are already owner-only, and the person owns their own connector.

## Migrations

| | Adds |
|---|---|
| `0024_group_roles` | `group_roles`, `group_member_roles`, `@everyone` and Admin for every Group, `admin` rows moved over |
| `0025_room_overwrites` | `group_overwrites`, `group_bans` |
| `0026_contacts_privacy` | `contacts`, `privacy_rules`, `blocks`, `people.read_receipts`, `people.last_seen_at` |
| `0027_bot_access` | `bot_grants`, `bot_requests`, `bots.use_access`, `bots.chat_access`, `bots.level_caps` (jsonb), `bots.paused`, `contacts` added to the `guest_access` check |
| `0028_bot_runners` | `bots.soul`, `bots.instructions`, `bots.recipe_version`, `bots.runs_on`, `bot_runners`, `bot_turns.connector_id`, `bot_turns.runner_person_id`, `bot_rules.person_id` |

Every list stays paged (limit ≤ 100), and every query is scoped to the caller.

## Clients

Each part ships its UI on web (`apps/web`), One (`apps/one`) and mobile (`apps/mobile`) together, using the same components (see the unified UI rule). The vocabulary is SPEC §2's, plus **Role**, **Contact** and **Runner**, which appears in the UI only as "Run on my computer". In Arabic: دور (Role), جهة اتصال (Contact).

## Tests

Deny tests, on top of §13's:
- **Roles:** a member without the flag, for every flag in the table; a member editing a role at or above their top position, or granting a bit they don't hold; removing or banning a member of an equal or higher role; a banned member using an invite.
- **Private rooms:** a member without `ViewRoom` reading messages, receiving `MessageUpserted`, or getting an Inbox item.
- **Privacy:** presence, photo, search and `chats.open` for each value of `base`, `allow` and `deny`; it works both ways for `lastSeen` and read receipts; every effect of a block.
- **Bot access:** each level for each place; `UseBots` deny together with a granted level; a request answered twice (`Conflict`); going over `turnsPerHour`; a tool outside the turn's groups; a paused Bot.
- **Runners:** a turn routed to the asker's computer; the owner can't answer its approval; rules for each pair; a `user` Bot without a runner; a Nawah thread continued on another computer that gets a new T3 thread; MCP from a runner's computer acting on a conversation outside the asker's scope.

## Owner decisions (2026-12-19)

1. A real Contacts list stands behind "My contacts", not "people I share a Group with".
2. Roles are fully custom, as in Discord, with overwrites on Sections and rooms.
3. Bot access follows agentlab's companions: a list of the people who may use it, sensitive steps waiting for the owner, and requests with Approve and Decline.
4. A Bot is created once and runs on other people's computers when the owner allows it. Its recipe is a soul and instructions, and templates are the starting point.
5. On someone else's computer, that person approves the steps and the owner sees a summary. The model is the person's own, with the Bot's model used when their computer has it.
6. Everything ships in one PR, on all three apps.

## Security review fixes (2026-12-19)

- **Inbox.** `bot-request` and `approval` items are kept for the owner (or decider) even when they aren't in the conversation (a guest summon, someone else's Bot Chat). They carry only the preview; following one doesn't open the conversation.
- **Bot access.** Resolution order is in §C "Levels": blocks first, then grants only where the place isn't owner-only. "Always allow" on a request widens `useAccess` from `owner` to `granted`.
- **Privacy.** The Bot-owner exemption is `photo` only (§B).
- **Roles.** Every role change (`create`, `update`, `delete`, `move`, `assign`) and `syncRoom` takes the Group's row lock before it reads the roles or what the actor holds. `roles.create` is refused for an actor whose top is `@everyone`, unless they are the owner or hold `Administrator`. Changing `@everyone` relabels members in one statement.
- **Members.** Removing a Bot needs `ManageBots` as well as `RemoveMembers`. Editing a message in a room needs `SendMessages` (`SendInThreads` in a thread) there.
- **Bot tools.** An admin tool is offered when the Bot holds the flag it needs (`ManageGroup`, `ManageRooms`, `RemoveMembers`, `BanMembers` or `ManageRoles`), not by its role label. On a turn someone other than the owner started, `roles.assign`, `roles.unassign`, `groups.removeMember`, `groups.ban` and `groups.unban` also need the asker to hold the flag and sit above the member and role, and a Bot's removal needs the asker's `ManageBots`.
- **Failures.** A turn on a person's own computer posts only a generic reason to the room ("Failed: something went wrong.", "Couldn't start this turn: T3 didn't start the turn").
- **Paging.** `bots.grants` is paged at 100 by `afterCreatedAt` and `afterSubjectId`; `bots.requests` and `approvals.pending` page by `before` (the last `createdAt`). All three cursors are optional, so an older client gets the first page.

