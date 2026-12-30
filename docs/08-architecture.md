# Architecture

## 🧱 Packages

```mermaid
flowchart TB
  contracts["packages/contracts<br/>schemas · errors · NawahRpcs · ConnectorRpcs"]
  server["apps/server<br/>Bun · Postgres · Cluster"]
  one["apps/one<br/>One 3 · web · Android · iOS"]
  client["packages/client<br/>NawahClient · store · fake"]
  connector["packages/connector<br/>nawah-connector CLI"]
  ui["packages/ui<br/>tokens · themes · i18n"]
  server --> contracts
  client --> contracts
  one --> client
  connector --> contracts
  one --> ui
```

The rule: shared code lives only in `packages/contracts`, `packages/client` and `packages/ui`; apps and the connector import those, **never each other**. `contracts` imports only `effect`. Only the connector speaks T3's protocol, through schemas it vendors in `packages/connector/src/t3/schema.ts` (T3's own contracts package is private).

## 🖥️ Server (`apps/server/src/<domain>/`)

One service per file, `Context.Service` with a static `layer`, and a test beside it.

| Folder | Service | Job |
|---|---|---|
| `auth/` | `AuthService`, routes, `CurrentPerson` | Sign up and in, sessions, one-use WebSocket tickets |
| `people/` | `PeopleService` | Profiles, status, search |
| `groups/` | `GroupService`, `GroupPeople`, `GroupInvites`, `GroupDeletion`, `PhotoStore` | Groups, photos (S3, optional), Sections, rooms, members, invites, deleting a Group and bringing it back |
| `conversations/` | `ConversationService`, `Conversation` entity | Chats, room conversations; serializes writes |
| `accounts/` | `AccountDeletion` | Deleting an account: who must hand over what, the transaction that ends it, the job that erases the rest |
| `messages/` | `MessageService`, `MessageHooks` | Send, edit, delete, react, threads, mentions, rate limit |
| `inbox/` | `InboxService` | Mentions, replies, approvals, invites |
| `presence/` | `Presence` entity | Online, away, DND, custom status |
| `bots/` | `BotService`, `Bot` entity, `ApprovalService`, `turnMachine` | Bots, turns, approvals, rules |
| `connectors/` | `ConnectorService`, `ConnectorRegistry` | Link codes, tokens, the connector socket |
| `events/` | `LiveEvents` | Per-person event fan-out |
| `rpc/` | handlers, `RpcRoute` | Binds contracts to services |
| `db/` | `Db`, `migrations/` | Postgres client and migrations |
| `media/` | `MediaService`, `MediaStore` | Uploads: in the S3 bucket, or a local directory without one |
| `policies/` | `Policies`, routes | Who runs the server, its policy pages, and who agreed to them |
| `reports/` | `ReportService`, `Decisions`, `ItemVisibility`, `ReportTeller` | Reports and their copies, what is decided about them, hiding items, telling people ([spec](../specs/safety/REPORTS.md)) |
| `config/` | `ServerConfig` | Environment variables |

## 🎭 Cluster entities

Effect Cluster runs as a single runner. Runners and shard locks are stored in Postgres. Entity messages are not: no entity request is marked `ClusterSchema.Persisted`, so what an entity was handling when the server crashed is lost, and the caller sees an error and tries again. What the entities write (messages, turns, approvals) is in the app's own tables.

| Entity | Key | Does |
|---|---|---|
| `Conversation` | conversation id | Assigns a gapless `seq`, writes the row, parses mentions, updates thread counters, publishes events and Inbox items, then notifies Bots |
| `Bot` | bot id | Holds the turn queue, runs one turn at a time, talks to the connector, decides approvals. Idle for 12 hours before it passivates |
| `Presence` | person id | Heartbeats, status; publishes only real changes |

One singleton, `ReceiptPruner`, runs about hourly and deletes read-receipt times older than 48 hours (`receipt_log`), 10,000 rows per statement.

Another, `GroupPurger`, runs about hourly and removes Groups that their owner deleted 30 days ago or longer. Until then a deleted Group's members and participants are parked in `parked_rows`, so nothing that asks who is in it lets anyone in.

