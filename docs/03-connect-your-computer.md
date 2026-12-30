# Connect your computer

`nawah-connector` links your computer's T3 Code to a Nawah server. It dials out over WebSocket, so your computer needs no open port, tunnel or VPN.

> `nawah-connector` is not on npm yet ([what is left](13-publish-the-connector.md)). Run it from a clone of this repo: `bun packages/connector/src/bin.ts <command>`. The examples below write it as `connector` for short. The app always shows the whole command that works with your server.

```sh
alias connector='bun packages/connector/src/bin.ts'
```

## 🔗 Link

1. Start T3 Code on this computer (or run `t3 serve`).
2. In Nawah, open **Settings → My computers → Get the command**. It gives a link code like `ABCD-1234-EFGH`. A code is valid for 10 minutes, works once, and you can make 5 per hour.
3. Run:

   ```sh
   connector connect http://localhost:4410 ABCD-1234-EFGH
   ```

`connect` does this, in order:

| Step | What happens |
|---|---|
| 1 | Finds T3: `T3_URL`, else `userdata/server-runtime.json` under `T3CODE_HOME` (default `~/.t3`), else `http://127.0.0.1:3773` |
| 2 | Checks T3's orchestration protocol version. A mismatch stops with a message to update the connector |
| 3 | Issues its own T3 session with `t3 auth session issue` (scopes `orchestration:read`, `orchestration:operate`, `providers:manage`, label `Nawah connector`) |
| 4 | Claims the Nawah link code (`POST /api/connectors/claim`) and gets a connector token. A rejected code revokes the T3 session it just issued |
| 5 | Saves both credentials to `~/.config/nawah/connector.json` (mode `0600`) |
| 6 | Starts, unless you pass `--no-start` |

| Flag | What |
|---|---|
| `--no-start` | Save the link and exit instead of starting |
| `--t3-pairing-code <code>` | Only if the `t3` CLI cannot issue a session: a code from `t3 auth pairing create` |

| Variable | What |
|---|---|
| `T3_URL` | Where T3 listens, if auto-discovery does not find it |
| `T3CODE_HOME` | T3's home folder (default `~/.t3`) |
| `NAWAH_CONNECTOR_CONFIG` | Config file path (default `$XDG_CONFIG_HOME/nawah/connector.json`, else `~/.config/nawah/connector.json`) |
| `NAWAH_MACHINE_NAME` | The name shown under My computers (default: the hostname) |

## ▶️ Start

```sh
connector start
```

It connects to Nawah, registers the machine name and T3 version, and runs Bot turns in your T3. It reconnects on its own with backoff. Your computer shows as online under **My computers** within seconds.

## 🩺 Status

```sh
connector status
```

Prints the Nawah URL, whether T3 answers (and its version), whether T3 accepts the saved session, and the config path.

## 🌙 Run it in the background

```sh
connector install-service
```

| System | What it does |
|---|---|
| Linux | Writes a systemd user unit, `~/.config/systemd/user/nawah-connector.service`, and prints how to enable it |
| macOS | Prints a launchd plist and how to load it. Save it as `~/Library/LaunchAgents/app.nawah.connector.plist` |

On Windows it isn't supported yet: run `start` and leave the window open.

The service uses the Node or Bun it was installed with. After you move or replace that, run `install-service` again.

On Linux, finish with:

```sh
systemctl --user daemon-reload
systemctl --user enable --now nawah-connector
loginctl enable-linger "$USER"   # keep it running after you log out
```

The unit restarts on failure but not on exit code 78, since a restart cannot help until you link again. launchd cannot skip a code, so after you remove the computer in Nawah, run `launchctl unload` on the plist.

## ⬆️ Update

Stop the connector, get the newer version, and start it again. No new code is needed: the link is kept.

From a clone, run `git pull` and `bun install`, then `connector start`. If it runs as a service, run `connector install-service` and `systemctl --user restart nawah-connector` instead.

An older connector keeps working with a newer server, and the other way round. When a Bot needs something your connector can't do, Nawah says to update `nawah-connector` on that computer.

## 🧹 Revoke and forget

| Command or action | Effect |
|---|---|
| **Revoke** under Settings → My computers | Marks the connector token revoked, ends its live session and sets your Bots to **off**. A running connector takes Nawah's tools out of T3, revokes its T3 session, deletes its config file and exits with code 78 |
| `connector forget` | Takes Nawah's tools out of T3, revokes the T3 session the connector issued and deletes the local config. T3 must be running. It does not remove the computer in Nawah: do that under My computers |
| T3 → Settings → Sharing & access | Where you can also remove the connector's T3 session by hand |

## 🔢 Exit codes

| Code | Meaning | What to do |
|---|---|---|
| `0` | Normal exit | Nothing |
| `1` | A handled error: no T3 found, a rejected code, an unreadable config, a write failure | Read the one-line message |
| `78` | Not linked, the config is invalid, or the computer was removed in Nawah | Run `connect` again with a new code |

## 🚨 Troubleshooting

| Message | Cause and fix |
|---|---|
| `Not linked yet. Run connect …` (exit 78) | No config file. Run `connect` |
| `No T3 Code server answers at …` | T3 is not running or is on another address. Start it or set `T3_URL` |
| `The t3 command is not on PATH.` | Install the `t3` CLI, or use `--t3-pairing-code` |
| `T3 … speaks orchestration protocol N` | T3 and the connector disagree. Update the connector |
| `session: rejected by T3 (HTTP …)` in `status` | T3's session was revoked. Run `connect` again |

Next: [Bots and threads](04-bots-and-threads.md)
