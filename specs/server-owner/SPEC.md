# Server owner settings

What the person who runs a Nawah server can choose, with environment variables read once at start. The main one, `NAWAH_MODE=workspace`, makes the server one company: one Group, its Sections as categories, its Rooms as topics. Owner decisions (2026-12-22): Channels and Stories are off by default in a workspace; removing someone from the company Group closes their way in; environment variables only; the one thing set in the app is the owner's words and links (specs/safety/FILTER-AND-BLOCK.md).

A server that sets nothing behaves exactly as before.

## 1. Settings

A setting of its own wins over the mode's default. A workspace with other Groups: [`workspace-groups`](../workspace-groups/SPEC.md). Empty counts as unset. A wrong value stops the start and names the setting.

| Variable | Values (default first) | Workspace default |
|---|---|---|
| `NAWAH_MODE` | `open`, `workspace` | |
| `NAWAH_HOME_GROUP` | a Group id; needed only when the server already has several | |
| `NAWAH_CREATE_GROUPS` | `everyone`, `admins`, `owner`, `off` | `off` |
| `NAWAH_CHANNELS` | `on`, `off` (Channels and the Feed) | `off` |
| `NAWAH_STORIES` | `on`, `off` | `off` |
| `NAWAH_SIGN_UP` | `open`, `invite`, `closed` | `invite` |
| `NAWAH_SETUP_CODE` | 12 characters or more; unset, the server makes one and logs it | |
| `NAWAH_EMAIL_DOMAINS` | `acme.com,acme.sa`; needs email | |
| `NAWAH_EMAIL_FROM` | the sender address; email also needs `RESEND_API_KEY` | |
| `NAWAH_CREATE_BOTS` | `everyone`, `admins`, `off` | |
| `NAWAH_BOT_MAX_ACCESS` | `full-access`, `auto`, `auto-accept-edits`, `approval-required` | |
| `NAWAH_SUMMARIES` | `on`, `groups`, `off` (specs/bot-summaries/SPEC.md) | |
| `NAWAH_CONNECTIONS` | `on`, `off` | |
| `NAWAH_SERVER_NAME` | text; also the first name of the workspace's Group | |
| `NAWAH_LOGO_URL` | an https image | |
| `NAWAH_ACCENT` | `#rrggbb` | |
| `NAWAH_LANGUAGE` | `system`, `en`, `ar` | |
| `NAWAH_KEEP_MESSAGES_DAYS` | `forever`, or a number of days | |
| `NAWAH_MAX_FILE_MB` | `100`, or 1 to 100 | |
| `NAWAH_SESSION_DAYS` | `30`, or 1 to 365 | |
| `BOT_REGISTRY_URL` | this repository's `registry` branch, an https folder, or `off` | |
| `GITHUB_TOKEN` | a token without scopes | |
| `NAWAH_OPERATOR`, `NAWAH_CONTACT_EMAIL` and more | who runs the server, and what fills in its policies (specs/policies/SPEC.md) | |
| `NAWAH_BAN_SECRET` | keys the hashes of banned emails; unset, one the database keeps (specs/safety/REPORTS.md) | |
| `NAWAH_ADMINS` | `p_…,p_…`: more people who may take templates out of the gallery | |

## 2. How it is built

- `apps/server/src/config/ownerSettings.ts` parses them into `OwnerSettings` (`OwnerSettingsRef`). `rules` is the wire type `ServerRules` (`packages/contracts/src/server.ts`). The last three above are read there too, into `TemplateSettings`.
- `apps/server/src/workspace/Workspace.ts` answers what depends on data: the owner, the workspace's Group, who may come in, who is an admin. Table `server_state` (migration 0043).
- **The server enforces each rule in the service, not the RPC handler**, so MCP tools and Bots obey it too. Refusals are `Forbidden` with words for the person.
- `GET /api/info` carries `rules` and `needsSetup`; `server.mine` says what I may do. Both default to an open server when missing.
- Clients hide what is off: `store.server.rules` and `store.myServer` signed in, `useAuth().info` signed out.

