# Concepts

Nawah's UI uses one small vocabulary. These are the words, and what they mean in the code.

## 📖 Vocabulary

| Word | Meaning |
|---|---|
| **Chat** | A conversation between exactly two people. Opening a chat with someone reuses the existing one |
| **Group** | People and Bots with a name, an optional photo, Sections and rooms. Has an owner, admins and members. With one room it opens straight into it, like a group chat, and shows the rooms sidebar once it has a second |
| **Room** | A chat inside a Group. Room names use `a-z`, `0-9` and `-` |
| **Section** | A heading that arranges rooms in a Group |
| **Thread** | Replies to one message, shown on the side. Threads are one level deep |
| **Reply** | A message in a thread. With **Also send to room** it shows in the main flow too |
| **Bot** | A T3 Code agent that runs on its owner's computer. Has a handle, so you can `@mention` it |
| **Member** | A person or a Bot in a Group |
| **Approval** | A Bot's request to run a tool, decided by its owner |
| **Inbox** | Your mentions, replies to you, approvals and invites in one list |

A **Bot chat** is the one-to-one conversation between a person and a Bot. In v0, only the Bot's owner can open one.

Messages are Markdown up to 8,000 characters (headings, bold, italic, code, links, lists, task lists, quotes, tables), rendered by Nawah and never as HTML. The composer styles Markdown as you type, and has a format menu on selected text and a full editor.

My messages sit on the right in bubbles, others on the left with their avatar and name.

A thread root can have a name. Anyone in the conversation can rename it.

**Select** in a message's menu (on a phone: long press) picks messages in that flow, then lets you:

| Action | What it does |
|---|---|
| Copy | Copies them oldest first, each as `Name, time:` and its text |
| Forward | Sends copies to a Chat or Room you pick. "Show sender names" labels each copy "Forwarded from Name"; "Hide sender names" sends plain copies. A copy notifies no one, so its @mentions don't ping again |
| Delete | Shown only when you may delete every selected message |

Forward is also in a single message's menu. Approvals, Bot steps, HTML pages and replies still being written can't be selected.

## 🟢 Status

| Who | States |
|---|---|
| People | online, away, do not disturb, offline, plus an optional custom status (emoji, text, "clear after") |
| Bots | **idle**, **working** (a turn is running), **needs you** (an approval is pending), **off** (the owner's computer is not connected) |

## 🔁 How a Bot turn works

```mermaid
sequenceDiagram
  participant P as Person
  participant S as Nawah server
  participant K as Connector
  participant T as T3 Code
  P->>S: message (Bot chat, or @bot in a room)
  S->>S: queue a turn, thread root = the message
  S->>K: StartTurn (project, text)
  K->>T: create or reuse the T3 thread, send the message
  T-->>K: reply text, tool steps
  K-->>S: Text, Step events
  S-->>P: reply streams into the thread
  T-->>K: permission request
  K-->>S: ApprovalRequested
  S-->>P: approval card (owner only)
  P->>S: Allow once · Always allow · Deny
  S->>K: Respond
  K->>T: accept · acceptAlways · decline
  T-->>K: done
  K-->>S: Completed
```

Rules of a turn:

- **Bots always answer in a thread.** A Bot never writes in the main flow of a chat or room.
- **One Nawah thread is one T3 thread.** The first turn creates the T3 thread, later turns in the same Nawah thread continue it. A new top-level message in a Bot chat starts a new Nawah thread, so a new T3 thread with fresh context.
- **One turn at a time per Bot.** Later triggers wait in a queue.
- **The reply is one message** that grows as text arrives. Each tool step is a compact message in the same thread, grouped under the reply. An approval card sits in the same thread.
- **Context.** In a Bot chat, T3 keeps the history, so Nawah sends only your message. In a room, a turn includes up to 20 recent messages the Bot missed, as `name: text` lines.
- **Offline.** If the computer is not connected, the Bot is **off**, and its triggers wait. They run when the connector is back.

## 🔐 Who can do what

| Action | Who |
|---|---|
| Trigger a Bot with an `@mention` | Any member of a conversation the Bot is in (v0 has no Bot permission system) |
| Open a Bot chat | The Bot's owner |
| See and decide approvals | The Bot's owner |
| Edit a message | Its author |
| Delete a message | Its author, or a Group admin |
| Hand over a Group or Channel | Its owner, to a person in it |
| Delete an account | The person, with their password. Groups and Channels with others in them need a new owner first |
| Forward a message | Anyone in both its conversation and the target |
| Create, update or delete a Bot, or link a computer | The owner |

Next: [Connect your computer](03-connect-your-computer.md), [Bots and threads](04-bots-and-threads.md)
