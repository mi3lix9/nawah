# Bots and threads

A Bot is a T3 Code project, on one of your computers, with a handle and a name.

## 🤖 Create a Bot

**New → Bot** asks for:

| Field | Notes |
|---|---|
| Computer | One of your linked computers. It must be online to list its projects |
| T3 project | Loaded live from T3 on that computer |
| Handle | `a-z`, `0-9`, `_`, 3 to 30 characters. Unique across people and Bots. This is what people `@mention` |
| Display name | 1 to 60 characters |
| Reply in | `mention` (answers when mentioned) or `mention-or-reply` (also answers replies in a thread where it already answered) |

Only the computer's owner can create a Bot on it. Edit a Bot's name or "reply in" later; delete it from your Bots. Deleting a Bot removes its chat, its Group memberships and its rows. Messages it wrote in rooms stay.

To put a Bot in a Group, use the Group menu → **Add Bot**. Only the owner can.

## 🧵 Bots always answer in a thread

A Bot never writes in the main flow of a chat or a room.

### In a Bot chat

| You do | Result |
|---|---|
| Open the Bot | Its last active thread opens |
| Send a top-level message | It starts a new thread, which is its own T3 thread with fresh context. The Bot answers there |
| Reply inside a thread | The same T3 thread continues, with its full history |
| **New thread** | Starts another thread. Your next message is its root |

### In a room

| Someone does | Result |
|---|---|
| Sends a message that `@mentions` the Bot | A thread starts under that message. The Bot answers there, never in the room |
| Replies in a thread the Bot is in | The same T3 thread continues. Needs `@bot` unless the Bot is set to `mention-or-reply` and already answered in that thread |

The T3 thread starts with a placeholder title, `Nawah · <first 60 characters of the root message> thread 1` (in a room: `Nawah · #<room> · …`). T3 Code then replaces it with a title from the owner's title model, and Nawah shows that as the thread's name. A name a member set always wins over a later T3 title.

Steps and approval cards sit in the same thread as the reply.

## 📡 What you see during a turn

| Piece | Where |
|---|---|
| Reply | One message that grows as text arrives |
| Tool steps | Compact messages under the reply: commands, files, searches, thinking, errors |
| Approval card | In the thread. The owner can decide; others see "Waiting for <owner>". See [Approvals](05-approvals.md) |
| Status | The Bot's header shows idle, working, needs you or off, plus where it runs: "Runs on: <computer> · <project>" |
| Queue | Only one turn runs at a time. Later messages wait their turn, up to 50. Past that the Bot posts "<name> is busy; try again later" in the thread |

## 🛑 Stop

**Stop** appears while a Bot is working. It stops the T3 turn, ends the turn as stopped, and expires any pending approval.

## 📴 When the computer goes offline

| Situation | What happens |
|---|---|
| The connector is not running | The Bot shows **off** and new messages wait. They run once the connector is back |
| The socket drops before T3 started a thread | The turn goes back to the front of the queue and is sent again after reconnecting, into the same reply |
| The connector or the server restarts while an Approval waits | The Approval stays. Answer it once the computer is back. If T3 no longer has the request, the card expires |
| The connector or the server restarts while the Bot works | The turn ends as interrupted, and the reply says so. T3's run is stopped before the next turn starts |
| T3 refuses to start the turn | T3's error text becomes the Bot's reply, and the turn fails |

## 📝 Summaries

A Bot in a Group can read busy rooms for its members. Its owner turns that on in Bot settings › In each Group; it uses the owner's AI plan, within a daily limit.

| What | Who sees it |
|---|---|
| **Topics** at the "new messages" line: what needs you, what was decided, what is coming. A tap opens the message it comes from | Only you |
| **Status line** in the chat list, marked ✦ | Each member |
| **Ask about this**: a question to the Bot and its answer | You, and the Bot's owner on their computer |

Each member turns their own Topics and status line off under Topics › Settings, and an admin turns summaries off for the Group in Group settings › Bots. A reading uses no tools: the first one it tries throws the whole reading away. Its T3 thread, and Claude's own transcript of it, are deleted from the owner's computer once nothing needs them. Forum rooms aren't read. The computer needs an up-to-date `nawah-connector`.

## 🔐 Who can trigger a Bot

In v0, any member of a conversation the Bot is in can trigger it with an `@mention`. Approvals still go to the owner. A real permission system comes later: [Roadmap](12-roadmap.md).

Next: [Approvals](05-approvals.md)
