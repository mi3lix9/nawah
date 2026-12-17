# 🤝 Contributing to Nawah

Thanks for helping. Bug reports, fixes, docs and new slices are all welcome.

## 🐛 Reporting a bug

Open an issue with:

- what you did, what you expected and what happened;
- your OS, Bun version (`bun --version`) and, for Bot problems, your T3 Code version;
- the error `_tag` and message, from the app or from the server log;
- for connector problems, the output of `bun packages/connector/src/bin.ts status`.

**Remove tokens first.** Never paste `~/.config/nawah/connector.json`, link codes, session tokens, connector tokens, T3 tokens or passwords.

## 🛠️ Setup

You need Bun 1.4.5 and Docker. Use Bun for everything: not npm, pnpm or Node.

```sh
git clone <this repository>
cd nawah
bun install
bun run db:up
bun run dev
```

| Command | What it does |
|---|---|
| `bun run dev` | Server on :4410 and web app on :4411 |
| `bun run db:up` | Postgres 17 on `localhost:5433` |
| `bun run lint` | `oxlint` and `oxfmt --check` over the repo (Markdown is not formatted by oxfmt: keep it tidy by hand) |
| `bun run fix` | `oxlint --fix` and `oxfmt` |
| `bun run typecheck` | `tsc` in every package |
| `bun run test` | Every package's tests (the server needs Docker) |
| `bun run build` | Builds every package |
| `bun run check` | The full gate: lint, typecheck, test, build |

Run `bun run check` before you open a pull request.

### Optional suites

| Suite | How to run |
|---|---|
| 🤖 Real T3 end to end | With T3 Code running: `NAWAH_E2E_T3=1 bun --bun vitest run test/e2e.t3.test.ts`, in `packages/connector` (the connector alone) or `apps/server` (server, connector and T3 together). Uses a scratch project in `~/work/nawah-e2e` and cleans up after itself |
| 🎭 Playwright | `cd apps/web && bun run e2e`. Uses installed Chrome; set `PW_CHANNEL=""` for Playwright's Chromium |
| 🌐 Playwright against a real server | `NAWAH_REAL_URL=<web url> bunx playwright test e2e/real.spec.ts` in `apps/web` |
| 💨 Smoke script | With a server running: `cd apps/server && bun scripts/smoke.ts` |

See [Testing](docs/09-testing.md) for details.

## 🧭 Project layout

| Path | Contents |
|---|---|
| `apps/server/src/<domain>/` | Nawah server: one folder per domain, one service per file |
| `apps/web/src/` | Web app: `app/`, `client/` (session and token storage), `shell/`, `features/` |
| `apps/mobile/src/` | Mobile app (Expo): `app/` (routes), `accounts/`, `bridge/`, `features/` |
| `packages/contracts/` | Schemas, tagged errors, RPC groups. Imports only `effect` |
| `packages/client/` | `NawahClient` (real and in-memory fake), store, selectors and form rules, used by web and mobile |
| `packages/connector/` | The `nawah-connector` CLI |
| `packages/ui/` | Tokens, UI primitives and name helpers |
| `specs/v0/SPEC.md` | The v0 contract |
| `docs/` | User and contributor documentation |
| `assets/` | Logo and social preview (set the preview in the repository settings) |

## ✍️ Code rules

[`AGENTS.md`](AGENTS.md) is the source of truth. The short version:

- 📖 **Read [`specs/v0/SPEC.md`](specs/v0/SPEC.md) before you plan work.** When the SPEC and the code differ, the code wins, and the SPEC's drift table (§19) records why.
- 🧱 **Shared code lives only in `packages/contracts`, `packages/client` and `packages/ui`.** Apps and the connector import those, never each other. `contracts` imports only `effect`.
- 🧩 **One service per file**: `export class X extends Context.Service<X, {...}>()("@nawah/<pkg>/<domain>/X")` with a static `layer`, and `X.test.ts` beside it.
- 🧪 **Tests use `@effect/vitest`** (`it.effect`, `it.layer`). No `Effect.run*` in tests. Add a test that fails before your fix.
- 🚫 **Deny tests.** Every access rule gets a test for who must not get in.
- 🏷️ **Errors that cross the wire** are the tagged errors in `packages/contracts/src/errors.ts`, plus `ConnectorRevoked` in `connector.ts`.
- ⚙️ **Use `Effect.fn("Service.method")`** for service methods and `Schema` for every parse of outside data.
- 🗣️ **UI copy uses only the SPEC §2 vocabulary**: Chat, Group chat, Group, Room, Section, Thread, Bot, Approval, Inbox, Server, Account.
- 🔐 **Never commit secrets**: tokens, link codes, passwords or connector config.
- 📝 **Update `docs/`** when you change behavior people can see.

## 🚀 Commits and pull requests

1. Branch from `main`, or from the current integration branch if the maintainers say so.
2. Keep each pull request to one topic. Aim for about 3,000 changed lines at most, not counting generated files. Split separable changes into a stack.
3. Write commits that say what and why, for example `fix(server): …` or `docs: …`.
4. In the pull request, describe what changed and why, and paste the output of `bun run check`. For UI changes, attach a screenshot.
5. For a fix, say which test fails without it.

By contributing you agree that your work is released under the [MIT license](LICENSE).
