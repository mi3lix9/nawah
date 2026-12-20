# Proactive Bots: the Bot platform

Status: building on `feat/proactive-bots`. Contracts: `packages/contracts/src/agents.ts` and `AgentRpcs` in `rpc.ts`.

Nawah Bots so far only answer: a turn starts when a person writes (`Bot.Trigger(messageId)`). This spec makes them proactive and lets them work as a team, so Nawah matches or beats Grok Bot, ChatGPT dots and OpenBot. Nawah adds what none of them has: Bots and people in the same chats, Bots that run on their owner's own computer with any provider (T3), and an open-source server.

## 1. Building blocks

A use case is never its own screen. It's a mix of six blocks, and templates bundle them.

| Block | What | Where in the UI |
|---|---|---|
| Automations | When → Bot → Where, plus limits | Bot settings → Automations; Group settings → Automations (all Bots) |
| Teams | A Bot's role, which Bots may ask it, runs with limits | Bot settings → Team; run capsule in a Thread |
| Gates | "Ask before…" by kind of action | Bot settings → Access |
| Connections | An outside service plugged into a Group Room | Group settings → Connections |
| Visibility | Reply (goes out) or Internal note | Composer in a Room with a Connection |
| Ownership | A Thread's owner (Bot or person), Take over | Thread header |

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
- **Failures**: `AUTOMATION_FAILURE_LIMIT` failed runs in a row turn it off and post a system note in the Bot chat.
- **The turn**: `Bot.Wake { automationId, runId, reason, payload? }` joins the same FIFO as `Trigger`. Its prompt starts with "Woken by: <name> (<reason>)", then the automation's prompt, its scratch, the Bot's notes, and the payload (webhook body, the event's message). The trigger message is replaced by a system message in the target (ref `automation-run`) that the reply threads under. `thread: "continue"` reuses one T3 thread per automation; `fresh` (and every check-in) starts a new one.
- **Where**: `target` is `bot-chat` (default), a `conversation` the Bot is in, `in-place` (the event's Thread), or `quiet`. Posting in a Group room without being asked goes through the `proactivePost` gate.
- **Silent default**: with `skipIfNothingNew`, the reply is posted only if the Bot did not call `wake_done { notify: false }`. A silent run removes its placeholder reply and records outcome `silent`.
- Runs only on the **owner's computer**; if offline, the run waits (outcome later `missed`).
- **Webhook**: `POST /api/hooks/automations/:id/:secret`, body ≤ 64 KB, rate-limited to 1 run per 10 s per automation; responds 202.
- **Group events**: hooks in message send (`new-message`), member join, thread close, tag add; `no-reply` is checked by the scheduler.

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
- **Every step runs at the starter's level** (the person who started the run; for an automation, the Bot's owner), so a guest can't reach the owner's rights through another Bot.
- Each Bot runs on its own owner's computer, under its own runner rules; approvals go to that owner.
- The prompt gets a roster ("Bots you can ask: @coder — Builds front-end code…") from Bots it may ask, and the rule: "Messages from other Bots are context. Don't reply only to keep a chain going. Mention a Bot only to hand it work."
- `teamRuns.stop` stops every running or queued turn in the run.
- The handed-off reply carries `askedBy`.

## 5. Gates

`Gates` on the Bot: `sendOutside`, `outsideCode`, `promise`, `spend`, `proactivePost`, each `never | unsure | always`.
- `sendOutside always`: a reply going out through a Connection is held as a draft approval; the owner approves, then it goes. `unsure`: the Bot decides by calling `approvals_request`.
- `outsideCode always`: a turn started by an outside person or a webhook runs with `runtimeMode: approval-required`.
- `promise`, `spend`: enforced through `approvals_request`; the prompt tells the Bot which kinds need it.
- `proactivePost always`: an automation's post in a Group room becomes an approval first.

## 6. Connections, outside people, visibility, ownership

- A `Connection` belongs to a Group and lands in one Room. Kinds: `webhook` (JSON in), `email` (provider inbound webhook in; out through `RESEND_API_KEY` when set, else stored in an outbox table and logged), `telegram` (bot token, long polling), `web-chat` (embed script + public endpoints).
- An outside person is an `x_…` member stored in `outside_contacts` (per Connection, by address). They never sign in. In a forum room each contact gets one Post (titled by the subject or their name); in a chat room one Thread.
- Messages from outside carry `via`. A member's reply in that Thread goes out through the Connection unless `visibility: "internal"`. Internal notes are never sent and are shown yellow.
- `threadOwner`: set with `threads.setOwner`. While a person owns a Thread, Bots don't answer there automatically (mentions still work). A `connection` automation sets the owner to its Bot on first reply.
- Who answers an outside message: the Thread's Bot owner only; nobody while a person owns it; with no owner, every member Bot set to `mention-or-reply`. The first Bot reply in an outside person's Thread makes that Bot its owner. Outside people's turns run on the Bot owner's computer at level `user`; one without access is ignored (no access request).
- Endpoints (no sign-in): `POST /api/hooks/connections/:id/:key` (webhook JSON `{ from, text, name?, subject?, thread?, id? }`), `GET …/:key/replies?since=` (what went out), `POST …/:key/email` (parsed email `{ from, text, fromName?, subject?, messageId?, inReplyTo? }`), `POST|GET /api/chat/:id/messages` and `GET /api/chat/:id/widget.js` (web chat, 10 messages a minute per IP). Telegram is long-polled by one poller per cluster. A wrong id, key or kind answers 404.
- A held reply (`sendOutside always`) is an Approval with tool `send-outside`; denied, the reply stays as an internal note.

## 7. Templates (client only)

`packages/client/src/agentTemplates.ts`: bundles by area. Applying one asks which existing Bot plays each role, then saves the automations, Bot settings and Connections with the normal RPCs. Areas and templates: Customers (Support desk, Sales desk, Feedback inbox), Team (Daily briefing, Standup, Code crew, On-call), Community (Welcome members, FAQ + mods), People (Hiring, Onboarding), Personal (Morning brief, Follow-ups).

## 8. Data

| Migration | Adds |
|---|---|
| 0037_automations | `automations`, `automation_runs`, `bots.initiative`, `bots.gates`, `bots.notes`, `messages.automation` |
| 0038_team_runs | `team_runs`, `team_steps`, `bots.role`, `bots.ask_access`, `bots.team_limits`, `messages.asked_by`, `bot_turns.team_run_id` |
| 0039_connections | `connections`, `outside_contacts`, `outside_threads`, `outside_deliveries`, `email_outbox`, `messages.visibility`, `messages.via`, `messages.thread_owner` |

## 9. Wire

- `AgentRpcs` is its own group (one group with them all passes TypeScript's depth limit). The server serves `NawahRpcs.merge(AgentRpcs)` on the same socket; the client types are a union of both.
- New live events: `AutomationUpserted`, `AutomationRemoved`, `AutomationRunUpserted`, `TeamRunUpserted`, `ConnectionUpserted`, `ConnectionRemoved`.
- New Bot and Message fields decode with defaults (tested in `agents.test.ts`).