`AccountEraser` finishes what deleting an account left to erase, at every start and about hourly. The deletion itself starts the same work at once (`accounts/eraseAccount.ts`); every step can run again.

`ReportKeeper` runs about hourly: it reminds of a report that is open for 20 hours, and removes closed ones after 90 days with their files. Who is suspended or banned is asked in `Workspace` (`isMember`, `mayAct`), and the socket refuses a suspended person every call that isn't in `READING` (contracts).

The Bot turn is a pure function in `bots/turnMachine.ts` (state × event → next state + effects). The entity runs the effects. States: `queued → starting → running ⇄ awaiting-approval → completed | failed | stopped | interrupted`.

## 🔌 RPC groups

| Group | Served on | Callers | Examples |
|---|---|---|---|
| `NawahRpcs` | `GET /rpc` | web app | `me.get`, `home.list`, `groups.create`, `messages.send`, `bots.create`, `approvals.decide`, `events.subscribe`; receipts: `conversations.markDelivered`, `conversations.markAllDelivered`, `messages.receipts` |
| `ConnectorRpcs` | `GET /connector` | `nawah-connector` | `connector.hello`, `connector.commands` (stream), `connector.result`, `connector.turnEvent` |

Authentication is plain HTTP (`/api/auth/*`), not RPC. The source of truth for every method is `packages/contracts/src/rpc.ts` and `connector.ts`.

### Connector commands and events

| Direction | Message | Meaning |
|---|---|---|
| server → connector | `ListProjects`, `StartTurn`, `Respond`, `Stop` | Each has a `commandId`; the connector answers each once with `connector.result` |
| connector → server | `Text` | The **full** reply so far, not a delta, so a lost event costs nothing |
| | `Step` | One tool step, sent once |
| | `ApprovalRequested` | A T3 permission request: tool, summary, detail |
| | `Completed`, `Failed`, `Stopped` | How the turn ended |

The server waits for a command result: 15 s for `ListProjects`, 60 s for `StartTurn`, 20 s for `Respond` and `Stop`.

## 📡 Live events

A client opens one `events.subscribe` stream. The server sends only events for conversations, Groups, Bots and Inbox items that person can see.

| Event | When |
|---|---|
| `MessageUpserted` | A message is created, edited, deleted, reacted to, streamed into, or its thread counters change |
| `Read` | A read marker moves (to my other sessions) |
| `ReceiptChanged` | A member's delivered or read mark moved forward past messages I wrote |
| `HomeRowUpserted`, `HomeRowRemoved` | A chat or Group appears, changes or goes |
| `GroupChanged`, `MemberChanged` | Group structure or membership changes |
| `PresenceChanged`, `Typing` | Status and typing |
| `BotStatusChanged`, `BotStep` | Bot state and tool steps |
| `ApprovalUpserted` | An approval is created or decided (owner only) |
| `InboxCreated` | A new Inbox item |

There is no replay. After a reconnect the client loads `home.list` and `messages.list` again.

## 🗄️ Storage

Postgres schema, one migration per change, in `apps/server/src/db/migrations/`. Every list query is paged (limit up to 100) and scoped to the caller's membership.

## 🖼️ App (`apps/one`)

One React codebase on [One 3](https://onestack.dev): the web build (also an installable PWA and T3's custom frontend) and the Android and iOS apps. File routes in `routes/` stay thin and import screens from `src/features/<feature>/`. Overlays go through the wrappers in `src/ui/`. `*.web.tsx` files hold browser-only code, `*.native.tsx` / `*.android.tsx` native-only code. `src/session/` runs one `NawahClient` and gives screens its store (`useSessionState`, `useSession().call`). The client is in `packages/client`: `NawahClient` (`layerReal(url, tokens)`, with token storage injected per platform), the store and live-event reducer, selectors and form rules. A fake in-memory backend (`packages/client/src/fake/`, `?fake=1`) runs the app without a server.

Next: [Testing](09-testing.md)
