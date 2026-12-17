# Testing

Tests use `@effect/vitest` (`it.effect`, `it.layer`) on vitest 5. Tests never call `Effect.run*`.

## 🚦 The gate

```sh
bun run check     # lint, then typecheck, test and build through Turborepo
```

Run it before you call a change done. Parts:

| Command | What it checks |
|---|---|
| `bun run lint` | `oxlint .` and `oxfmt --check .` (Markdown and `specs/` are not formatted by oxfmt) |
| `bun run fix` | `oxlint --fix .` and `oxfmt .` |
| `bun run typecheck` | `tsc` in every package |
| `bun run test` | Every package's tests |
| `bun run build` | Every package's build |

## 🧪 The suites

| Package | Tests | What they cover | Needs |
|---|---|---|---|
| `apps/server` | 242 | Services against real Postgres: messages, threads, mentions, inbox, groups, invites, presence, auth, the Bot entity with a fake connector, connector claim and revoke, and the deny cases | Docker (Testcontainers) |
| `apps/web` | 63 | Effect UI `update` functions and views as pure tests | Nothing |
| `packages/client` | 58 | The real client (sessions, tokens per account), the fake backend, live-event reducer, selectors, form rules, server check | Nothing |
| `apps/mobile` | 42 | Accounts (default server, change server, labels, sign-out, parallel writes), the session bridge, invite links | Nothing |
| `apps/web` e2e | 19 | Playwright on the in-memory fake server | Chrome or Chromium |
| `packages/connector` | 66 | Against a fake T3 server and a fake Nawah server: link, discovery, reconnect, event mapping, approvals, service files | Nothing |
| `packages/contracts` | 7 | Schema round-trips and limits | Nothing |
| `packages/ui` | 6 | Tokens and primitives | Nothing |

Numbers are from the latest run of each package's `bun run test`. Skipped tests are the opt-in ones below.

Run one package:

```sh
cd apps/server && bun run test          # runs `bun --bun vitest run`
cd packages/connector && bun run test
cd apps/web && bun run test
cd packages/client && bun run test
cd apps/mobile && bun run test
```

The server and connector tests run on Bun (`bun --bun vitest run`), not Node.

## 🐘 Server tests and Docker

The server suite starts Postgres 17 with Testcontainers, so Docker must work. It does not use the `docker-compose.yml` database, so it can run beside `bun run dev`.

## 🤖 Real T3 end to end (opt-in)

Two tests drive a real local T3 Code. Both are skipped unless you set `NAWAH_E2E_T3=1`.

| Test | Covers | Run |
|---|---|---|
| `packages/connector/test/e2e.t3.test.ts` | The connector against real T3: discover, issue a session, create a thread, dispatch, map events, approvals | `cd packages/connector && NAWAH_E2E_T3=1 bun --bun vitest run test/e2e.t3.test.ts` |
| `apps/server/test/e2e.t3.test.ts` | The Nawah server, the real `nawah-connector` process and real T3 together, including revoking the connector at the end | `cd apps/server && NAWAH_E2E_T3=1 bun --bun vitest run test/e2e.t3.test.ts` |

| Detail | |
|---|---|
| Needs | T3 Code running locally, and the `t3` CLI. The server one also needs Docker |
| Scratch project | `~/work/nawah-e2e/project` |
| Naming (connector test) | Every thread is titled `Nawah e2e …` |
| Cleanup | It archives its threads, removes the project it added and revokes the T3 session it issued. The server test gives the connector its own config file, so yours is untouched |
| Approvals | Allowed only when the request names a path inside the scratch folder |

The skipped tests in the counts above are these two.

## 🎭 Playwright

```sh
cd apps/web
bun run e2e                 # 19 tests on the fake server (Vite on port 5174)
PW_CHANNEL="" bun run e2e   # use Playwright's own Chromium instead of installed Chrome
```

`e2e/real.spec.ts` runs against a real server and is skipped unless `NAWAH_REAL_URL` points at a web app built or served with `VITE_NAWAH_URL` set to that server:

```sh
NAWAH_REAL_URL=http://localhost:4431 bunx playwright test e2e/real.spec.ts
```

## 💨 Smoke script

With a server running, `cd apps/server && bun scripts/smoke.ts` signs up two people and walks the RPC API over a real WebSocket, printing `PASS` or `FAIL` for each step.

## ✍️ Writing tests

- Test behavior, and add a test that fails before your fix.
- Every access rule gets a test for who must **not** get in: another person, a non-owner, an expired or used token or code, a revoked connector.
- Cover failure paths: bad input, a timeout, a retry.
- Where two requests can claim the same thing (an approval, a link code, a ticket), add a concurrency test where exactly one wins.

Next: [Errors](10-errors.md)
