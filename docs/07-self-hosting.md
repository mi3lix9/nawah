# Self-hosting

This page lists the settings the server reads.

> **Before you open it to others:** the server has no TLS of its own, so put it behind a proxy that has. It doesn't serve the web app, which runs beside it, and it runs as one process (a single Cluster runner). Read [Security](11-security.md) first.

## ⚙️ Server environment variables

Read in `apps/server/src/config/ServerConfig.ts`. Each has a local default.

| Variable | Default | What |
|---|---|---|
| `PORT` | `4410` | HTTP and WebSocket port |
| `DATABASE_URL` | `postgres://nawah:nawah@localhost:5433/nawah` | Postgres connection string |
| `WEB_ORIGINS` | `http://localhost:4411` | Comma-separated origins allowed by CORS. `t3code://app` is always added |
| `PUBLIC_URL` | `http://localhost:4410` | The address connectors dial. It is shown in the connect command |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | unset | An S3-compatible bucket for everything people upload: photos, videos, voice messages and files, and the photos of Groups, Channels, people and Bots. Set all four. Without them, uploads go to `MEDIA_DIR`, and setting a Group's photo fails with "Group photos need a bucket (S3_*)" |
| `MEDIA_DIR` | `.data/media` | Where uploads are kept without a bucket. Back it up with the database |
| `TRUST_PROXY` | `false` | `true` behind a reverse proxy you run: the client's address, for limits, comes from `x-forwarded-for` |
| `S3_REGION` | `auto` | The bucket's region |
| `WEB_CHAT_SECRET` | kept in the database | Signs the tokens web chat visitors come back to their chat with. Unset, the server makes one at the first visitor and keeps it in the database (`server_state.web_chat_secret`), so a restart changes nothing. Set it to keep it out of the database, for example 32 random bytes from `openssl rand -base64 32`. Changing, setting or removing it later starts every open web chat anew |
| `NAWAH_SERVER_NAME` | unset | This server's name, from `GET /api/info`. The app shows it in its server sheet; unset shows the host |

## 🏢 Owner settings

What you, the person running the server, allow on it. All are optional and read once at start; a server that sets none behaves as before. Empty counts as unset, and a wrong value stops the start and names the setting. The server enforces each one, for people and Bots alike. The full rules are in [the spec](../specs/server-owner/SPEC.md).

A setting of its own wins over what `NAWAH_MODE=workspace` picks.

