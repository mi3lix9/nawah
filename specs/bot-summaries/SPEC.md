# Bot summaries: private Bot messages, Topics, Now line, Quiet until

A Bot reads a busy chat once. Each person then gets what matters to them, where they already look, in a message only they can see.

**Builds on `specs/bot-model/SPEC.md` and `specs/server-owner/SPEC.md`, and is stacked on both until they merge; it merges after them.** Where this disagrees with either, they win. Bot-model's rules for wire compatibility (§0) apply to every part here.

| Part | Scope |
|---|---|
| 1 · Private messages | A Bot message one person sees |
| 2 · Readings in Groups | Topics at the unread line, the Now line, settings |
| 3 · Your own Bot reads for you | DMs and channels you choose, by chat or by folder |
| 4 · Quiet until | Push notifications, then exceptions to mute |
| 5 · Loose ends and the daily story | Promises, morning plan, evening recap |
| 6 · Channel stories | A channel's Bot sums up its day as a story for every subscriber |
| 7 · Ripple | Times that no longer match |

One pull request per part, except parts 1 and 2, which ship together: private messages have nothing to show alone. Screens are mocked up and approved before they are built.

Migrations: 0051 (summaries) and 0052 (push). They ship together: the migrator skips a number below the last one it ran.

Contracts for every part: `packages/contracts/src/summaries.ts` (`SummaryRpcs`, a group of its own on the same socket).

## 0 · What bot-model decides for us

| Bot-model rule | What it means here |
|---|---|
| A Bot runs only on its owner's computer | Readings run there and use the owner's plan, so only the owner can turn them on. Computer off: no new readings, and the chat works as it does today. |
| "Just me" Bots stay out of Groups | A personal Bot never reads a Group, not even for its owner. Group readings come only from a Bot that is in that Group (One Group or Everywhere). |
| Notes never cross places | One Bot turn never sees two places. Whatever combines places (daily story, Ripple) is done by the server from stored items, without a Bot. |
| Text by other people never raises a Bot's power | A reading is a wake with someone else's payload: Ask mode, no notes, a fresh T3 thread. |
| Settings per Group live in `bot_places` | The owner's summary settings go in "In each Group", with "Same as Bot" and "Custom". No second settings page. |
| Group admins may limit a Bot, never raise it | An admin (`ManageBots`) can turn summaries off for the Group, not on. |
| A Group Bot that is removed goes back to its owner | Its readings and private messages in that Group are deleted, and summaries there start off if it returns. |

**One addition to bot-model's table (owner, 2026-12-23):** *Read for me*. A person can let their own Bot ("Just me" or "Everywhere") read the DMs and channels they choose (§3). The Bot doesn't join and can't post there, and the results are visible only to that person. Never Groups. This isn't guest mode and doesn't change `guestAccess`.

### What the server owner's settings decide

