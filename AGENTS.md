# Nawah: agent instructions

Nawah is an open-source, agentic Slack: chats, Groups with rooms, threads, mentions, status, and Bots that run as T3 Code agents on their owner's machine. The contract for v0 is [`specs/v0/SPEC.md`](specs/v0/SPEC.md). Read it before planning work.

## Stack

- **Bun 1.4.5** for install, scripts, runtime and workspaces (`bun install`, `bun run`, `bunx`). Never use npm, pnpm or Node to install or run.
- **Effect 4.2.0** (exact, from the workspace `catalog`): `effect/rpc`, `effect/cluster`, `effect/sql`, `effect/http`, `@effect/platform-bun`, `@effect/sql-pg`.
- Tests: `@effect/vitest` (`it.effect`, `it.layer`) on vitest 5. No `Effect.run*` in tests.
- Postgres 17 from `docker-compose.yml` on `localhost:5433` (`bun run db:up`).

Before writing Effect code, read `node_modules/effect/AGENTS.md` and the matching `node_modules/effect/ai-docs/src/<topic>/` files (cluster: `80_cluster`, SQL: `40_sql`, HTTP: `51_http-server`). They ship with the installed version.

## Layout

```
packages/contracts   schemas, NawahRpcs, ConnectorRpcs. Imports only effect.
packages/client      NawahClient (real + in-memory fake), store, selectors, form rules; used by apps/one
packages/templates   Bot templates: read, check, scan, digest, compare, write. Pure: server, client, connector and registry use it
packages/registry    the hourly job behind the public gallery of Bot templates, and the templates it starts with
packages/connector   nawah-connector CLI: talks to the local T3 server and to the Nawah server
packages/ui          tokens, themes, i18n, name helpers
apps/server          Nawah server (Bun): src/<domain>/ folders
apps/one             the only client app (One 3, onestack.dev): web, PWA, T3 custom frontend, Android and iOS
specs/               product specs
```

- Shared code lives only in `packages/contracts`, `packages/client`, `packages/templates` and `packages/ui`. Apps and the connector import those, never each other.
- One service per file: `export class X extends Context.Service<X, {...}>()("@nawah/<pkg>/<domain>/X")` with a static `layer`, and `X.test.ts` next to it.
- Errors that cross the wire are the tagged errors in `packages/contracts/src/errors.ts` (plus `ConnectorRevoked` in `connector.ts`, for the connector socket).
- Use `Effect.fn("Service.method")` for service methods, `Schema` for every parse of outside data.
- A field added to a contract a server sends to clients gets `Schema.withDecodingDefaultKey(...)`, with a test that decodes a payload without it. Clients and servers deploy separately, and one missing key fails the whole bootstrap: before guest mode got defaults, a pre-#58 server sent Bots without `guestAccess`, and the owner's web clients showed an empty list and a blank Settings page.
- UI copy uses only the vocabulary in SPEC §2 (Chat, Group, Room, Section, Thread, Bot, Approval, Inbox, Server, Account).

## Commands

| Command | What |
|---|---|
| `bun install` | install |
| `bun run db:up` | start Postgres |
| `bun run dev` | server + app |
| `bun run typecheck` / `bun run test` | per package via Turbo |
| `bun run lint` | oxlint + oxfmt check at the root |
| `bun run check` | full gate; run before claiming a change is done |
| `VITEST_MAX_WORKERS=4 bun run check` | the same with fewer test workers: on many cores the default exhausts Postgres |
| `TEST_DATABASE_URL=postgres://nawah:nawah@localhost:5433/nawah bun --bun vitest run` (in `apps/server`) | server tests on the compose Postgres instead of a test container (when Docker can't publish ports) |

## Reference code

- T3 Code (`/workspace/t3code`) and opencode for Effect service, layer and file structure.
- The UX prototype: `git show prototype/nawah-ux:prototypes/nawah-ux-prototype/<path>`; screens and flows, not code to import.
