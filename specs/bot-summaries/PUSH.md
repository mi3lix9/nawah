# Push notifications

Part 4 of [Bot summaries](SPEC.md) needs them: devices, sending, the exceptions to mute that need no AI, the phones, and the relay for servers other people run.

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
- Web push is encrypted for the browser; the push service can't read it. **What a phone gets passes through Google or Apple in readable form**, unless the text is hidden.
- The server's own words ("New message", why it came through a mute) are in the language the phone's app was in when it registered. A browser's service worker translates them itself.

## Devices

- A browser gives its push subscription, a phone its Firebase or Apple token, or its relay address (see Relay). Each belongs to the session that registered it, one per session, at most 20 per person (the oldest goes).
- The device is deleted with its session: signing out, "Sign out other sessions", a new password, an expired session, or being removed from the server. A notification waiting for it goes too.
- Someone else signing in on the same browser takes the address over; nothing waiting for the first person is sent.
- A device the push service reports as gone is deleted.
- `push.devices` lists iPhones only to an app that asks for them (`ios: true`): an app from before them can't read the kind, and would lose the whole list. A phone behind the relay is listed as the phone it is.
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
| Gone (web: 404, 410; Android: `UNREGISTERED`, `SENDER_ID_MISMATCH`; iPhone: 410, `BadDeviceToken`, `DeviceTokenNotForTopic`; relay: 410) | Delete the device |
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

| `APNS_KEY` | iPhone: Apple's `.p8` key, as it is or base64 of it. With `APNS_KEY_ID` and `APNS_TEAM_ID`: all three or none |
| `APNS_TOPIC` | The app's bundle id. Default `app.nawah.one` |
| `APNS_ENVIRONMENT` | `production` (default: TestFlight and the App Store) or `development` (an app run from Xcode) |
| `NAWAH_PUSH_RELAY` | Send to phones through this relay, `https://…`. An app built with the same relay then always uses it, whatever keys this server has |
| `NAWAH_RUN_PUSH_RELAY` | `true`: be a relay for other servers. Needs `FCM_SERVICE_ACCOUNT` or `APNS_KEY` |

Treat the private values as passwords. The Android app must be built with the `google-services.json` of the same Firebase project: with another one, Google answers `SENDER_ID_MISMATCH`, and the server logs that the app needs the relay.

## Phones

**Payload.** One reads an Android message's `data`, so everything is there and there is no `notification` part: `title`, `body`, `channelId` (`messages`), `tag`, `to` (the person's id) and `notice` (`PushNotice` as JSON). An iPhone gets `aps.alert` with `title` and `body`, a sound, `thread-id`, and `notice` beside `aps`; `apns-collapse-id` is a hash of the tag.

**Android shows it itself, also with the app closed.** One's own receiver would add a new notification for every message and use the full app icon. So the app brings a small one, `NawahPushService` (`apps/one/native/android/push`), which hands the message to One with the chat's tag as its identifier. One then does the rest: showing, the tap, clearing. It:

- replaces the chat's older notification;
- shows the one-colour icon;
- drops a message when nobody has notifications on in this app, or when `to` is someone else. So signing out without internet is quiet at once.

**In the app:**

| When | What |
|---|---|
| After the first message a new person sends | Asks, in the bar over the composer. Never at start. Later: Settings › Notifications |
| App open, that chat on screen | Nothing is shown |
| App open, anywhere else; in the background; closed | Shown |
| Tap | Opens the chat, or the thread in it. From the relay: opens the app |
| The chat is read, here or on another device | Its notification goes. Read elsewhere while this app is closed: when the app is next open |
| Sign-out, or another server | The device goes with its session, all notifications go, and the relay address is given up. Without internet it is quiet at once too: Android's service drops what comes, an iPhone is unregistered at Apple, and the relay is told later |

**The build decides** whether an app can: Android with `apps/one/google-services.json` there, an iPhone with `NAWAH_IOS_PUSH=1`. Without them the app never asks. The file is not in Git.

## Relay

