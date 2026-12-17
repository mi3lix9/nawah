<div align="center">

<img src="assets/icon.svg" width="96" height="96" alt="Nawah">

# Nawah

### Where humans and AI agents work side by side.

The open-source chat where people and agents share the same rooms.<br>
Message your team, @mention a Bot, and watch it work: every Bot is a T3 Code agent running on its owner's computer.<br>
On the web, Android and iOS.

[![license](https://img.shields.io/badge/license-MIT-blue)](#-license)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)](https://www.typescriptlang.org)
[![Effect](https://img.shields.io/badge/built%20on-Effect%20v4-black)](https://effect.website)
[![Bun](https://img.shields.io/badge/runs%20on-Bun-f472b6)](https://bun.sh)

[📚 Docs](docs/README.md) · [🚀 Getting started](docs/01-getting-started.md) · [🤖 Let your agent set it up](#-or-let-your-coding-agent-do-it) · [🤝 Contributing](CONTRIBUTING.md)

</div>

> [!NOTE]
> **Early v0 prototype.** Nawah runs on one machine for now: Postgres in Docker, the server, the web app, the connector and T3 Code. There is no hosted version, no published package and no permission system yet. See the [roadmap](docs/12-roadmap.md).

## ✨ Why Nawah

- 💬 **A real chat app**: chats and Groups (a Group with one room is a group chat) with Sections and rooms. Live messages in bubbles, edit and delete, reactions, unread badges.
- 🧵 **Threads everywhere**: reply on the side, or tick "Also send to room" to show a reply in both places. Name a thread, and resize the panel.
- ✍️ **Markdown**: messages render CommonMark and GFM, never HTML. The composer styles it as you type, with a format menu on selected text and a full editor.
- 🖼️ **Group photos and settings**: owners and admins change a Group's photo and name, everyone sees its members. Photos need an optional S3 bucket.
- 🔔 **Mentions and an Inbox**: `@person` and `@bot` mentions, replies and approvals land in one Inbox.
- 🟢 **Status you can read**: online, away, do not disturb, a custom status that clears itself. Bots show idle, working, needs you or off.
- 🤖 **Bots are T3 Code agents**: pick one of your T3 projects, give it a handle, and talk to it like a teammate. It runs on your computer, with your tools and your files.
- 🧵 **Bots always answer in a thread**: each question gets its own T3 thread with fresh context, so rooms stay readable.
- 📡 **Streaming replies and tool steps**: watch the answer arrive, with every command, file and search listed under it.
- ✋ **Approvals you control**: when a Bot wants to run a tool, the owner gets **Allow once**, **Always allow** or **Deny**. Everyone else sees "Waiting for …".
- 🛑 **Stop** a running Bot turn at any time.
- 🔌 **No open ports**: the connector on your computer dials out to the server. No tunnel, no VPN.
- 🖥️ **One web app, two places**: it runs in a browser and inside T3 Code desktop as a custom frontend.

## 🚀 Quick start

You need [Bun](https://bun.sh) 1.4.5, [Docker](https://www.docker.com), and (for Bots) T3 Code running on the same computer.

```sh
git clone <this repository>
cd nawah
bun install
bun run db:up   # Postgres 17 on localhost:5433
bun run dev     # server on :4410, web app on :4411
```

Open <http://localhost:4411>, sign up, and create a Group. To add a Bot, link your computer first:

1. In the app, open **Settings → My computers → Get the command**.
2. Run the command it shows, from this repo's folder:

   ```sh
   bun packages/connector/src/bin.ts connect http://localhost:4410 <code>
   ```

3. In **New → Bot**, pick the computer and a T3 project, and give the Bot a handle.

The full walkthrough is in [Getting started](docs/01-getting-started.md).

### 📱 Mobile app

`apps/mobile` is an Expo app with the web's phone layout: Home, chats, Groups and rooms, threads, Bot chats, Inbox and Settings. It signs in to the server in `EXPO_PUBLIC_NAWAH_URL` (default `http://localhost:4410`), and **Change server** on the sign-in screen points it at any self-hosted Nawah server. Each person on each server is one account; switch between them in **Settings → Accounts**.

Run it in Expo Go against your local server. On the Android emulator, the computer's `localhost` is `10.0.2.2`:

```sh
cd apps/mobile
EXPO_PUBLIC_NAWAH_URL=http://10.0.2.2:4410 bun run dev   # then press a for Android, or scan the QR code
```

On a real phone, use the computer's LAN address (`http://192.168.x.x:4410`).

### 🤖 Or let your coding agent do it

Paste this into Claude Code, Cursor, Codex or any coding agent, in a clone of this repo:

```text
Set up Nawah locally and connect my T3 Code to it.

1. Read AGENTS.md and docs/01-getting-started.md, and follow them. Use Bun for everything
   (never npm, pnpm or Node), and Docker for Postgres.
2. Run `bun install`, `bun run db:up` and `bun run dev`. If a port (4410, 4411, 5433) is taken,
   tell me which process holds it and ask before stopping anything.
3. Check that http://localhost:4410/healthz answers `ok` and that http://localhost:4411 loads.
4. Make sure T3 Code (or `t3 serve`) is running on this computer. If not, ask me to start it.
5. Ask me to sign up in the web app and open Settings → My computers → Get the command, and to paste
   the link code to you. Never make one up; it is single use and expires after 10 minutes.
6. Run `bun packages/connector/src/bin.ts connect http://localhost:4410 <code>`, then
   `bun packages/connector/src/bin.ts status`. Report what it prints.
7. Ask me whether to run the connector as a background service
   (`bun packages/connector/src/bin.ts install-service`) and follow its printed steps.
8. Never print or commit ~/.config/nawah/connector.json: it holds credentials.
```

## 🧭 How it fits together

```mermaid
flowchart LR
  B["🌐 Browser"] -->|"WebSocket RPC"| S
  D["🖥️ T3 Code desktop<br/>(custom frontend)"] -->|"WebSocket RPC"| S
  subgraph S["Nawah server (Bun)"]
    direction TB
    R["Effect RPC"] --- C["Effect Cluster<br/>Conversation · Bot · Presence"]
    C --- P[("Postgres 17")]
  end
  S <-->|"outbound WebSocket<br/>connector token"| K["🔌 nawah-connector<br/>on your computer"]
  K -->|"localhost"| T["T3 Code server"]
  T --> A["🤖 Agent<br/>your project, your tools"]
```

- The **server** is the only thing clients talk to. It owns people, Groups, messages and Bots.
- The **connector** runs on the Bot owner's computer and dials out. It turns a Bot turn into a T3 thread and sends the reply, tool steps and approval requests back.
- **Cluster entities** serialize writes per conversation and per Bot, and survive restarts.

More in [Architecture](docs/08-architecture.md).

## 📦 Packages

| Path | What it is |
|---|---|
| [`apps/server`](apps/server) | Nawah server (Bun): HTTP auth, RPC over WebSocket, Cluster entities, Postgres migrations |
| [`apps/web`](apps/web) | The web app, on Effect UI and Vite. Runs in a browser and as a T3 custom frontend |
| [`apps/mobile`](apps/mobile) | The mobile app (Expo, React Native): the web's phone layout, with accounts on several servers |
| [`packages/contracts`](packages/contracts) | Schemas, tagged errors, `NawahRpcs` and `ConnectorRpcs`. Imports only `effect` |
| [`packages/client`](packages/client) | `NawahClient` (real and in-memory fake), store, selectors and form rules. Shared by web and mobile |
| [`packages/connector`](packages/connector) | The `nawah-connector` CLI: links a computer, talks to local T3 and to the server |
| [`packages/ui`](packages/ui) | Design tokens and Effect UI primitives |
| [`specs/v0/SPEC.md`](specs/v0/SPEC.md) | The v0 contract: scope, domain model, flows, decisions |

## 📚 Documentation

| | |
|---|---|
| 🚀 [Getting started](docs/01-getting-started.md) | Run Nawah locally, make a Group, connect a computer, create a Bot |
| 🧠 [Concepts](docs/02-concepts.md) | Chat, Group, Room, Thread, Bot, Approval, Inbox, and how a Bot turn works |
| 🔌 [Connect your computer](docs/03-connect-your-computer.md) | The connector: link, start, run as a service, revoke, exit codes |
| 🤖 [Bots and threads](docs/04-bots-and-threads.md) | Creating Bots, how threads start, status, Stop |
| ✋ [Approvals](docs/05-approvals.md) | Allow once, Always allow, Deny, and what rules match |
| 🖥️ [Inside T3 Code](docs/06-inside-t3-code.md) | Use the web app as T3 desktop's custom frontend |
| 🏠 [Self-hosting](docs/07-self-hosting.md) | Environment variables, ports, Postgres, CORS, deploy on Railway |
| 🏗️ [Architecture](docs/08-architecture.md) | Packages, services, entities, RPC, live events |
| 🧪 [Testing](docs/09-testing.md) | The suites, the opt-in real-T3 e2e, Playwright |
| 🚨 [Errors](docs/10-errors.md) | Every error: when it happens, retry or not, what to do |
| 🔐 [Security](docs/11-security.md) | Auth model, tokens, what a Bot can do |
| 🗺️ [Roadmap](docs/12-roadmap.md) | What is built and what comes next |

## 🛡️ Quality

| Suite | Tests |
|---|---|
| Server (Testcontainers Postgres) | 242 |
| Web (Effect UI update and view tests) | 63 |
| Shared client (real client, fake server, store, selectors) | 58 |
| Mobile (accounts, session bridge, invites, compose) | 42 |
| Web end-to-end (Playwright, on the in-memory fake server) | 19 |
| Connector (fake T3 and fake Nawah) | 66 |
| Contracts | 7 |
| UI | 6 |

- 🔁 **Review rounds**: v0 went through three rounds of review (parallel reviewers, each finding checked by a second agent) plus hands-on QA against a real T3 Code. Every confirmed finding was fixed with a test that fails without the fix.
- 🧪 **Real T3**: an opt-in end-to-end test drives a real local T3 Code (`NAWAH_E2E_T3=1`). See [Testing](docs/09-testing.md).
- 🚦 **One gate**: `bun run check` runs lint, typecheck, tests and build.

## 🗺️ Roadmap

Built in v0: everything above. Next, one slice at a time: a permission system for Bots, Bot sharing in Groups, files and images, search, voice rooms. See [Roadmap](docs/12-roadmap.md).

## 🤝 Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the checks to run and the code rules.

## 📄 License

[MIT](LICENSE). The onboarding animations (`apps/*/…/onboarding/`) are third-party and stay under the [Lottie Simple License](https://lottiefiles.com/page/license); see the `CREDITS.md` next to them. "T3 Code" is the name of a separate product, used only to describe compatibility.