| Variable | Values (default first) | Workspace default | What |
|---|---|---|---|
| `NAWAH_MODE` | `open`, `workspace` | | `workspace`: the server is one company, with a main Group everyone is in |
| `NAWAH_HOME_GROUP` | a Group id | | Which Group is the workspace, needed only when the server already has several |
| `NAWAH_CREATE_GROUPS` | `everyone`, `admins`, `owner`, `off` | `off` | Who may make a Group. In a workspace, `off` also hides every Group but the main one (nothing is deleted) |
| `NAWAH_CHANNELS` | `on`, `off` | `off` | Channels and the Feed |
| `NAWAH_STORIES` | `on`, `off` | `off` | Stories |
| `NAWAH_SIGN_UP` | `open`, `invite`, `closed` | `invite` | Who may make an account |
| `NAWAH_SETUP_CODE` | 12 characters or more | | The code that makes its user the server's owner. Unset, the server makes one and logs it when it needs an owner. Set it on an open server to give it an owner, who then picks the words and links refused in public places and answers reports (Settings › Server) |
| `NAWAH_BAN_SECRET` | text | | Keys the hashes of the emails of banned people. Unset, the server makes one and keeps it in the database. Set it (`openssl rand -base64 32`) so that a copy of the database alone can't be used to test addresses. Changing it lets those emails sign up again |
| `NAWAH_EMAIL_DOMAINS` | `acme.com,acme.sa` | | Addresses that may sign up without an invite, after a code sent by email. Needs email |
| `NAWAH_EMAIL_FROM` | an email address | | The sender of codes. Email also needs `RESEND_API_KEY` |
| `NAWAH_CREATE_BOTS` | `everyone`, `admins`, `off` | | Who may make a Bot. Bots that exist keep running |
| `NAWAH_BOT_MAX_ACCESS` | `full-access`, `auto`, `auto-accept-edits`, `approval-required` | | The highest permission mode any Bot turn runs in. A Bot owner's "Always allow" rules don't answer in a turn at this limit |
| `NAWAH_SUMMARIES` | `on`, `groups`, `off` | | Bot summaries. `groups`: only in Groups. Even when on, a Group has none until a Bot's owner turns them on there |
| `NAWAH_CONNECTIONS` | `on`, `off` | | Connections: Bots answering people outside by webhook, email, Telegram or web chat |
| `NAWAH_SERVER_NAME` | text | | The server's name, also the first name of the workspace's Group |
| `NAWAH_LOGO_URL` | an https image | | The logo shown before sign-in and in a workspace |
| `NAWAH_ACCENT` | `#rrggbb` | | The starting accent color. A person's own choice wins |
| `NAWAH_LANGUAGE` | `system`, `en`, `ar` | | The starting language. A person's own choice wins |
| `NAWAH_KEEP_MESSAGES_DAYS` | `forever`, or a number of days | | Older messages and their files are deleted for good |
| `NAWAH_MAX_FILE_MB` | `100`, or 1 to 100 | | The largest upload |
| `NAWAH_SESSION_DAYS` | `30`, or 1 to 365 | | How long a sign-in lasts |
| `BOT_REGISTRY_URL` | the `registry` branch of this repository, another https folder, or `off` | | The folder with the public gallery's `index.json` of Bot templates, read once an hour. `off` leaves Nawah's own templates and the ones shared on this server |
| `GITHUB_TOKEN` | a GitHub token | | Raises GitHub's limit for template links from 60 requests an hour. A token without any scope is enough: only public repositories are read |
| `NAWAH_ADMINS` | `p_…,p_…` | | Ids of people who, besides the server's owner and a workspace's admins, may take templates out of this server's gallery (`SELECT id FROM people WHERE handle = '…'`) |

> ⚠️ **`NAWAH_KEEP_MESSAGES_DAYS` deletes for good, starting as soon as the server starts.** On a server already in use, every message older than the limit goes in the first round. Back up the database first.

### Who runs it: policies

With `NAWAH_OPERATOR` and `NAWAH_CONTACT_EMAIL` the server has its own Privacy Policy, Terms, Community Rules, Child Safety and Support pages, at `/privacy`, `/terms`, `/rules`, `/child-safety` and `/support` of the app, in English and Arabic. From then on people agree to them when they sign up, and everybody who already has an account agrees once before they can post. Without the two, the server has no policies and asks for nothing. The full rules are in [the spec](../specs/policies/SPEC.md).

