# Push notifications

Part 4 of [Bot summaries](SPEC.md) needs them. This is the server side: devices, sending, and the exceptions to mute that need no AI.

## Who is notified

| What happens | Who | Reason |
|---|---|---|
| A message in a Chat or a Bot Chat, in its threads too | The other person | `message` |
| An @mention, also through `@everyone`, `@room` or a role | Whoever it names | `mention` |
| A reply that quotes you, or a reply in a thread you started | You | `reply` |
| Any other message in a Room | Everyone it is unread for today: the Room's people for its main flow, a thread's followers for a reply | `message` |
| A Bot needs an approval | The Bot's owner | `approval` |
| A reading found something in a muted chat (SPEC §4) | One person | `about-me`, `words` |

- Mentions and replies are exactly the ones the Inbox gets. In a Channel only they notify; posts don't.
- Only what people and Bots say counts, never steps, approval cards or notices. A Bot's reply notifies when it is finished, however long that took, not while it is being written. One that **failed** notifies too. One that **somebody stopped** (or whose Bot was deleted), or that was **interrupted**, doesn't: by a server restart, or because the owner's computer went offline. The last two can't be told apart, since a server that stops closes the computers' connections first.
- Not in this version: invites, requests to use a Bot, "Notify members" on a pin, stories, reactions.

**Never notified:**

- the author, for their own message;
- someone who already read it. Sending waits 5 seconds and then looks at the read mark, so a chat open on any device stays quiet everywhere. Apps must move the read mark only while the chat is really on screen (see Apps). A mark made while a Bot's reply was still being written doesn't count as reading it (see below);
- someone who can't read it any more. Access is checked again when it is sent: membership of the chat, the topics of a Channel, the workspace. A deleted message is not sent, and an edited one shows its new text;
- someone who blocked the author;
- for an approval: once it is answered, expired or read in the Inbox.

**Being online holds nothing back.** A forgotten browser tab looks online for days, so neither presence nor an open connection counts as having seen a message: only the read mark does. Do not disturb still applies.

### A Bot reply that was on screen while it was written

The app marks a reply read when it appears, still empty, and sends no second mark when the text is there. So the server keeps when a mark was made (`read_at`) and when a reply was finished (`messages.finished_at`), and for notifications a mark from before the finish is not a read.

The read mark itself still moves, as before. Holding it back until the reply is finished was the other way, and is worse: an app that is already installed never marks again, so its chat would keep an unread badge that nothing clears, and while a Bot writes in a Room nobody's later messages there could show as read. Unread badges, read receipts and "read by" don't change.

The cost: someone who watches a reply being finished in an app that doesn't mark it again gets a notification for it. An extra one is better than a lost one, and new apps mark again (see Apps).

## Mute

A muted Chat, Group or Channel is quiet, except for its **exceptions** (`MuteExceptions`, kept when the mute ends):

- `mentions`: mentions of me and replies to me. Until someone chooses, it is **on for Groups and Channels and off for Chats and Bot Chats**: muting one person means quiet.
- `aboutMe` and `words`: off until set. A Bot's reading checks them, then calls `PushService.notify`. The server drops it unless the chat is muted, that exception is on, and the person hasn't been notified of the same message for a mention or reply.

A Room or one thread can be muted too (`chats.mute`). They have no exceptions of their own: the Group's hold for them. A muted thread doesn't hold back a reply also sent to the Room.

A mute doesn't stop approvals.

## Level

A Chat, Bot Chat, Group or Room has a level (`chats.setLevel`): `all` (the default), `mentions` or `nothing`. A Room follows its Group until it has its own. `NotifyLevel` in `packages/contracts` says what each does to notifications and badges. The level is checked with the mute, at both moments: a message has to pass both. A reading's finding passes `mentions` (the person asked for it by name), never `nothing`. Approvals pass every level.

## Do not disturb

Nothing is sent while Do not disturb is on, whether set by hand or by a status rule, and nothing is sent later for it: it is all unread in the app.

## On the lock screen

- A Chat: the person's name and the text. A Room: "Group · Room", then "Name: text". Text is cut at 240 characters. An unsigned Channel post never names its author.
- More than one unread message in the chat: the number follows the title, "Product team · general (4)".
- Through a mute, it says why.
- **Hide the text** (one setting for all my devices): "Nawah" and "New message", with no names and no text. The text then never leaves the server.
- Web push is encrypted for the browser; the push service can't read it. **Android messages pass through Google in readable form**, unless the text is hidden.

