# nawah-connector

Links one computer's local [T3 Code](https://t3.codes) to a Nawah server, so Nawah Bots can run turns in T3 projects on that computer. Spec: [`specs/v0/SPEC.md`](../../specs/v0/SPEC.md) §9.

Needs a running T3 Code (desktop app or `t3 serve`), and [Bun](https://bun.sh) to run from this repo. The npm package made by `bun run build:npm` also runs on Node 22 or later; it is [not published yet](../../docs/13-publish-the-connector.md).

## Install and connect

In Nawah: **Settings → My computers → Connect this computer** shows the command. Run it:

```sh
bun packages/connector/src/bin.ts connect https://<nawah-host> <code>
```

`connect` does three things, then starts the connector:

1. Finds T3 (below) and checks it speaks orchestration protocol 2.
2. Issues its own T3 session with `t3 auth session issue --scope orchestration:read --scope orchestration:operate --scope providers:manage --label "Nawah connector"` (`providers:manage` lets it add the Nawah MCP server to T3's settings). You never copy a T3 code. If the `t3` CLI can't do this, run `t3 auth pairing create` and pass the code: `--t3-pairing-code <code>`.
3. Claims the link code (`POST <nawah>/api/connectors/claim`) and saves `{ nawahUrl, connectorToken, t3Url, t3Token, t3SessionId }` to `~/.config/nawah/connector.json` (mode 0600; override with `NAWAH_CONNECTOR_CONFIG`).

The link code is one-time. If the claim fails, the T3 session just issued is revoked again.

## Commands

| Command | What |
|---|---|
| `connect <nawah-url> <code>` | link this computer, then `start` (`--no-start` to only save) |
| `start` | connect to Nawah and serve Bot turns; reconnects with backoff 1 s → 30 s (jittered) |
| `status` | what you're linked to, T3 version, whether T3 accepts the session |
| `install-service` | write `~/.config/systemd/user/nawah-connector.service` (Linux); on macOS print a launchd plist |
| `forget` | take the MCP server out of T3, revoke the T3 session this connector issued and delete the config |
| `mcp` | the stdio MCP server T3 runs for each agent; `start` adds it to T3 (`settings.mcpServers`), never run it by hand |

### Bot threads in T3

On T3 0.1.18 and later the first `start` turns on T3's hiding of tagged threads (`hideTaggedThreads`, with `bot` added to `hiddenThreadTags`), and the threads of Bots with "Hide its threads in T3 Code" on (the default) are tagged `bot`. To see a Bot's threads again, turn its switch off in Nawah (old threads are untagged when the computer is on). T3 0.1.18 has no switch of its own for this: `server.updateSettings` with `hideTaggedThreads: false` shows every tagged thread.

### Run in the background

```sh
bun packages/connector/src/bin.ts install-service
systemctl --user daemon-reload
systemctl --user enable --now nawah-connector
loginctl enable-linger "$USER"      # keep it running after logout
```

The unit, and T3's MCP entry, use the absolute path of Node or Bun and of the connector script. When it runs from the passing folder of `npx` or `bunx`, it copies itself to `nawah-connector.mjs` beside the config and names that copy (`src/stableScript.ts`).

## Revoke

- **In Nawah:** remove the computer under Settings → My computers. The server closes the socket with `ConnectorRevoked`; the connector takes its MCP server out of T3, revokes the T3 session it issued, deletes `connector.json` and exits with code 78. The systemd unit has `RestartPreventExitStatus=78`, so it stays stopped. launchd cannot skip a specific exit code (`KeepAlive` only knows `SuccessfulExit`, `Crashed` and a few more), so on macOS the job keeps retrying every 10 s and failing with "Not linked yet" until you run `launchctl unload ~/Library/LaunchAgents/app.nawah.connector.plist`.
- **T3 side:** `nawah-connector forget`, or T3 → Settings → Sharing & access, or `t3 auth session revoke <id>`.

A T3 session lasts 30 days by default. If `status` says T3 rejected the session, run `connect` again with a new code.

## How T3 is found

First match wins:

1. `T3_URL` env var, e.g. `T3_URL=http://127.0.0.1:3773`.
2. `origin` in `<T3CODE_HOME or ~/.t3>/userdata/server-runtime.json`, which every running `t3` server writes.
3. `http://127.0.0.1:3773`, T3's default port.

The candidate must answer `GET /.well-known/t3/environment`, or `connect` fails with "Start T3 Code or run `t3 serve`". Its `orchestrationProtocolVersion` must be 2; its `serverVersion` is sent to Nawah in `connector.hello`.

## What it calls in T3

Over T3's WebSocket RPC (`ws://<t3>/ws?orchestrationProtocol=2&wsTicket=<ticket>`, JSON serialization), with a ticket from `POST /api/auth/websocket-ticket/rpc` (bearer session). One socket per call; a follower that loses its socket reconnects with backoff, replays from T3's snapshot, and fails the turn only after 8 tries.

`orchestration.subscribeShell` (projects, without the Bots' own folders), `orchestration.dispatchCommand` (`thread.create` with the Bot's `runtimeMode` and model, `thread.model-selection.set`, `thread.runtime-mode.set`, `thread.metadata.update` (a new thread's title), `runtime-request.respond` with a decision or answers, `thread.stop`), `server.getConfig` (models and each provider's permission modes), `orchestration.subscribeThread` (run, message and turn-item events). The schemas are vendored in `src/t3/schema.ts` (the header names the T3 version and source files).

Messages go through T3's MCP tools: `t3 thread send --json <thread> -` (the text on stdin) calls `t3_thread_send` on `POST /mcp`. T3 records them as `createdBy: agent, creationSource: mcp`, so the Bot's agent reads each one as sent through T3's tools by another agent, not typed by its user. The local `t3` CLI is used because only it can open an MCP session that may message threads in every permission mode; a session from `t3 auth session issue --subject mcp-client` reaches only `approval-required` threads. A `titleSeed` becomes a `thread.metadata.update` with `regenerateTitle`. Without a `t3` CLI that has `thread send`, the connector falls back to `message.dispatch` on the socket, which T3 shows as the user's own words.

`server.getSettings` and `server.updateSettings` (once per `start`): adds `mcpServers.nawah_<12 random hex digits>` (the name is kept in the config file; entries of earlier starts are removed), so Bot agents get Nawah's tools (shown as `mcp__nawah__*`: read the chats the Bot is in, post, manage a Group when the Bot is admin). The tools live on the Nawah server (`POST /api/mcp`, SPEC §9.6); `mcp` only forwards each message with the agent's `T3CODE_THREAD_ID`. A link made before this lacks the scope: run `connect` again.

A new thread's model is the project's default, else the model of the newest thread in that project, else of any thread. A brand-new T3 project with no thread and no default can't be used until you start one thread in it.

## T3 versions

| T3 | Status |
|---|---|
| 0.1.16 | tested (unit tests against a fake, e2e against the real server) |
| other 0.x with protocol 2 | allowed, `connect` says "not a version this connector was tested with" |
| protocol ≠ 2 | refused |

## Tests

```sh
bun run typecheck && bun run test              # fake T3 and fake Nawah servers
NAWAH_E2E_T3=1 bun run test test/e2e.t3.test.ts  # real local T3
```

The e2e uses the scratch project `~/work/nawah-e2e/project`, titles every thread `Nawah e2e …`, archives them, and revokes the session it issued. It only accepts an approval that names a path inside that directory.

`test/npm.test.ts` packs the npm package and connects a computer with it, through `npx` and with Bun; it is skipped without Node and npm. On Windows the `t3` CLI is npm's `t3.cmd` (`src/t3/t3Cli.ts`), which only unit tests cover.