## 3. The owner and setup

- A workspace without a Group, or an open server with a rule that names an owner (`NAWAH_CREATE_GROUPS=owner`, `NAWAH_CREATE_BOTS=admins`) or with `NAWAH_SETUP_CODE` or policies (`NAWAH_OPERATOR`) set, needs an owner: somebody has to answer reports. The setup code, sent with sign-up or sign-in, makes that account the owner, once.
- In a workspace this also makes the Group, in the same transaction: named after `NAWAH_SERVER_NAME` (else "Workspace"), with rooms `announcements` (kind announcements) and `general` (the join room). The setup code works whatever `NAWAH_SIGN_UP` says.
- In a workspace the owner is the Group's owner, also after `groups.transferOwnership`. Admins are the owner and whoever holds `Administrator`.
- Until a workspace is set up, nobody else can sign up or in.

## 4. Who gets in

Sign-up is allowed when one of these holds, checked in this order:

1. a right setup code;
2. a valid Group invite (any rule but `closed`; in a workspace, an invite to its Group). The account and the membership are made in one transaction, and the invite's use counts;
3. an email at an allowed domain with a right email code (any rule but `closed`). In a workspace this also joins the Group, except for the mailbox of someone who was removed or banned (`bob+2@` is `bob@`);
4. `NAWAH_SIGN_UP=open`. With domains set, only those domains, so rule 3 is the way in. In a workspace it joins the Group.

The refusal names a field: `inviteCode`, `emailCode`, `email` or `setupCode`.

**Workspace membership is the way in.** Someone who isn't in the Group can't use the server: sign-in is refused with 403 and "You're not in this workspace. Ask an admin for an invite link.", unless the sign-in carries a valid invite, which joins them. Removing or banning someone deletes their sessions, closes their sockets and stops their computers' connectors and tokens at once; their messages stay, and Bot turns they asked for that still wait don't run. Every invite to the Group stops working, since they may have kept one. A new invite lets a removed person back in; a banned one stays out. In a workspace nobody leaves by themselves: `groups.leave` is refused with "Ask an admin to remove you".

## 5. One Group

- `groups.create` is refused. Other Groups from before are hidden (home, folders, inbox, stories, and `GroupPermissions` answers NotFound for them), never deleted, and return when the mode goes back to `open`.
- Everyone in the workspace sees everyone: the People list is the Group's members, search finds only them, and each counts as a contact of the others for privacy rules. Blocking still works.

## 6. Email codes

`EmailCodes` (`apps/server/src/auth/EmailCodes.ts`): six digits, stored hashed, 10 minutes, 5 tries, a new one replaces the old. At most 5 an hour for one address and 20 an hour for one client IP; over that is silently nothing for the address and 429 for the IP. `POST /api/auth/email-code` always answers 204 so it never tells whether an account exists. `POST /api/auth/reset-password` sets the password, signs out every session, and starts a new one (a workspace's membership rule holds here too).

## 7. Keeping messages

With `NAWAH_KEEP_MESSAGES_DAYS=n` a pruner (a cluster singleton like `ReceiptPruner`) deletes messages older than n days in every conversation, with their files, in small batches. A thread goes as a whole, once its newest message is that old. A reply to someone in a deleted message shows as a reply to a deleted message. Deleting is not undoable.

## 8. The app

- **Workspace, desktop:** one sidebar. The company (logo, name, a menu: Group settings, Invite people), the Sections and Rooms, then Chats (people and Bots), then the tabs Home, Feed (only when Channels are on), People, Settings. No chat list beside it.
- **Workspace, phone:** Home is that same list; a room or chat opens as its own screen.
- **Everywhere:** what a rule turns off is gone from the New menu, tabs, settings and empty states. Bot permission modes above the cap can't be picked.
- **Signed out:** the logo and name; the setup, invite, email code, closed and forgot-password screens follow `ServerInfo`. `?fake=1&workspace` shows a workspace on the demo data.
- The owner's accent and language are only the starting ones; a person's own choice wins.