| Variable | Value | What |
|---|---|---|
| `NAWAH_OPERATOR` | `Example Company` | The legal name of whoever runs the server |
| `NAWAH_CONTACT_EMAIL` | `help@example.com` | Where people reach you. Shown to everyone |
| `NAWAH_OPERATOR_COUNTRY` | `SA` | Your country, two letters. Also the law of the Terms |
| `NAWAH_CHILD_SAFETY_EMAIL` | `children@example.com` | Default: the contact email |
| `NAWAH_CHILD_SAFETY_AUTHORITY` | text | Who you report child abuse to |
| `NAWAH_HOST`, `NAWAH_HOST_COUNTRY` | `Example Hosting`, `DE` | Your hosting company, and the country the server is in |
| `NAWAH_FILE_HOST` | text | The company that stores the files, if it is another one |
| `NAWAH_EMAIL_SERVICE` | text | Who sends your email. Default `Resend`, named only when the server sends email |
| `NAWAH_BACKUP_DAYS`, `NAWAH_LOG_DAYS` | a number of days | How long you keep backups, and your host its logs |
| `NAWAH_LIABILITY` | `SAR 100` | The limit of liability in the Terms |
| `NAWAH_POLICIES_DATE` | `2027-01-31` | The date they take effect |
| `NAWAH_POLICIES_VERSION` | `1`, `2`… | Raise it on the day an important change starts: everybody agrees again. [Tell people 14 days before](#tell-people-before-the-policies-change) |
| `NAWAH_POLICIES_NOTICE_DATE` | `2027-03-01` | The day a coming change starts |
| `NAWAH_POLICIES_NOTICE` | one sentence, at most 300 characters | What will change, in English |
| `NAWAH_POLICIES_NOTICE_AR` | the same in Arabic | Optional. Without it, Arabic readers see the English sentence |
| `NAWAH_PRIVACY_URL`, `NAWAH_TERMS_URL` | an https address | Your own pages in place of Nawah's text |
| `NAWAH_APP_PUBLISHER` | `off`, `on` | `on` only if you also publish the app in the stores: the text then speaks for the app too |

A value you leave out leaves its sentence out. The first of `WEB_ORIGINS` is the address the pages are at.

> ⚠️ **The text is a promise you make, not legal advice.** Read all five pages, and have a lawyer read them, before you set the two names. They promise that somebody reads every report within 24 hours. `GET /api/info` says `"safety": true` once the server has an owner to do that: such a server asks for one with a setup code, like a workspace.

### Answer reports

People can report a message, person, Group, Channel, Story, sticker or Bot. The owner answers in Settings › Server › Reports, and can let trusted people do the same. A new report reaches them in the Inbox, as a notification, and by email when the server sends email; one that is still open after 20 hours is told once more. A server without an owner shows no Report button.

- **A child in danger:** the item is hidden at once and its pictures stay covered. The page tells whom to inform: set `NAWAH_CHILD_SAFETY_AUTHORITY`. Don't copy or share what you see.
- **Kept:** a report, its copy and its files go 90 days after it was closed. "Keep: the law requires it" holds one longer.
- **Appeals:** each decision can be appealed once within 30 days, also by somebody banned. Answer within 14 days.

### Tell people before the policies change

The policies promise a notice in the app at least 14 days before an important change.

1. Set `NAWAH_POLICIES_NOTICE_DATE` and `NAWAH_POLICIES_NOTICE`, and restart. Everyone signed in sees the notice over their chats until they close it, and it stays on the policy pages until that day (midnight UTC).
2. On that day, put the change in place (your settings, your own pages, or a new version of Nawah), set `NAWAH_POLICIES_DATE`, raise `NAWAH_POLICIES_VERSION`, take the notice's settings away and restart. Now everybody is asked to agree. If you don't raise it, nobody is asked.

The server counts the 14 days from its first start with the notice, which it keeps in its database. If the date is too near, it doesn't start, and says the earliest date you can set. Another date or another English sentence is a new notice: people see it again, and the 14 days start again. You can add or correct the Arabic at any time.

### Run it for a company

1. Set `NAWAH_MODE=workspace` and `NAWAH_SERVER_NAME` to the company's name.
2. Optional: set `RESEND_API_KEY`, `NAWAH_EMAIL_FROM` and `NAWAH_EMAIL_DOMAINS` so colleagues sign up with their work address, and `NAWAH_BOT_MAX_ACCESS=auto-accept-edits` to keep Bots on a short lead.
3. Start the server and sign up with the setup code (from the log, or your `NAWAH_SETUP_CODE`). You are now the owner, and the workspace's Group exists.
4. Invite people from the Group. Until you do step 3, nobody else can sign up.

## 🌐 App and connector settings

| Variable | Where | What |
|---|---|---|
| `ONE_PUBLIC_NAWAH_URL` | app build (`apps/one`) | Nawah server URL. Default: the page's own origin |
| `ONE_PUBLIC_NAWAH_FAKE=1` | app build (`apps/one`) | Use the in-memory fake server |
| `ONE_PUBLIC_NAWAH_STORE=1` | app build (`apps/one`) | For App Store and Google Play builds: hides the community templates and the GitHub import |
| `ONE_PUBLIC_NAWAH_REQUIRE_SAFETY=1` | phone build (`apps/one`) | Refuse servers that don't say `safety` in `/api/info`. Leave it off for now |
| `ONE_PUBLIC_NAWAH_BLOCKED_SERVERS` | phone build (`apps/one`) | The https address of a file `{ "hosts": ["bad.example"] }`: servers the app won't open |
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
| `GET /api/info` | `{ "app": "nawah", "name": <NAWAH_SERVER_NAME or null>, "rules": …, "needsSetup": …, "operator": …, "contact": …, "privacyUrl": …, "termsUrl": …, "policiesVersion": …, "safety": … }`, no auth. The Android and iOS app checks it before it signs in to a server |
| `GET /api/policies/<page>?lang=en` | One of the policies, no auth. 404 when the server has none |
| `GET /api/og?path=…`, `GET /api/og/photo?path=…` | The share card (title, description, photo) of a public Channel or an invite link, no auth. The web app's server asks it so shared links unfurl in other apps |
| `GET /healthz` | Liveness. On SIGTERM the server gives open connections 2 seconds, then stops |

The web app's server writes share cards into each page (`apps/one/routes/_middleware.ts`), asking the Nawah server at `ONE_PUBLIC_NAWAH_URL` (or the page's own origin). Set `PUBLIC_URL` on the server to its public address: card photos link to it.