- `NAWAH_SUMMARIES`: `on` (default), `groups` (nobody's own Bot reads DMs or channels for them) or `off`. The same default in a workspace. Enforced in the service and carried in `ServerRules`, with a decoding default.
- **Channels off** (a workspace's default): no channel readings and no channel stories.
- **Stories off** (a workspace's default): no channel stories. There is no story row either, so the daily story opens from one line at the top of the chat list (Home in a workspace). Same viewer, same content.
- **`NAWAH_KEEP_MESSAGES_DAYS`:** private messages and items are deleted with the messages they came from, so a summary never outlives its source.
- **Someone removed from the workspace** loses their private messages and settings here.

## 1 · Private messages

After Telegram's ephemeral messages (Bot API 10.2), but kept until closed and delivered to people who were offline.

- `private_messages`: `id`, `conversation_id`, `bot_id`, `person_id`, `kind`, `content`, `after_seq`, `created_at`, `closed_at`. It is **not** a column on `messages`: search, unread counts, receipts, exports, pins and Bot context all read `messages`, and one missed filter would leak a private message.
- Only `person_id` can read or close one. They need access to the conversation each time; losing access hides it.
- They never count as unread, and can't be forwarded, pinned, reacted to or quoted.
- `privateMessages.list`, `.close` and `.subscribe`. The live stream is an RPC of its own, so an installed app that doesn't know it never receives an event it can't decode. On a server without it, the app shows nothing.
- **Follow-ups** ("Ask about this") are private both ways. Each runs as a turn of that person, at their level and mode in the Group, in a T3 thread of its own for that person and Bot. It gets only messages that person can read.
- A question goes only to the Bot it was written to: it is refused when another Bot reads the Group by then, also when that changes while it waits. Sent again with the same `clientId` it is the same question. Closing one that waits cancels it.
- A follow-up can't run commands or act: using any tool or asking for an approval ends it as failed (§2). Otherwise its approval card would show a private question in the Group's main room.
- The Bot's owner can see follow-ups in T3 on their computer. The first follow-up to each Bot says: "<Owner> runs this Bot and can see what you ask it."

## 2 · Readings

**One reading per conversation** (a room, a DM), never per person.

- Starts when at least `min_messages` (default 30) are new since the last reading and nobody has written for 10 minutes, at most `max_per_day` times (default 10). It covers only new messages, plus the open items of the last reading.
- One Bot reads per Group. If several could, the owner of the current one or an admin has to turn it off first.
- The turn's final reply is the reading: one JSON object (`ReadingDraft`) with a `now` line and items `{ kind, title, text, people, due, sources }`. `kind`: `needs`, `decided`, `done`, `coming`, `fyi`. No tool hands it in: in Ask mode T3 would ask for approval of it, and every approval is declined. A reply that isn't that object gets one more try in the same T3 thread. The raw reply is never shown, stored or logged.
- **No tools.** Readings and follow-ups get no Nawah tools. The first command, file change, search, other tool call, approval, question or page stops the turn and discards everything it wrote. They run in folders of their own, not the Bot's: one for each room's readings, and one for each person's follow-ups in a room, so nothing a program remembers per folder reaches another room or person. Once no turn needs its T3 thread any more (a reading is over; a follow-up is closed, a day old, or a message it was told changed), the thread is deleted on the owner's computer, at once or when that computer is back on; the connector deletes only threads in the summaries' own folders. They need a connector that reports everything an agent does (`all-steps`) and deletes threads (`delete-thread`); without it there are no readings, and a follow-up says the owner has to update nawah-connector. A computer that goes away ends the turn: it is never sent again, and the room is read anew.
- The server checks everything: sources must be messages in this conversation and inside this reading, and people must be members. An item without a valid source is dropped. Deleting or editing a source removes the item until the next reading. If any message the reading was given is edited or deleted while it runs, nothing of it is published and the room is due again.
- **Treated as unsafe input.** Messages can contain instructions aimed at the Bot. A reading never runs in a project; "Always allow" rules don't apply, and asking for an approval ends it. Its text is shown as plain text, without links or images. Test that a message asking for a local file gets nothing into a reading.

**Per person, without a Bot.** When someone opens the chat with 30 or more unread, the server takes the items whose sources they haven't read, marks those naming them "Needs you", and shows them as a private message at the unread line. A tap jumps to the source.

**Now line.** Replaces the last-message preview in the chat list with `✦` and the line, until newer messages arrive; then the last message is back.

### Settings

| Who | Where | What |
|---|---|---|
| Bot's owner | Bot settings › In each Group | Summaries (off by default, because they use the owner's plan), start after N messages, most per day, follow-ups by members |
| Group admin | Group settings › Bots | Turn summaries off |
| Each member | On the message, and in the chat's menu | Topics, Now line, daily story; on once the owner turns summaries on |
| Anyone with a Bot | Bot settings › What it reads for me, and each chat's menu | §3 |

Members see in the Group's Bot list that a Bot reads the Group for summaries, and who runs it.

## 3 · Your own Bot reads for you

- One Bot per person does this. The rule is two lists, as in the folder editor: **Reads** and **Never reads**. Both take All DMs, All channels, folders, single chats, and single channels (whole, or some topics).
- Both lists start empty: nothing is read until the person adds something. **Never reads always wins**, whatever else a chat is in.
- A folder means what is in it now. A chat that later joins it, by hand or by type, is included, and the picker says so. Whether the folder hides read or muted chats doesn't matter here.
- **Groups in a folder are skipped**, with a line saying how many; they are read only by a Bot that is in them. Bot Chats are skipped too.
- The picker ends with the result: "Reads 12 DMs and 4 channels". The chat's menu has "Let my Bot read this" and "Never read this", which edit the same lists.
- Checked on the server when each reading starts, so a chat just excluded isn't read. Excluding a chat, or leaving a channel, deletes its readings and private messages.
- **The other person in a DM** sees in the chat's info: "<Name>'s Bot reads this chat for summaries".
- DMs follow §2 (30 messages, then a pause). A channel is read at most once a day, before the daily story, and only if it has new posts. If the channel has a story of its own (§6), its items are used and no Bot reads it again.

## 4 · Quiet until

- Needs push notifications, which Nawah doesn't have. Web push and Android first, with nothing private on the lock screen if the person chooses so. This gets its own spec section before it is built.
- A muted chat may have exceptions: "it's about me", plus up to 200 characters in the person's words.
- Mentions of you and replies to you pass with no AI. For the rest, the Group's Bot checks new messages in batches, at most every 5 minutes, one turn for everyone's exceptions in that chat. The daily limit is separate and set by the owner.
- The person's words go to the Bot, so its owner can read them. The field says so.
- The notification says why it came. "Not useful" on it turns that exception off.

## 5 · Loose ends and the daily story

- Readings also return `promise` items: who, to whom, what, due. The Bot closes one when a later message delivers it.
- The person who promised sees it above the message box in that chat from the next day. `✕` removes it for good. Nobody else is told.
- Before the daily story, one extra reading covers chats that have new messages but fewer than 30.
- **Daily story:** the server builds it from the person's items across chats, morning and evening, at times they set. It is a ring of its own in the story row (a line at the top of the chat list where Stories are off), not a story by a Bot, and only that person has it. No items: nothing shows.
- A Group without a reading Bot isn't in it.

## 6 · Channel stories

- **No settings of their own (owner, 2026-12-23).** A Bot in a channel gets the same settings page as in a Group ("In each Group" lists channels too). Its permissions decide whether it may publish and whether it asks first; its instructions decide what goes in.
- This extends bot-model's `bot_places` to channels: modes, `instructions`, `notes`, and two permissions for a channel, "Write posts" and "Publish stories" (off until its owner turns it on). "Ask me before it publishes" is the `proactivePost` gate, "Same as Bot" unless set here. A held story waits as an Approval in the owner's Inbox. Agree this with the bot-model work before building.
- When: an ordinary automation of the Bot with the channel as its target, e.g. daily at 18:00. Only a Bot that is an admin of the channel, so only an "Everywhere" Bot.
- One reading a day for all subscribers, skipped when there are no new posts. Up to 6 pages, each linking to its post.
- Published as the channel, marked "Made by <Bot>". Any channel admin can delete it at any moment.
- It reads posts only, never comments, and every topic. A subscriber who follows some topics sees only pages from those; no pages left, no ring.
- 24 hours, in the story row. Hiding a channel's stories, or turning Stories off, works as for people.
- `StoryOwner` gets no new `channel` tag: an installed app couldn't decode it. Channel stories come from an RPC of their own.
- This changes an earlier decision (stories, 2026-12-20: no stories by Bots), for channels only. People's and Groups' stories stay as they are.

## 7 · Ripple

- Dates and times only. The server compares `coming` items across the chats one person can read; no Bot sees two chats at once.
- Shown only to the person who wrote the change, about something they told someone else. It is signed Nawah, not a Bot. Nothing is sent until they tap, and the text can be edited first.
- Built only if readings prove accurate in parts 2 and 5: before it starts, the owner looks at a week of real readings from their own Group.

## Dropped

Flash cards, and zooming a chat by gesture.

## Tests

- Reads and Never reads: every mix of all, folder, chat and topic; a chat that moves between folders; Groups in a folder; excluding during a reading.
- A channel story shows a subscriber only the topics they follow.
- A private message never appears for anyone else: list, search, unread, receipts, Bot context, export, the live stream.
- Every kind of Bot against reading a Group and a DM.
- A member who lost access to a room sees none of its items, in the chat or in the daily story.
- A reading: approvals end it, no notes, rules ignored, invalid sources dropped, hostile messages, any tool use discards it, a source deleted while it runs.
- `NAWAH_SUMMARIES` in each value, Stories off, and messages deleted by age.
- An older app and an older server, each with the new other side.

## Owner decisions (2026-12-23)

1. Summaries come from Bots, as messages only one person sees, after Telegram's.
2. The Bot's owner and each person both have control.
3. No zoom gesture; summaries only where there are many messages, to save tokens.
4. This respects the Bot model redesign.
5. A person's own Bot can read DMs. They allow all of them or chosen ones, and can include or exclude chats and folders.
6. Channels too, with automated stories.
7. A Bot in a channel has the same settings as in a Group; its permissions and instructions decide what it publishes.
