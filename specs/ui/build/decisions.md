# Decisions

Taken 2026-12-26. Each can be changed later.

| # | Question | Decided | Needs the server |
|---|---|---|---|
| 1 | Search messages in every chat | Yes | new call |
| 2 | Join with only a name | No: email and password stay | – |
| 3 | A level for each chat: All, Mentions, Nothing | Yes | new field |
| 4 | Personal invite link that opens a chat with me | Yes | new call |
| 5 | Welcome slides | the app's own bubbles instead of the animations | – |
| 6 | Deleted Group | recoverable for 30 days | new |
| 7 | Strangers ask before they chat | Yes, on top of "Who can message me" | new |
| 8 | Row menus on touch | in the chat's or Room's own menu and "Select chats"; the button shows on hover and focus | – |
| 9 | "Always allow" asks what it covers | Yes, second step; rules stay as wide as the server allows | wider rules later |
| 10 | Joining a Channel asks where it shows | Yes | – |
| 11 | Name | "Do not disturb", never "Quiet" | end time later |
| 12 | "My account" row in each chat's menu | Yes | – |
| 13 | Server settings | read-only page | later |
| 14 | A Group starts with `general` | Yes, no question | – |
| 15 | Role starting points | Yes | – |
| 16 | Too-long message | "Send as two" | – |
| 17 | Stickers send on one tap | Yes | – |
| 18 | Story reactions | five emojis visible | – |
| 19 | Tapping a contact | opens the Chat | – |
| 20 | New Bot starts with "What should your Bot do?" | Yes | – |
| 21 | Connections in Bot settings and Group settings | Yes, only Group admins change them | – |
| 22 | Custom status text hidden from people who may not see my presence | Yes | small fix |
| 23 | Swipes in the chat list | on a row: acts on that row (read, pin, mute); on the Folder tabs: changes Folder | – |
| 24 | The arrow on the closed list's strip | reopens the list and keeps the open chat | – |


A choice that needs the server is left out of a screen until its server part is on `main`. A screen never shows a control that does nothing.

## Left for each area

- **Chat list and shell:** decision 24 (`features/shell/TabHeader.tsx` calls `backToChats`; give it its own label and a test). A cold start
  offline shows the chats, never the signed-out welcome. No raw route names in headers. Check on Android: dragging the list and Thread
  width, read receipts of a covered chat, ending a selection with Back, rows stretched for two frames when a window narrows.
- **Conversation:** the chat jumps for 5 s after opening at the first unread; "2026. " stays as written instead of becoming a list; day
  dividers; sending while scrolled up scrolls down; message actions reach TalkBack; the list renders only what is near. Keep the
  lifted message over a blur, above the message sheet. A link to one Post (`/t/<id>`) needs a web screen.
- **Composer:** grows with the text; unsent text and messages survive a restart; the attach tabs have names.
- **Contacts:** people past the first 100 can be reached and found.
- **Settings:** "My account" has a Notifications switch, so it is 3 taps from a chat; one Do not disturb row and page; one Blocked page;
  focus returns to its button after a sheet closes.
- **Bots:** focus ring on search boxes; Tab reaches `<select>` in windows.
- **Channels:** the main "Message" button on a profile must be readable.

## Differences kept

Taken while the shipped screens were compared with their mockups (2026-12-28).

| Screen | Difference | Why |
|---|---|---|
| Details of a Room | each Member has "…" in place of the chevron, and the owner and admins are marked | its menu needs a visible button (SPEC §1.3) |
| Details of a Room | a role with "Show these people together" keeps its own heading | the setting promises it |
| Details of a person | Tell me about, Status, Joined and Remove from Contacts under the Groups | the app does it today; nothing is lost |
| Menus | Mark as read only while something is unread; Tell me about after Mute | no control that does nothing; decision 3 |
| A Thread on a phone | the Search of its chat in the bar, and My account in "Thread actions"; the mockup has neither | another chat in two taps, my status, notifications and theme in three (F2, F6) |
| Pages of Group settings on a phone | my photo where the mockup has Search | the same three taps; Search is on the list of the pages, one Back away |
| Server settings | no "Stay signed in for" | the server doesn't tell it |
| A chat that loads | its photo and name; no buttons and no message box yet | what I may do there comes with the chat |
| A rule between two places | "Stop after" is a list in a box | as every other choice of a time |
| Notifications | no "Sounds in the app" | the app has none of its own |
| The search of Settings, of Group settings and of the Feed | under what the field is for, chats and Rooms with those words | another chat or Room in two taps from there (F2); before typing nothing is added, those pages are full |
| Places | "Saved on this phone" in the phone app only | a browser can't watch for places |
| A task that runs once | day and time are the same control as in the other kinds of start | one way to say when |
| A Channel just joined | a notice says it, not a line among the Posts | the Posts are the same for everybody |
| Edit Folder | a Save button; chats never in it, Topics, "only Contacts" and every Channel behind More choices | one save for the whole form; nothing is lost |
| Search in one chat | with Photos, Files or Links the words are looked for on the device, page by page | `messages.search` has no kind |
| A Group's Bots | a page of Group settings, not a window | it is one of its pages, with the same Back |
| Share as template | GitHub is a third answer; category, licence, first task and the file are behind More choices | nothing is lost |
| Delete my photos | "Only this photo" under the main button | one photo of an album can go alone today |
| Connect a computer | "until 12:15" in place of "for 10 minutes" | the server says when it ends |

### All 446 mockups, at 390 and 1440

Each one was put beside the app. What still differs, by kind:

| Kind | Why it stays |
|---|---|
| The app has more: rows, a second answer, ideas, a drawing | what it does today is not lost (SPEC §6) |
| A page of Settings or of Group settings instead of a sheet; a Bot's task or a visitor's question in a Thread | it has an address and one place; that is how the server keeps it |
| A step, a number or a switch the mockup has | the server gives none: steps of past turns, a count of unread messages in a Room, the quality of photos, when a computer was last on, one answer for who sees my Stories |
| The camera, the last photos, sample chats, saving where I am, Share | phone only, or only where the browser has it |
| Album tiles keep each photo's own shape; the command of an Approval is always shown; a photo's Delete also has "Only this photo" | on purpose |
| Folding phones | One 3.11.1 reports no fold (SPEC §2) |
| Buttons in a message, a helper app for computers, asking in a chat with somebody else's Bot | not there yet |


### What a screen reader is told

One hidden region says what comes into the open chat (`apps/one/src/features/announce`); on a phone TalkBack and VoiceOver are told
directly, since One 3.11.1 has no live region. It says somebody else's message ("Hussein: Dinner at eight?"), several within 0.7 s as
"3 new messages", a Bot's answer once it is whole, and what a Bot asks. Not: what was loaded, my own messages, another chat.
Said elsewhere, and so not there: a message that wasn't sent (the alert under it), Undo and other results (the notices), who is typing
(the bar over a chat; in a Thread the line under it), that a Bot works (its bar), that its computer is off (the card). The steps of
a turn, "needs you" in the Bot's bar and somebody else's waiting card are seen, not said: the region says them.

After "Long message" closes, the focus is in the message box, not on the "+" that led there: the words are there now.
