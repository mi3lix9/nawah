# Getting started

Run Nawah on your computer, chat with a second person, then connect T3 Code and talk to a Bot.

## 📦 What you need

| Need | Why |
|---|---|
| [Bun](https://bun.sh) 1.4.5 | Installs, runs and tests everything. Do not use npm, pnpm or Node |
| Docker | Runs Postgres 17 (`docker-compose.yml`) |
| T3 Code, running on the same computer | Only for Bots. The connector talks to it on `localhost` |

> 🤖 Using a coding agent? The README has a [copy-paste prompt](../README.md#-or-let-your-coding-agent-do-it) that does these steps.

## 🏁 Run it

```sh
bun install
bun run db:up   # Postgres 17 on localhost:5433 (user, password and database: nawah)
bun run dev     # server on :4410, app on :4411
```

| Port | What |
|---|---|
| `4410` | Nawah server. `GET /healthz` answers `ok` |
| `4411` | The app (`one dev`). It talks to the server on 4410 (`ONE_PUBLIC_NAWAH_URL`) |
| `5433` | Postgres, mapped to the container's 5432 |

Open <http://localhost:4411>. Stop with `Ctrl+C`; remove the database with `docker compose down -v`.

## 👤 Sign up and meet someone

1. Choose **Get started** (or **Skip** the welcome slides). Give an email and a password (8 to 200 characters), then a display name and, if you like, a handle (letters, `0-9`, `_`, 3 to 30 characters; capitals are fine, it is stored lowercase). Leave the handle empty and Nawah picks one from your name. A short celebration plays, then you are in.
2. Open a private window and sign up a second person.
3. In the first window, choose **New → Chat** and pick the second person. Messages arrive live in both windows.

## 🏘️ Make a Group

1. **New → Group.** Give it a name. It starts with one room, `general`.
2. Open the Group menu and choose **Invite people**. Copy the link, and open it in the second window to **Join Group**.
3. Add a room, then a Section to arrange rooms. The rooms sidebar shows once a Group has a second room.
4. Open a message's menu and choose **Reply in thread**. Tick **Also send to room** to show the reply in the room too.
5. Type `@` to mention someone. They get an item in their **Inbox**.

## 🔌 Connect your computer

Bots run on your computer, through the connector. Make sure T3 Code is running first.

1. In the app, open **Settings → My computers → Get the command**. It shows a one-use link code, valid for 10 minutes.
2. In this repo, run the connector:

   ```sh
   bun packages/connector/src/bin.ts connect http://localhost:4410 ABCD-1234-EFGH
   ```

3. The connector finds T3, issues its own T3 session, claims the code and saves both under `~/.config/nawah/connector.json`. Then it keeps running. Your computer shows as online under **My computers**.

Details, flags and troubleshooting: [Connect your computer](03-connect-your-computer.md).

## 🤖 Create your first Bot

1. **New → Bot.** Pick your computer and one of its T3 projects. Give the Bot a handle and a display name.
2. Open the Bot. It has an empty thread list; type a message. Your message starts a thread, and the Bot answers in it.
3. Watch the reply stream in, with its tool steps. When the Bot wants to run something, an approval card appears for you: **Allow once**, **Always allow** or **Deny**.
4. Use **New thread** to start a fresh conversation with clean context. Use **Stop** to end a running turn.

In a room, mention the Bot (`@yourbot …`). The message starts a thread and the Bot answers there. Read more in [Bots and threads](04-bots-and-threads.md).

## 🛠️ If something fails

| Symptom | Fix |
|---|---|
| `bun run db:up` says port 5433 is allocated | Another Postgres or a second Nawah stack holds it. Stop that one, or free the port |
| `bun run dev` says a port is in use | The server needs 4410 and the app needs 4411 |
| `connect` says `No T3 Code server answers at …` | Start T3 Code or run `t3 serve`. Or set `T3_URL` |
| `connect` says the code was rejected | Codes are single use and expire in 10 minutes. Get a new one |
| The Bot says your computer is offline | Run `bun packages/connector/src/bin.ts start`, or [install the service](03-connect-your-computer.md#-run-it-in-the-background) |

Next: [Concepts](02-concepts.md), [Connect your computer](03-connect-your-computer.md)
