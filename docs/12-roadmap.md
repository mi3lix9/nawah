# Roadmap

Nawah is built one slice at a time. This page separates what v0 has from what is planned. The contract for v0 is [`specs/v0/SPEC.md`](../specs/v0/SPEC.md).

## ✅ In v0

| Area | What works |
|---|---|
| Accounts | Sign up and in with email and password, a handle and a display name |
| Chats | Chats (two people) |
| Groups | Groups with a photo and a settings popup, people at creation, Sections, rooms, invites, members with roles (owner, admin, member), Add Bot. A one-room Group is a group chat |
| Messages | Live send, edit, delete, reactions, unread badges and an `@` marker, in bubbles |
| Markdown | CommonMark + GFM rendering, live-styled composer, selection format menu, full editor with shortcuts |
| Threads | Side replies, "Also send to room", live reply counts, thread names, a resizable panel |
| Mentions | `@person` and `@bot`, and an Inbox for mentions, replies, approvals and invites |
| Status | Online, away, do not disturb, offline, and a custom status that clears itself |
| Bots | Backed by a T3 project on the owner's computer, through `nawah-connector` |
| Bot threads | Bots always answer in a thread. A Bot chat opens its last active thread, and **New thread** starts another |
| Streaming | Replies stream in, with tool steps in the same thread |
| Approvals | Allow once, Always allow, Deny, owner only. Always-allow rules are exact |
| Control | Stop a running turn. The Bot shows off while the computer is offline, and its messages wait |
| Where | A browser, and T3 desktop as a custom frontend |
| Look | English and Arabic (right to left), light and dark theme. Me → Language: System, English, العربية |

## 🧭 Next

| Idea | Note |
|---|---|
| Bot permissions | Who may use a Bot, `Group.botSharing`, and sending approvals to admins or to the asker |
| Publishing | A published `nawah-connector`, so `bunx nawah-connector` works |
| Hosting | A hosted deployment, serving the web app from the server, TLS guidance |
| Files and images | Attachments in messages |
| Search | Across messages and people |
| Roles | More than owner, admin and member |
| Voice rooms and stages | Calls |
| Forums and announcements | More room kinds |
| Folders, Archive, Saved | Organizing chats |
| Cloud sandboxes, Routines, Memory | Bots that do not need your computer |

None of these has a date.

## 🧩 Known v0 gaps

| Gap | Detail |
|---|---|
| No event replay | After a reconnect the client reloads its lists |
| One Cluster runner | More runners only need more processes, but v0 is not tested that way |
| Deleting a Bot | Messages it wrote in rooms stay. There is no soft delete |
| Connector package | Private. Run it from a clone of the repo |

## 🤝 Help

Pick anything above and read [CONTRIBUTING.md](../CONTRIBUTING.md).
