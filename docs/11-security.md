# Security

> Messages are not end-to-end encrypted: whoever runs a server can read what is stored on it. Read this page before you open yours to others.

## 🔑 People

| Topic | How it works |
|---|---|
| Passwords | Hashed with argon2id (`Bun.password`). Length 8 to 200 characters |
| Sign-in | A wrong email and a wrong password give the same answer and cost the same time (a dummy hash is verified for unknown emails) |
| Sessions | A random opaque token, stored as a SHA-256 hash. Valid for 30 days (`NAWAH_SESSION_DAYS`). Sign-in clears expired sessions. Sign-out deletes the session and closes its open sockets at once |
| WebSocket tickets | The client trades its session for a **one-use ticket valid 60 seconds** (`POST /api/auth/ws-ticket`) and opens `GET /rpc?ticket=…`. Redeeming is one SQL statement, so exactly one caller wins. A ticket is bound to its session |
| Open sockets | An open socket ends when its session ends (checked every 30 seconds) |
| Sign-up | Open by default. `NAWAH_SIGN_UP` can require a Group invite or close it, and `NAWAH_EMAIL_DOMAINS` lets proven work addresses in. In a workspace, only members of its Group can sign in: removing or banning someone ends their sessions, stops their computers and cancels every open invite. If they were an admin, replace the Group's Connections too: they may have kept an address |
| Email codes | With email set up: six digits, stored hashed, valid 10 minutes, 5 tries. At most 5 an hour per address and 20 per client IP. Asking for a code never tells whether an account exists |
| Password reset | With email set up, an email code sets a new password and signs out every session |

Every RPC except auth needs a session, and every handler checks membership of the conversation, Group or Bot.

## 🖥️ Computers and connector tokens