The server does not serve the app. Run its web build with `bun dist/server/serve.mjs` in `apps/one` after `one build`, use the Dockerfile's `one` target below, or `bun run dev`.

## 🐳 Run everything with Docker

The root `Dockerfile` has a `server` target (runs `apps/server` from source) and a `one` target (the web build of `apps/one`, served by `bun dist/server/serve.mjs`). `docker-compose.yml` runs both with Postgres:

```sh
docker compose --profile app up --build   # server on :4410, the One app on http://localhost:4420
NAWAH_PG_PORT=5543 docker compose --profile app up --build   # when 5433 is taken
```

Without `--profile app`, Compose starts only Postgres, as `bun run db:up` does.

## 🚂 Deploy on Railway

[`.railway/railway.ts`](../.railway/railway.ts) describes the whole Railway project with Railway's [Infrastructure as Code](https://docs.railway.com/infrastructure-as-code): a `Postgres` database, a `photos` bucket, the `server` and the app (`one`), built from this repo's `main` branch with their build and start commands, health checks, one server replica (the server is a single Cluster runner) and these variables:

| Service | Variable | Value |
|---|---|---|
| `server` | `DATABASE_URL` | `Postgres`'s `DATABASE_URL` |
| `server` | `PUBLIC_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |
| `server` | `WEB_ORIGINS` | `https://${{one.RAILWAY_PUBLIC_DOMAIN}}` |
| `server` | `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | The `photos` bucket's `ENDPOINT`, `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `REGION` |
| `one` | `ONE_PUBLIC_NAWAH_URL` | `https://${{server.RAILWAY_PUBLIC_DOMAIN}}`, a Dockerfile build arg read at build time |

`one` is built with the server's address, so rebuild it after the server has a domain (`railway domain --service server`), as below: a plain `railway redeploy` reuses the old build, so pass `--from-source`.

To deploy it, with the [Railway CLI](https://docs.railway.com/cli) from the repo root:

```sh
bun install                              # installs the `railway` IaC package
railway login
railway init --name nawah                # or `railway link` to an existing project
railway config plan                      # review what will be created
railway config apply
railway domain --service server          # public domains for both services
railway domain --service one             # the app (apps/one), built from the repo's Dockerfile
railway redeploy --service one --from-source  # rebuild it once the server has a domain
```

To deploy your own fork, change the repo name in `.railway/railway.ts`. Every [owner setting](#-owner-settings) is optional: set the ones you want, such as `NAWAH_SERVER_NAME` or `NAWAH_MODE`, on `server`.

Then open the `one` domain and sign up. Connectors and the Android and iOS app use the `server` domain. Turn on Postgres backups in Railway before you rely on the data.

Next: [Architecture](08-architecture.md)
