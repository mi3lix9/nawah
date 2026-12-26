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
