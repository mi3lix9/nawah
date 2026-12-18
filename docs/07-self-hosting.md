# Self-hosting

v0 is built to run on one machine. This page lists every setting the server reads.

> **Not production-ready.** There is no hosted deployment, no TLS termination, no static file serving for the web app, and the server runs as a single Cluster runner. Use it on your own machine or a trusted network.

## ⚙️ Server environment variables

Read in `apps/server/src/config/ServerConfig.ts`. Each has a local default.

| Variable | Default | What |
|---|---|---|
| `PORT` | `4410` | HTTP and WebSocket port |
| `DATABASE_URL` | `postgres://nawah:nawah@localhost:5433/nawah` | Postgres connection string |
| `WEB_ORIGINS` | `http://localhost:4411` | Comma-separated origins allowed by CORS. `t3code://app` is always added |
| `PUBLIC_URL` | `http://localhost:4410` | The address connectors dial. It is shown in the connect command |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | unset | An S3-compatible bucket for Group photos. Set all four. Without them, Groups work but setting a photo fails with "Group photos need a bucket (S3_*)" |
| `S3_REGION` | `auto` | The bucket's region |
| `NAWAH_SERVER_NAME` | unset | This server's name, from `GET /api/info`. The mobile app shows it next to the person's name in the account switcher; unset shows the host |

## 🌐 Web app and connector settings

| Variable | Where | What |
|---|---|---|
| `VITE_NAWAH_URL` | web build | Nawah server URL. Default: the page's own origin, or `http://localhost:4410` inside T3 desktop |
| `VITE_FAKE=1` | web build | Use the in-memory fake server |
| `T3_URL`, `T3CODE_HOME`, `NAWAH_CONNECTOR_CONFIG`, `NAWAH_MACHINE_NAME` | connector | See [Connect your computer](03-connect-your-computer.md) |

## 🐘 Postgres

`docker-compose.yml` runs `postgres:17-alpine`:

| Setting | Value |
|---|---|
| User, password, database | `nawah` |
| Host port | `5433` (the container uses 5432) |
| Volume | `nawah-pg` |
| Health check | `pg_isready -U nawah` |

```sh
bun run db:up              # docker compose up -d --wait
docker compose down        # stop, keep data
docker compose down -v     # stop and delete data
```

The server runs its migrations at start (`apps/server/src/db/migrations/`). The same database holds app tables and Cluster message and runner storage.

## 🌱 Run the server alone

```sh
cd apps/server
bun src/main.ts           # same as `bun run start`; `bun run dev` adds --watch
```

## 🩺 Health and smoke checks

| Check | How |
|---|---|
| Liveness | `GET /healthz` answers `ok` |
| End to end | With the server running: `cd apps/server && bun scripts/smoke.ts`. It signs up two people and exercises the RPC API. Set `NAWAH_URL` for another address |

## 🛰️ HTTP surface

| Route | Purpose |
|---|---|
| `POST /api/auth/sign-up`, `/sign-in`, `/sign-out`, `/ws-ticket` | Authentication, see [Security](11-security.md) |
| `GET /rpc?ticket=…` (WebSocket) | The client API, `NawahRpcs` |
| `GET /connector` (WebSocket) | The connector API, `ConnectorRpcs`. Authenticated by the connector token in `Authorization: Bearer` |
| `POST /api/connectors/claim` | Exchanges a link code for a connector token |
| `GET /api/info` | `{ "app": "nawah", "name": <NAWAH_SERVER_NAME or null> }`, no auth. The mobile app checks it before it signs in to a server |
| `GET /healthz` | Liveness |

The server does not serve the built web app. Serve `apps/web/dist` with any static host, or use Vite (`bun run dev`).

## 🐳 Run everything with Docker

The root `Dockerfile` has a `server` target (runs `apps/server` from source) and a `one` target (the web build of `apps/one`, served by `bun dist/server/serve.mjs`). `docker-compose.yml` runs both with Postgres:

```sh
docker compose --profile app up --build   # server on :4410, the One app on http://localhost:4420
NAWAH_PG_PORT=5543 docker compose --profile app up --build   # when 5433 is taken
```

Without `--profile app`, Compose starts only Postgres, as `bun run db:up` does.

## 🚂 Deploy on Railway

[`.railway/railway.ts`](../.railway/railway.ts) describes the whole Railway project with Railway's [Infrastructure as Code](https://docs.railway.com/infrastructure-as-code): a `Postgres` database, a `photos` bucket, the `server` and the `web` app, built from this repo's `main` branch with their build and start commands, health checks, one server replica (the server is a single Cluster runner) and these variables:

| Service | Variable | Value |
|---|---|---|
| `server` | `DATABASE_URL` | `Postgres`'s `DATABASE_URL` |
| `server` | `PUBLIC_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |
| `server` | `WEB_ORIGINS` | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` |
| `server` | `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | The `photos` bucket's `ENDPOINT`, `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `REGION` |
| `web` | `VITE_NAWAH_URL` | `https://${{server.RAILWAY_PUBLIC_DOMAIN}}`, read at build time |
| `one` | `ONE_PUBLIC_NAWAH_URL` | `https://${{server.RAILWAY_PUBLIC_DOMAIN}}`, a Dockerfile build arg read at build time |

`web` is built with the server's address, so it must be built after the server has a domain. On the first `railway config apply` the server has none yet, `VITE_NAWAH_URL` comes out as `https://`, and the web build **fails by design** with `VITE_NAWAH_URL is "https://", which has no host` instead of shipping an app that can't reach its server. Rebuild `web` after `railway domain --service server`, as below: a plain `railway redeploy` reuses the old build, so pass `--from-source`.

To deploy it, with the [Railway CLI](https://docs.railway.com/cli) from the repo root:

```sh
bun install                              # installs the `railway` IaC package
railway login
railway init --name nawah                # or `railway link` to an existing project
railway config plan                      # review what will be created
railway config apply
railway domain --service server          # public domains for both services
railway domain --service web
railway redeploy --service web --from-source  # rebuild web; its first build fails until the server has a domain
railway domain --service one             # the One app (apps/one), built from the repo's Dockerfile
railway redeploy --service one --from-source  # rebuild it once the server has a domain
```

To deploy your own fork, change the repo name in `.railway/railway.ts`. Set `NAWAH_SERVER_NAME` on `server` if you want a name in the mobile app's account switcher.

Then open the `web` domain and sign up. Connectors and the mobile app use the `server` domain. Turn on Postgres backups in Railway before you rely on the data.

Next: [Architecture](08-architecture.md)
