<!-- repo only -->
> This is the package's page on npm. **It is not published yet, so don't run these commands**: see [Connect your computer](../../../docs/03-connect-your-computer.md) for today's, and [Publish the connector](../../../docs/13-publish-the-connector.md).

<!-- end -->
# nawah-connector

Connects your computer to [Nawah](https://github.com/mi3lix9/nawah), an open-source chat app where people and Bots work together. Your Bots then run as agents in [T3 Code](https://t3.codes) on this computer.

## What it can do on your computer

Read this before you connect.

- **Bots run here as T3 Code agents.** They can read and change files, run commands and use the network, with your user's rights. How much they do without asking is each Bot's permission mode, which you choose in Nawah. In "Full access" a Bot asks nothing.
- **Whoever may talk to your Bot can give it work.** That can include other people in your Groups, if you let them.
- **The Nawah server sends the work.** Connect only to a server you trust. Bots' answers, their steps, and files they share go to that server.
- **It gets its own T3 Code session**, which may read and start work in T3 Code and change its settings. It uses that to add Nawah's tools for the Bots' agents, and to hide Bots' threads from T3 Code's lists.
- It only dials out. It opens no port on your computer.

## Connect

You need [Node](https://nodejs.org) 22 or later (Bun works too), and T3 Code open on this computer, with its `t3` command.

1. In Nawah, open **Settings → My computers** and ask for the command. It holds a code that works once, for 10 minutes.
2. Paste it into a terminal on this computer:

   ```sh
   npx -y nawah-connector@latest connect https://your-nawah-server ABCD-1234-EFGH
   ```

3. Leave the terminal open. Your computer shows up in Nawah within seconds.

If it was closed, start it again with `npx -y nawah-connector@latest start`. No new code is needed.

| Command | What it does |
|---|---|
| `connect <url> <code>` | Connects this computer, then starts. `--no-start` only connects |
| `start` | Starts it again. It reconnects by itself when the network drops |
| `status` | Shows the server, T3 Code, and whether T3 Code accepts the connection |
| `install-service` | Starts it with your computer (below) |
| `forget` | Deletes the connection from this computer |

## Start it with your computer

```sh
npx -y nawah-connector@latest install-service
```

- **Linux:** this writes a systemd user service and prints the commands that turn it on.
- **macOS:** this prints a launchd file, and says where to save it and how to load it.
- **Windows:** not supported yet. Run `start` and leave the window open.

The service uses the Node it was installed with. If you move or replace that Node, run `install-service` again.

## Update

```sh
npx -y nawah-connector@latest start
```

`@latest` gets the newest version each time. Stop the old one first (Ctrl C). With the service on Linux:

```sh
npx -y nawah-connector@latest install-service
systemctl --user restart nawah-connector
```

On macOS, run `install-service` again, then `launchctl unload` and `launchctl load` the file.

An older version keeps working with a newer server, and the other way round. When a Bot needs something your version doesn't have, Nawah asks you to update.

## Disconnect and remove

1. If you turned the service on, turn it off:
   - Linux: `systemctl --user disable --now nawah-connector`, then delete `~/.config/systemd/user/nawah-connector.service`.
   - macOS: `launchctl unload ~/Library/LaunchAgents/app.nawah.connector.plist`, then delete that file.
2. With T3 Code open, run `npx -y nawah-connector@latest forget`. It takes Nawah's tools out of T3 Code, ends its T3 Code session and deletes the saved connection.
3. In Nawah, remove the computer under **Settings → My computers**. This alone also stops all access, even if you can't reach the computer.
4. Delete the folders below, if you don't want the Bots' own files.

## Where it keeps files

| Path | What |
|---|---|
| `~/.config/nawah/connector.json` | The server's address and the keys for Nawah and T3 Code. Keep it private. On Linux and macOS only your user can read it |
| `~/.config/nawah/nawah-connector.mjs` | A copy of this program for T3 Code and the service, when you use `npx` |
| `~/.nawah/bots/` | One folder for each Bot that has its own |

`XDG_CONFIG_HOME` moves the first two. `NAWAH_CONNECTOR_CONFIG` names another file for the connection.

## Licence

MIT. The packages inside it are listed in `THIRD_PARTY_LICENSES`.
