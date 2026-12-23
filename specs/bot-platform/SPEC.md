# Proactive Bots: the Bot platform

Status: building on `feat/proactive-bots`. Contracts: `packages/contracts/src/agents.ts` and `AgentRpcs` in `rpc.ts`.

Nawah Bots so far only answer: a turn starts when a person writes (`Bot.Trigger(messageId)`). This spec makes them proactive and lets them work as a team, so Nawah matches or beats Grok Bot, ChatGPT dots and OpenBot. Nawah adds what none of them has: Bots and people in the same chats, Bots that run on their owner's own computer with any provider (T3), and an open-source server.

## 1. Building blocks

A use case is never its own screen. It's a mix of six blocks, and templates bundle them.

| Block | What | Where in the UI |
|---|---|---|
| Automations (in the app: **Automatic tasks**) | When → Bot → Where, plus limits | Bot settings → Automatic tasks; Group settings → Automatic tasks (all Bots) |
| Teams | A Bot's role, which Bots may ask it, runs with limits | Bot settings → Working with Bots; run capsule in a Thread |
| Gates | What the Bot asks before, by kind of action | Bot settings → Permissions |
| Connections | An outside service plugged into a Group Room | Group settings → Connections |
| Visibility | Reply (goes out) or Internal note | Composer in a Room with a Connection |
| Ownership | A Thread's owner (Bot or person), Take over | Thread header |

### Bot settings

