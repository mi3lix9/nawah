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

## 🚂 Deploy on Railway

The repo carries Railway config for two services: [`apps/server/railway.json`](../apps/server/railway.json) and [`apps/web/railway.json`](../apps/web/railway.json). Create one Railway project with three services:

| Service | Source | Settings |
|---|---|---|
| `Postgres` | Railway's Postgres database | none |
| `server` | this repo | Root directory `/`, config file `/apps/server/railway.json`, generate a public domain |
| `web` | this repo | Root directory `/`, config file `/apps/web/railway.json`, generate a public domain |

Keep the root directory at `/` for both, so Bun installs the shared `packages/*`. The config files set the build and start commands, the health check, and one server replica (the server runs as a single Cluster runner).

Variables (service names must match the table for the `${{…}}` references):

| Service | Variable | Value |
|---|---|---|
| `server` | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `server` | `PUBLIC_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |
| `server` | `WEB_ORIGINS` | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` |
| `server` | `NAWAH_SERVER_NAME` | optional, e.g. `Acme` |
| `web` | `VITE_NAWAH_URL` | `https://${{server.RAILWAY_PUBLIC_DOMAIN}}`. Read at build time: redeploy `web` when the server's domain changes |

Then open the `web` domain and sign up. Connectors and the mobile app use the `server` domain. Turn on Postgres backups in Railway before you rely on the data.

Next: [Architecture](08-architecture.md)