| Topic | How it works |
|---|---|
| Link code | `XXXX-XXXX-XXXX`, 60 bits, valid 10 minutes, one use, stored as a SHA-256 hash. At most 5 per hour per person |
| Claim | Any wrong, used or expired code answers 401 |
| Connector token | 32 random bytes, stored as a SHA-256 hash, bound to one person and one machine |
| Scope | The token can only call `ConnectorRpcs`, and only for its owner's Bots. A session token cannot call them, and a connector token cannot call `NawahRpcs` |
| Revoke | Marks the token revoked, ends its live session and sets the owner's Bots to `off`. Events from a session that is no longer current are dropped |
| On disk | `~/.config/nawah/connector.json`, mode `0600`, directory `0700`. It holds the connector token and the T3 token. Never share or commit it |
| T3 session | The connector issues its own T3 session with `orchestration:read`, `orchestration:operate` and `providers:manage` (to give the Bots' agents Nawah's tools, and to hide Bots' threads), and revokes it on `forget` or when the computer is removed |

## 🤖 What a Bot can do

A Bot is an agent on its owner's computer. It can do what the owner's T3 project and T3 permissions allow, and that is a lot.

| Control | Rule |
|---|---|
| Who runs it | Only its owner's connector |
| Who can use it | Its owner sets it for each place and can give people and Groups a level: owner, trusted, user, none or blocked. A Group's `UseBots` permission also applies. See [the spec](../specs/permissions/SPEC.md) |
| Tool use | Goes through T3's approval flow. Approvals go only to the owner |
| Server cap | `NAWAH_BOT_MAX_ACCESS` limits the permission mode of every turn, whoever or whatever started it, including Bots made before it was set. It binds what Nawah asks of T3, not what the computer's owner changes in T3. Under a cap, a computer with an older connector runs `approval-required` instead of `auto`, and in a turn at the cap no "Always allow" rule answers |
| Always allow | Matches the exact tool and request text. For the owner's own turns also a listed program with its subcommand, for a single simple command. See [Approvals](05-approvals.md) |
| Replies | Treated as untrusted text. The server never runs anything from them |
| Prompt text | A member's text cannot start a new line in the context sent to T3, so it cannot pose as another speaker. `@path` reads a file in only when the Bot's owner typed it for their own turn |

## 🧱 Other protections

| Protection | Detail |
|---|---|
| Rendering | Message bodies are text with links, never HTML |
| Rate limit | 20 messages per 10 seconds per person per conversation. One Forward counts once, though it may copy up to 100 messages |
| Link previews | The server fetches a linked page (https only, no private, loopback, link-local, CGNAT or metadata address on any redirect hop, 10 s, 1 MB) and keeps its tags and image; viewers' devices never contact the site. 60 previews a minute per person |
| Share cards | `GET /api/og` answers only for a public Channel or a valid invite code, the same facts the app shows anyone holding that link. Every other path is 404 |
| Invite pages | `GET /api/invite` answers without an account: the Group's name, photo and size, and the name of whoever made the link (their photo only if everybody may see it). A dead link says only why it is dead. 120 requests a minute per address |
| Deleted Groups | Closed to everyone at once, Bots and invites too. The owner can bring one back for 30 days; then its messages, files and settings are removed for good |
| Deleted files | Deleting a message, an album item, a Thread, a Room, a Channel or a Bot closes its files at once, unless something else still shows them (a forward, a sticker). The stored bytes go within about an hour. Uploads that were never sent go after 24 hours |
| Deleted accounts | A person deletes their account with their password, in Settings or at `/delete-account`; a session alone isn't enough, and 10 tries in 15 minutes are the limit. They are signed out everywhere at once, and email and @handle are free. What they wrote, their files and their Bots are then erased, and an interrupted erasing goes on at the next start or within the hour. An empty account called "Deleted account" stays as the author of messages others answered. What stays is listed in [`specs/account-deletion`](../specs/account-deletion/SPEC.md) |
| Old Stories | A Story that isn't kept on the profile is erased 30 days after it expires, with its viewers and reactions; a deleted one after about an hour |
| Hidden location | Photos (JPEG, PNG, WebP) and videos (MP4, MOV, 3GP) lose their place, time and camera at upload, without a loss of quality. **What is sent as a File stays byte for byte, with any location in it.** So does HEIC, which is only ever a File, and a photo or video the server can't read |
| Agreement | On a server with [policies](07-self-hosting.md#who-runs-it-policies), sign-up is refused without agreeing to the current version, and so are messages, edits, forwards and Stories of people who haven't. The version and time are stored (`policy_agreements`) |
| Reports | Only the server's owner and trusted people read one, its copies and its files, never one about themselves (the owner reads theirs, without who sent it). A Group's moderators see reported messages of their Group, without who reported them. The reported person hears nothing until something is decided, and never by whom |
| Suspended and banned | A suspended person can only read: every other call, upload, Bot turn and automation is refused. A banned one has no session, and their email can't sign up again: only an HMAC of it is kept (`banned_emails`) |
| CORS | Only `WEB_ORIGINS` and `t3code://app` |
| Pagination | Every list query is paged (up to 100) and scoped to the caller |
| Approval privacy | Command text is only in the owner's approval record. Others see "Waiting for <owner>" |

## ⚠️ Known limits

| Limit | Why it matters |
|---|---|
| No TLS in the server | Put it behind a TLS proxy if it leaves your machine |
| No rate limit on sign-in | Email codes, messages, uploads and searches have limits, but a password guess is only slowed by argon2id |
| A ban holds for one mailbox | Somebody banned can sign up with another address, unless sign-up is by invite |
| Email is optional | Without `RESEND_API_KEY` and `NAWAH_EMAIL_FROM`, addresses are not checked and there is no password reset |
| Bots act with their owner's access | Whoever may use a Bot can ask it for anything its permission mode allows on that computer |
| Single Cluster runner | Not built for several server processes yet |

## 🐞 Reporting a vulnerability

Report it privately: use "Report a vulnerability" on the [repository's Security page](https://github.com/mi3lix9/nawah/security), if it is there, or write to whoever runs the server (the app shows their contact in Settings → Help and about). Please don't open a public issue.

Next: [Roadmap](12-roadmap.md)