One pop-up of a fixed size (760×680, less on a small window): a side list beside the open section. On a phone the list is the first screen and each section is a page; Back (Android's too) goes one page back, then closes. `Sheet` `BotSettings { tab, task, move, groupId, memory }` opens any section, task or Group directly. What a Bot's kind has no room for (`specs/bot-model/SPEC.md` §2) isn't shown, and the page says why in a line.

| Group | Section | Holds |
|---|---|---|
| Bot | General | "Who is this Bot for?" (the kind; another one lists what it takes away and asks once), the computer and project it runs on with Move, "Share as template", photo, name, Threads / One chat, Guest mode (Off, or On and who may call it), working or paused, when it replies in Groups, model, Delete (asks first) |
| Bot | Instructions | `soul` ("Its personality"), `instructions` ("What it should do"), the recipe version |
| Bot | Memory | the Bot's notes as items, or as one text; for a Bot of one Group, its notes there |
| Work | Automatic tasks | the automations, "New task" with its starting points, the editor, `initiative` |
| Work | Working with Bots | `askAccess`, `role`, the roster, `teamLimits` |
| Work | Activity | running, upcoming, and past runs and people's turns in one list; team runs |
| Control | People | open requests, `useAccess`, grants, `chatAccess`, what each level may do |
| Control | Permissions | "When I ask" (`runtimeMode`, only modes that can run), "When others ask" (`levelCaps.user` and each Group that differs), gates at the level that holds in this mode, always-allowed rules |
| Control | In each Group | one line for each Group, "Same as Bot" or what is custom; then one Group: both modes, who may use it, when it replies, extra instructions, its memory there. Not for "Just me"; a Bot of one Group opens its Group at once |

- **Saving**: every change saves at once and the header says "Saving…", "Saved" or "Not saved". A text field saves when it is left, or when its section or the pop-up closes; what couldn't be saved stays typed. One Bot's saves go one after the other, each on the Bot the server last answered with (`packages/client/src/botSaver.ts`), since each answer is the whole Bot and an older server takes only whole ones. Only a task's editor has buttons.
- **Memory** stays one Markdown string (`agents.notes`). `packages/client/src/botMemory.ts` reads simple lines and list items out of it and changes one in place; everything else stays byte for byte. A save reads the newest notes first and makes only its own change to them; when the item is gone, or the text was edited as a whole meanwhile, the app says so and keeps what was typed.
- **Initiative** is two switches: "Runs automatic tasks" (`off` when off) and "Adds its own follow-ups" (`full`, else `schedules`). A check-in ("Watch something") needs `full` like the Bot's own follow-ups: starting one offers to turn it on, and a task the level would skip says so in the list (`taskBlock`, the client's copy of the server's `skipReason`).

## 2. Parity

| Feature | Grok Bot | ChatGPT dots | OpenBot | Nawah |
|---|---|---|---|---|
| Scheduled routines | ✓ | ✓ | ✓ | `weekly`, `interval`, `once` automations |
| Agent wakes itself later | – | ✓ | ✓ | `automations_create` MCP tool (`once`) |
| Periodic check-in, silent default | ✓ primary Bot | proactive research | follow-ups | `check-in` trigger + `wake_done { notify:false }` + scratch |
| Event triggers | new mail / PR | – | webhooks | Group events + webhook URL + Connections |
| Skip the model when nothing changed | – | – | check script | `skipIfNothingNew`, empty-scratch skip, active hours, back-off |
| Several named agents, handoffs | ✓ 2–6 per chat | one dot + workers | ✓ | Bot-to-Bot @mentions in team runs, roster from roles |
| Loop limits | – | – | – | steps, Bots per message, ping-pong, Stop all |
| Allow / ask / block rules | ask-first (soft) | Custom Rules | consent modes | Gates by kind of action, enforced by the server |
| Drafts before sending outside | ✓ | ✓ | – | `sendOutside` gate |
| Memory / notes | per Bot | dot notes | channel memories | Bot notes (`notes_*`) + per-automation scratch |
| Activity area | log | Activity | tasks | `agents.activity`: running, upcoming, recent, team runs |
| Email / chat apps | email, X, Slack | email, Slack, Teams, SMS | WhatsApp, Slack | Connections: webhook, email, Telegram, web chat |
| Humans + Bots in one chat | Slack only | Slack | channels | native: Groups, Rooms, Threads |
| Runs on your own computer, any model | – | opt-in | ✓ | ✓ (T3 connector) |
| Templates | – | – | – | gallery by area |

## 3. Automations

- `Automation` (contracts) belongs to one Bot. The owner makes it, or the Bot makes one for itself through MCP (`createdBy: "bot"`, at most `MAX_BOT_MADE_AUTOMATIONS`, only with initiative `full`).
- Triggers: `once`, `weekly`, `interval`, `check-in`, `event`, `webhook`, `connection`. Repeats are at least `MIN_INTERVAL_MINUTES` apart.
- **Scheduler**: `AutomationScheduler`, one per cluster, wakes every 15 s and claims due rows (`next_at <= now`, `FOR UPDATE SKIP LOCKED`). It sends `Bot.Wake` to the Bot entity and computes the next `next_at`. Missed ticks while the server or computer was down fold into **one** run marked `missed`.
- **Skips** (outcome `skipped`, no turn): outside `activeHours`, the Bot is paused, initiative `off` (or `schedules` for a check-in or a Bot-made one), or the automation's previous run hasn't ended.
- **Back-off** for check-ins: after 3 silent runs in a row the interval doubles, up to 4×. A posted run resets it.
- **Failures**: `AUTOMATION_FAILURE_LIMIT` failed runs in a row turn it off and post a system note in the Bot chat. A run interrupted by a server restart or a lost computer ends `skipped` and doesn't count. A queued run handed back to the scheduler on restart keeps the anchor it already posted.
- **Retention**: the scheduler prunes ended runs older than 30 days, keeping each automation's last 50 (`KEEP_RUNS`), at most once an hour.
- **Level**: a wake whose payload someone but the owner wrote (`event`, `webhook`, `connection`, `no-reply`) runs at level `user`: scoped like a member's turn to where it runs (the event's conversation and Group, or the Bot chat; a `connection` run to the outside person's Thread, see §6), without `notes_write`, `automations_create` or `automations_cancel`, and always `approval-required` for code whatever `outsideCode` says. Schedules, check-ins, follow-ups and the owner's "Run now" keep owner level.
- **The turn**: `Bot.Wake { automationId, runId, reason, payload? }` joins the same FIFO as `Trigger`. Its prompt starts with "Woken by: <name> (<reason>)", then the automation's prompt, its scratch, the Bot's notes, and the payload (webhook body, the event's message). The trigger message is replaced by a system message in the target (ref `automation-run`) that the reply threads under. `thread: "continue"` reuses one T3 thread per automation; `fresh` (and every check-in) starts a new one.
- **In the chat**: a run's line opens its Thread, and what the Bot posted is read right under it, with the Thread's summary (`runPost`). While its Approval is open the chat says so: its owner is led to the card, everyone else sees only whom the Bot waits for. Quiet runs stay a faint line. Activity says "Waits for you" and leads there too. The few lines the server stores in English are translated when shown (`packages/client/src/serverWords.ts`), never in the database.
- **Where**: `target` is `bot-chat` (default), a `conversation` the Bot is in, `in-place` (the event's Thread), or `quiet`. Posting in a Group room without being asked goes through the `proactivePost` gate.
- **Silent default**: with `skipIfNothingNew`, the reply is posted only if the Bot did not call `wake_done { notify: false }`. A silent run removes its placeholder reply and records outcome `silent`.
- Runs only on the **owner's computer**; if offline, the run waits (outcome later `missed`).
- **Webhook**: `POST /api/hooks/automations/:id/:secret`, body ≤ 64 KB, rate-limited to 1 run per 10 s per automation; responds 202.
- **Group events**: hooks in message send (`new-message`), member join, thread close, tag add; `no-reply` is checked by the scheduler. The Bot's owner must be a Group member who can view the watched room (ViewRoom), or every room for `roomId: null`, when saving; at each event, events from a room the owner can no longer view are dropped.
- **Webhook URL**: the id and secret are checked before the body is read; the body is read as a stream and given up past 64 KB.

### MCP tools (Bot side)

| Tool | Does |
|---|---|
| `automations_list` | the Bot's automations |
| `automations_create` | a `once` follow-up or a repeat, target `bot-chat` or the current conversation |
| `automations_cancel` | only ones it made |
| `wake_done { notify, summary?, scratch? }` | ends an automation turn: quiet or not, rewrites its scratch |
| `notes_read` / `notes_write` | the Bot's long-term notes (`MAX_NOTES_LENGTH`) |
| `bots_roster` | Bots it may ask, with roles |
| `approvals_request { kind, summary }` | asks the owner before a promise or a purchase; returns once decided (≤ 10 min, then "pending" and a wake when decided) |

## 4. Teams

- A `bot-reply` that @mentions another Bot wakes it when: that Bot is a member of the conversation, its `askAccess` lets the author Bot ask (`mine`: same owner; `group`: they share a Group), and the run's limits hold. A Bot never wakes itself.
- A **team run** (`TeamRun`) starts at the first Bot handoff in a Thread and records each step. A person's message in the Thread ends the run; a new handoff after that starts a new one.
- Limits come from the **first Bot's** `teamLimits`: `steps` per run, `botsPerMessage`, `pingPong` per pair. Past a limit the run is `limit` and a system message offers Continue (`teamRuns.continue`, starter only).
- **Every step runs at the lower of the run's level and the starter's own level with that Bot** (the starter is the person who started the run; for an automation, the Bot's owner): a `user` starter stays `user` even at a Bot they own, so nobody reaches owner level through another Bot.
- Each Bot runs on its own owner's computer; approvals go to that owner.
- The prompt gets a roster ("Bots you can ask: @coder — Builds front-end code…") from Bots it may ask, and the rule: "Messages from other Bots are context. Don't reply only to keep a chain going. Mention a Bot only to hand it work."
- `teamRuns.stop` stops every running or queued turn in the run.
- The handed-off reply carries `askedBy`.

## 5. Gates

`Gates` on the Bot: `sendOutside`, `outsideCode`, `promise`, `spend`, `proactivePost`, each `never | unsure | always`.
- `sendOutside always`: a reply going out through a Connection is held as a draft approval; the owner approves, then it goes. `unsure`: the Bot decides by calling `approvals_request`.
- `outsideCode always`: a turn started by an outside person runs with `runtimeMode: approval-required`. A wake with someone else's payload (§3 Level) is always `approval-required`.
- `promise`, `spend`: enforced through `approvals_request`; the prompt tells the Bot which kinds need it. They follow the permission mode until the owner sets one by hand (`specs/bot-model/SPEC.md` §1).
- `proactivePost always`: an automation's post in a Group room becomes an approval first.

## 6. Connections, outside people, visibility, ownership

- A `Connection` belongs to a Group and lands in one Room. Kinds: `webhook` (JSON in), `email` (provider inbound webhook in; out through `RESEND_API_KEY` when set, else stored in an outbox table and logged), `telegram` (bot token, long polling), `web-chat` (embed script + public endpoints).
- An outside person is an `x_…` member stored in `outside_contacts` (per Connection, by address). They never sign in. In a forum room each contact gets one Post (titled by the subject or their name); in a chat room one Thread.
- Messages from outside carry `via`. A member's reply in that Thread goes out through the Connection unless `visibility: "internal"`. Internal notes are never sent and are shown yellow. A Bot's reply to an internal note is internal too.
- A Bot's reply goes out only when it answers the outside person's own message, or when the Bot owns the Thread and wasn't answering an internal note; never in a Thread a person owns. A member's mention in a Thread nobody owns doesn't make the Bot its owner.
- **Outside turns** (the asker or the trigger is an outside person, or a `connection` automation woke the Bot): every MCP tool is held to the Thread's root (other conversations, Threads and messages are refused), no Group, admin or conversation-wide tool (`messages_list`, `messages_search`, `threads_inConversation`, `home_list`) is offered, and internal notes are left out of tool answers and of the prompt's context and pins.
- `threadOwner`: set with `threads.setOwner`: any member who may send in threads, in an outside person's Thread; elsewhere only a room admin (ManageMessages or ManageGroup), or the current owner letting it go. While a person owns a Thread, Bots don't answer there automatically (mentions still work). A `connection` automation sets the owner to its Bot on first reply.
- Who answers an outside message: the Thread's Bot owner only; nobody while a person owns it; with no owner, every member Bot set to `mention-or-reply`. The first Bot reply in an outside person's Thread makes that Bot its owner. Outside people's turns run on the Bot owner's computer at level `user`; one without access is ignored (no access request).
- Endpoints (no sign-in): `POST /api/hooks/connections/:id/:key` (webhook JSON `{ from, text, name?, subject?, thread?, id? }`), `GET …/:key/replies?since=` (what went out), `POST …/:key/email` (parsed email `{ from, text, fromName?, subject?, messageId?, inReplyTo? }`), `POST|GET /api/chat/:id/messages` and `GET /api/chat/:id/widget.js` (web chat, 10 messages a minute per IP; the IP comes from `x-forwarded-for` only with `TRUST_PROXY`). Visitor tokens are issued by the server, HMAC-signed with `WEB_CHAT_SECRET` (when unset, a key made at the first visitor and kept in the database, `server_state.web_chat_secret`) for that web chat; any other token answers 401. Every Connection, whatever its kind, takes at most `messagesPerMinute` messages a minute and `newContactsPerHour` new contacts an hour (429). Keys are checked before bodies are read; bodies are read with a streaming cap. Reply polling (`replies?since=`, the web chat's `since`) is inclusive, so a reply in the same millisecond is never lost: dedupe by id. An inbound email's `From` must be one plain address. `connections.rotateKey` gives a webhook or email Connection a new address; the old one answers 404. Telegram is long-polled by one poller per cluster. A wrong id, key or kind answers 404.
- A held reply (`sendOutside always`) is an Approval with tool `send-outside`; denied, the reply stays as an internal note.

## 7. Templates (client only)

`packages/client/src/agentTemplates.ts`: bundles by area. Applying one asks which existing Bot plays each role, then saves the automations, Bot settings and Connections with the normal RPCs. Areas and templates: Customers (Support desk, Sales desk, Feedback inbox), Team (Daily briefing, Standup, Code crew, On-call), Community (Welcome members, FAQ + mods), People (Hiring, Onboarding), Personal (Morning brief, Follow-ups).

## 8. Data

| Migration | Adds |
|---|---|
| 0037_automations | `automations`, `automation_runs`, `bots.initiative`, `bots.gates`, `bots.notes`, `messages.automation` |
| 0038_team_runs | `team_runs`, `team_steps`, `bots.role`, `bots.ask_access`, `bots.team_limits`, `messages.asked_by`, `bot_turns.team_run_id` |
| 0039_connections | `connections`, `outside_contacts`, `outside_threads`, `outside_deliveries`, `email_outbox`, `messages.visibility`, `messages.via`, `messages.thread_owner` |
| 0040_bot_platform_fixes | `outside_threads` keyed by contact too (a key never reaches another contact's Thread; a key whose Thread is gone names the new one), `automation_runs_waiting` index for the dispatch claim |

## 9. Wire

- `AgentRpcs` is its own group (one group with them all passes TypeScript's depth limit). The server serves `NawahRpcs.merge(AgentRpcs)` on the same socket; the client types are a union of both.
- New live events: `AutomationUpserted`, `AutomationRemoved`, `AutomationRunUpserted`, `TeamRunUpserted`, `ConnectionUpserted`, `ConnectionRemoved`.
- New Bot and Message fields decode with defaults (tested in `agents.test.ts`).