## Devices

- A browser gives its push subscription, the Android app its Firebase token. Each belongs to the session that registered it, one per session, at most 20 per person (the oldest goes).
- The device is deleted with its session: signing out, "Sign out other sessions", a new password, an expired session, or being removed from the server. A notification waiting for it goes too.
- Someone else signing in on the same browser takes the address over; nothing waiting for the first person is sent.
- A device the push service reports as gone is deleted.
- **A web push address comes from the user, so it is not trusted.** Only `https` on the normal port, a host name with a dot (no IP address, `localhost`, `.local` or `.internal`), no user or password. At each send every address the name resolves to must be public, the connection goes to the address that was checked, and redirects aren't followed.

## Sending

1. The transaction that stores a message or an approval also writes one row to `push_events`. Nothing else happens there.
2. A worker (one in the cluster, every 2 seconds) turns it into one row per device in `push_deliveries`, due 5 seconds later. The key is device and chat, so more messages of the same chat join the row. Each one starts the 5 seconds again, but the first never waits more than 30 seconds in all.
3. When it is due, the worker checks every rule above again, for each message the row covers, and sends the best one that still qualifies: a mention or reply before a plain message, then the newest. So a message that was deleted or read never takes an earlier unread one with it. The row lists the exact messages it covers, so each is told once: one that is taken up during a send stays in the row for the next, whenever it was written.
4. The device shows one notification per chat, because the tag is the chat.

A Bot's reply writes its `push_events` row when it is finished, in the transaction that stores its last text.

**One slow push service doesn't hold up the others.** Taking up new messages and sending are two loops that don't wait for each other, and one goes on when the other fails. Sending takes 50 due notifications at a time, at most 3 for one person, 16 at once, and gives each request 10 seconds, looking up its name included. When the server stops, a request in progress is cut short and sent again 2 minutes later; an answer that has come is always written down.

Both tables are in Postgres, so a restart loses nothing. After a crash in the middle of a send, the notification may come twice, never not at all.

| The push service says | What we do |
|---|---|
| Accepted | Delete the row |
| Gone (web: 404, 410; Android: `UNREGISTERED`, `SENDER_ID_MISMATCH`) | Delete the device |
| Busy or broken (429, 5xx, no connection) | Try again after 30 s, 2 min, 8 min and 32 min, or later if it says so (at most 1 hour); 5 tries, then drop it. A new message in that chat gives it new tries, also when it comes during a send, but never makes it sooner |
| Anything else | Drop it and log the status |

A notification older than 12 hours is dropped. Logs carry device ids and statuses, never an address, a name or text.

## Settings for the server owner

All unset: the server starts normally, push is off, and `push.server` says so. A wrong value stops the start and names the variable, never its value.

| Variable | What |
|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | The server's web push keys (base64url). Make them once: `bun apps/server/src/push/vapidKeys.ts` prints a pair. Changing them ends every web subscription until each browser subscribes again |
| `VAPID_SUBJECT` | `mailto:` or `https:` address where a push service can reach the owner. Required with the keys |
| `FCM_SERVICE_ACCOUNT` | Android: the service account key file of your own Firebase project, as JSON or base64 of it. Firebase console › Project settings › Service accounts › Generate new private key, with the Firebase Cloud Messaging API (V1) on |

Treat both private values as passwords. The Android app must be built with the `google-services.json` of the same Firebase project.

## Apps

`PushRpcs` (`packages/contracts/src/push.ts`), on the same socket. What the server needs from them:

- Call `push.register` at every start. If `webKey` changed, unsubscribe first and subscribe with the new key.
- Move the read mark only while the chat is on screen: page visible, app in front. Otherwise a forgotten tab keeps the phone quiet.
- **Send the read mark again when a Bot's reply on screen is finished** (`streaming` goes from true to false): `conversations.markRead` with the newest `seq` on screen, or `threads.markRead`. Repeating the `seq` of the last mark is right when nothing newer came: the server then keeps the new time. A `seq` below the person's mark changes nothing. Without it, whoever watches the reply finish is notified of it.
- Show a notice with its `tag`, and use `reason`, `muted` and `hidden` to say things in the person's language.
- "Not useful" turns that exception off with `muteExceptions.set`.