Apple and Google take notifications for an app only with the keys of whoever published it. So a server somebody else runs can't reach the app from the stores by itself. It asks the publisher's server, the relay.

1. The app gives its token to the relay it was built with (`ONE_PUBLIC_NAWAH_RELAY`), and gets an **address**: random, and saying nothing.
2. The app gives its server only the address (`push.register`, `relay`). It does so only if the server uses that same relay.
3. To notify, the server sends the address to the relay. **That request has no other field.** The phone shows "Nawah" and "New message", in the app's language.

| Endpoint | Body | Answer |
|---|---|---|
| `POST /api/push-relay/register` | `kind`, `token`, `language`, `address` (the one it has, if any) | `{ address }`: the same one while the token is the same |
| `POST /api/push-relay/send` | `address` | 204 sent · 410 gone · 429 too many, with `retry-after` · 503 try later · 422 refused |
| `POST /api/push-relay/forget` | `address` | 204, also for an unknown one |

- **Limits:** 10 notifications a minute and 500 a day for one address; 600 a minute from one IP; 100,000 a day in all, counting only what Google or Apple took; 300 registrations an hour from one IP (phones on a mobile network share theirs). Days are UTC.
- **It stores** the token, a hash of the address, the language, counts for today, and when the app last came. No server, no person. An address that no app has renewed for 270 days is deleted.
- **It can see**, but doesn't store or log, the asking server's IP address.
- One phone has one address. A new one ends the old one, so a server the person left can't use it any more.
- Everything else (mutes, blocks, Do not disturb, read marks) was already checked by the server that sends.

Without `NAWAH_RUN_PUSH_RELAY` these endpoints don't exist.

## Testing on an iPhone

Needs the paid Apple account. Until then, tests cover the sender against a local HTTP/2 server.

1. developer.apple.com › Identifiers: turn on Push Notifications for `app.nawah.one`. Keys: make one with Apple Push Notifications service, and download the `.p8`. It can be downloaded only once.
2. On the server: `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, and `APNS_ENVIRONMENT=development` for an app from Xcode. Start it; `push.server` then says `ios: true`.
3. Build with `NAWAH_IOS_PUSH=1` (and `NAWAH_IOS_PUSH_ENVIRONMENT=production` for TestFlight) and the team's id. Install it on a real iPhone.
4. Sign up as a new person, send a first message, choose Turn on, and allow it. Settings › Notifications says it is on for this device.
5. From another account, send a message with the app: in another chat, in the background, and closed. Each shows once. With that chat on screen, nothing shows.
6. Send three to one chat, more than 5 seconds apart: one notification, with the count.
7. Tap one from each state: its chat opens. Do it for a reply in a thread too.
8. Read the chat: its notification goes. Turn on "Hide names and text": only "Nawah" and "New message". Mute the chat: nothing.
9. Sign out, and send again: nothing.
10. Repeat 4 and 5 on a second server with `NAWAH_PUSH_RELAY` set to the first: "Nawah", "New message".
11. Switch to `APNS_ENVIRONMENT=production` and repeat 4 and 5 with the TestFlight app.

## Apps

`PushRpcs` (`packages/contracts/src/push.ts`), on the same socket. What the server needs from them:

- Call `push.register` at every start. If `webKey` changed, unsubscribe first and subscribe with the new key.
- Move the read mark only while the chat is on screen: page visible, app in front. Otherwise a forgotten tab keeps the phone quiet.
- **Send the read mark again when a Bot's reply on screen is finished** (`streaming` goes from true to false): `conversations.markRead` with the newest `seq` on screen, or `threads.markRead`. Repeating the `seq` of the last mark is right when nothing newer came: the server then keeps the new time. A `seq` below the person's mark changes nothing. Without it, whoever watches the reply finish is notified of it.
- Show a notice with its `tag`, and use `reason`, `muted` and `hidden` to say things in the person's language. A phone says its `language` when it registers instead.
- Read `push.server` first: a phone registers a relay address when `relay` is the app's own relay, else its own token when the server has keys (`android`, `ios`).
- "Not useful" turns that exception off with `muteExceptions.set`.
