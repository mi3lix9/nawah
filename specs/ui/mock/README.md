# The prototype of the rebuilt interface

One clickable app, drawn on one kit. The real app is built from it and compared with it. Every name, chat and server in it is made up.

## Open and build

| What | How |
|---|---|
| Look at it | open `prototype.html` in any browser: one file, no network. Pick an area, a screen, a window size, light or dark, English or Arabic. The arrows go through every screen |
| The app alone | `dist.html?<address>`; it follows the real window |
| Build | `bun thread.ts` writes `dist.html` and `prototype.html` (stops above 3 MB). `bun build.ts` writes only `dist.html` |
| This file | `bun readme.ts` |

Tokens, themes, name colours and icons are the app's own, from `packages/ui/src`. Icons the app lacks are in `kit-icons.js`.

## Files

| File | Holds | Component names in SPEC §5 |
|---|---|---|
| `kit.js` | state, words, layout, panes, sheets, focus, the message bar, keyboard | `Sheet`, `Menu`, `Toast`, `Photo`, `Badge`, `BotTag`, `IconButton`, `SearchPill` |
| `kit-pieces.js` | `Row Group Radios Seg Swatches Field Find Head Foot Btn Confirm Empty Failed Sk Note Page Kebab` | `Row`, `RowGroup`, `Section`, `Switch`, `Choice`, `Check`, `Segmented`, `Field`, `Button`, `Confirm`, `Empty`, `Failed`, `Skeleton`, `PageHeader` |
| `kit-talk.js` | one bubble, one composer, one conversation, one side conversation | `Capsule` (`head`) |
| `kit-art.js` | demo pictures and stickers | |
| `kit.css` | the look of all of the above; no token is set here | |
| `screens/*` | each area's own screens | |
| `entries.json` | every screen: id, name, address, area, what it replaces | |

An area adds `SCREENS`, `SHEETS` and `ACTIONS`; `SECOND` for a list beside a conversation; `BEFORE` and `AFTER` around a drawing.
Nothing wraps `render()` or `sheet()`.

## Address

| Part | Values |
|---|---|
| `tab` | `chats feed contacts settings` |
| `at` | a chat (`hussein`), a Room (`team/design`), a page (`set/theme`, `gset/roles`, `person/zahraa`, `inbox`, `ch/notes`, `stories`), a signed-out page (`start-…`). `<chat>/c-<name>`: a state of the composer |
| `side` | `thread info threads pins media comments post channel …` |
| `sheet` | `<name>` or `<name>:<about what>` |
| `state` | `loading offline error empty`: the same four for every screen |
| `theme` `dir` | `light dark` · `ltr rtl` |
| `ws=1` | the company server: one Group, no Feed, no Stories, nobody leaves by themselves |
| `fresh=1` | a new person's app |
| `as=member` | a Group as a plain Member |
| `find` `q` | search: `all` or a chat, and the words |
| `fold` `deck` | `book tabletop` · `keys` |
| `list` `pick` `sel` `show` `swipe` `listw` `quiet` | the chat list: `one long many`, chosen chats, chosen messages, filter, a swiped row, its width, Do not disturb |
| `toast` `said` `kept` `blocked` `noblock` `deleted` `still` | a message bar that stays, an answer given, a draft, someone blocked, nobody blocked, a deleted Group, a Story that does not run on |
| `b` `g` `role` `room` `of` | flags of Bots (`key=value;…`) and Groups |
| `perm` `rules` `when` `look` `save` `bad` `err` `web` `tap` `hit` | Settings: permission, rules, kind of rule, theme, saved, failed row, a form's error, on a computer, the numbered taps |

## What it draws that the server cannot do yet

Until the server has it, the app leaves the control out. It never shows one that does nothing.

| Drawn | Missing |
|---|---|
| Search messages in every chat | `messages.search` takes one chat |
| "Tell me about": All, Mentions, Nothing for each chat | only `chats.mute` with a time |
| Mute one Room, mute one Thread | `chats.mute` refuses Rooms; nothing for Threads |
| Do not disturb with an end | an end time |
| Photos, files and links of a chat | a list by kind |
| Delete only for me | today it is for everyone |
| A stranger asks first; Accept, Delete, Block | the asking state |
| Invite someone: a link that opens a chat with me | a personal invite |
| Who sent an invite, and why it is dead, before signing in | both fields, signed out |
| A deleted Group comes back for 30 days | deletion is final |
| Add a person to a Group that exists; list, stop and count invites | those calls |
| Member pages for very large Groups; finding people on the server | paging and search |
| "Step 2 of 4", and a reason in plain words in an Approval | the connector sends neither |
| "Always allow" wider than one exact command | wider rules |
| A computer's last seen; the helper app with a code (marked "later") | both |
| A custom status hidden from people who may not see my presence | `PeopleService.toStatus` sends it |
| Counts beside # tags | unchecked |
| Server settings changed in the app | read-only page now |
| A link to one Post | `/t/<id>` has no web screen |

## Every screen (446)

### Chats and messages (38)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `chat-chats` | Chats | `(none)` | `shell (HomeList)` |
| `chat-a-chat` | A chat | `at=hussein` | `conversation` |
| `chat-message-menu` | Message menu | `at=hussein&sheet=message:2` | `conversation` |
| `chat-rooms-of-a-group` | Rooms of a Group | `at=team` | `shell (RoomsSidebar)` |
| `chat-a-room` | A Room | `at=team/general` | `conversation` |
| `chat-a-thread` | A Thread | `at=team/general&side=thread` | `thread` |
| `chat-who-is-in-a-room` | Who is in a Room | `at=team/general&side=info` | `conversation (MembersPanel)` |
| `chat-details-of-a-person` | Details of a person | `at=hussein&side=info` | `profile`, `privacy` |
| `chat-menu-of-a-chat` | Menu of a chat | `at=hussein&sheet=chat` | `conversation` |
| `chat-inbox` | Inbox | `at=inbox` | new: `inbox` (no screen today) |
| `chat-inbox-nothing-waits` | Inbox, nothing waits | `at=inbox&state=empty` | new: `inbox` (no screen today) |
| `chat-new-chat` | New Chat | `sheet=new` | new |
| `chat-my-account` | My account | `sheet=account` | `shell (AccountMenu)`, `status` |
| `chat-pictures-in-a-group` | Pictures in a Group | `at=family` | `conversation` |
| `chat-message-menu-more` | Message menu: More | `at=product&sheet=msgmore:5` | `conversation` |
| `chat-select-messages` | Select messages | `at=product&sel=3,5` | `conversation` |
| `chat-forward-to` | Forward to | `at=product&sheet=forward:5` | `conversation` |
| `chat-delete-for-everyone-or-me` | Delete for everyone or me | `at=product&sheet=delete:5` | `conversation` |
| `chat-edited-read-typing` | Edited, read, typing | `at=product` | `conversation` |
| `chat-read-by` | Read by | `at=product&sheet=readby:5` | `conversation` |
| `chat-pinned-messages` | Pinned messages | `at=product&side=pins` | `conversation` |
| `chat-jump-to-newest` | Jump to newest | `at=product/up` | `conversation` |
| `chat-threads-of-a-chat` | Threads of a chat | `at=product&side=threads` | `thread` |
| `chat-a-reply-added-to-a-thread` | A reply added to a Thread | `at=product&side=thread&said=1` | `thread` |
| `chat-system-messages` | System messages | `at=product/system` | `conversation` |
| `chat-sticker-menu` | Sticker menu | `at=product/sticker&sheet=msgmore:4` | `conversation` |
| `chat-blocked` | Blocked | `at=omar&blocked=omar` | `profile`, `privacy` |
| `chat-someone-asks-to-chat` | Someone asks to chat | `at=noor/ask` | `profile`, `privacy` |
| `chat-waiting-for-an-answer` | Waiting for an answer | `at=noor/wait` | `profile`, `privacy` |
| `chat-mute` | Mute | `sheet=mute:team` | `conversation` |
| `chat-new-folder` | New Folder | `sheet=folder:new` | `folders` |
| `chat-delete-a-thread` | Delete a Thread | `at=product&side=thread&sheet=delthread:product~Home page size` | `thread` |
| `chat-edit-a-folder` | Edit a Folder | `sheet=folder:0` | `folders` |
| `chat-very-long-names-and-text` | Very long names and text | `at=book/long&list=long` | `conversation` |
| `chat-offline-in-a-chat` | Offline, in a chat | `at=hussein&state=offline` | `conversation` |
| `chat-loading-a-chat` | Loading a chat | `at=hussein&state=loading` | `conversation` |
| `chat-deleted-with-undo` | Deleted, with Undo | `at=product&toast=Deleted for everyone` | `conversation` |
| `chat-new-contact-accepted` | New contact, accepted | `at=noor/new` | `profile`, `privacy` |

### Chat list (17)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `list-chat-row-menu` | Chat row menu | `sheet=row:team` | `shell (HomeList)` |
| `list-select-chats` | Select chats | `pick=hussein,product` | `shell (HomeList)` |
| `list-filter` | Filter | `sheet=filter` | `shell (HomeList)` |
| `list-filter-is-on` | Filter is on | `show=Groups` | `shell (HomeList)` |
| `list-folders` | Folders | `sheet=folders` | `folders` |
| `list-pins-change-the-order` | Pins: change the order | `sheet=allpins` | `folders` |
| `list-swipe-pin-and-mute` | Swipe: Pin and Mute | `swipe=product:-152` | `shell (HomeList)` |
| `list-swipe-read` | Swipe: Read | `swipe=product:84` | `shell (HomeList)` |
| `list-resize-the-chat-list` | Resize the chat list | `at=hussein&listw=420` | `shell (HomeList)` |
| `list-width-without-dragging` | Width without dragging | `at=hussein&sheet=listw` | `shell (HomeList)` |
| `list-loading` | Loading | `state=loading` | `shell (HomeList)` |
| `list-server-error` | Server error | `state=error` | `shell (HomeList)` |
| `list-one-chat` | One chat | `list=one` | `shell (HomeList)` |
| `list-1-200-chats` | 1,200 chats | `list=many` | `shell (HomeList)` |
| `list-do-not-disturb` | Do not disturb | `sheet=dnd` | `status` |
| `list-do-not-disturb-is-on` | Do not disturb is on | `quiet=For 1 hour` | `status` |
| `list-offline` | Offline | `state=offline` | `shell (HomeList)` |

### Search (4)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `search-before-typing` | Search: before typing | `find=all` | `shell (HomeList)`, `conversation` |
| `search-results` | Search: results | `find=all&q=release` | `shell (HomeList)`, `conversation` |
| `search-nothing-found` | Search: nothing found | `find=all&q=zebra` | `shell (HomeList)`, `conversation` |
| `search-in-one-chat` | Search in one chat | `at=team/general&find=team/general&q=release` | `shell (HomeList)`, `conversation` |

### Composer (27)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `composer-empty` | Empty | `at=hussein` | `conversation (Composer`, `LiveEditor)` |
| `composer-typing` | Typing | `at=hussein/c-typing` | `conversation (Composer`, `LiveEditor)` |
| `composer-long-text` | Long text | `at=hussein/c-long` | `conversation (Composer`, `LiveEditor)` |
| `composer-format-selected-text` | Format selected text | `at=hussein/c-format` | `conversation (Composer`, `LiveEditor)` |
| `composer-long-message-window` | Long message window | `at=hussein&sheet=write` | `conversation (Composer`, `LiveEditor)` |
| `composer-reply` | Reply | `at=hussein/c-reply` | `conversation (Composer`, `LiveEditor)` |
| `composer-edit-a-message` | Edit a message | `at=hussein/c-edit` | `conversation (Composer`, `LiveEditor)` |
| `composer-mention-list` | People and Bots (@) | `at=team/c-mention` | `conversation (Composer`, `LiveEditor)` |
| `composer-mention-no-match` | @ with no match | `at=team/c-nomatch` | `conversation (Composer`, `LiveEditor)` |
| `composer-tag-list` | Tags (#) | `at=team/c-tag` | `conversation (Composer`, `LiveEditor)` |
| `composer-skill-list` | What a Bot can do ($) | `at=team/c-skill` | `conversation (Composer`, `LiveEditor)` |
| `composer-sticker-name-list` | Stickers by name (:) | `at=team/c-colon` | `conversation (Composer`, `LiveEditor)` |
| `composer-stickers-that-fit-an-emoji` | Stickers that fit an emoji | `at=hussein/c-suggest` | `conversation (Composer`, `LiveEditor)` |
| `composer-a-sticker-in-my-text` | A sticker in my text | `at=hussein/c-insticker` | `conversation (Composer`, `LiveEditor)` |
| `composer-unsent-text-comes-back` | Unsent text comes back | `at=hussein&kept=1` | `conversation (Composer`, `LiveEditor)` |
| `composer-draft-in-the-chat-list` | Draft in the chat list | `kept=1` | `conversation (Composer`, `LiveEditor)` |
| `composer-mention-a-bot-that-is-not-here` | Mention a Bot that is not here | `at=team/c-guest` | `conversation (Composer`, `LiveEditor)` |
| `composer-link-preview` | Link preview | `at=hussein/c-link` | `conversation (Composer`, `LiveEditor)` |
| `composer-close-to-the-limit` | Close to the limit | `at=hussein/c-near` | `conversation (Composer`, `LiveEditor)` |
| `composer-too-long` | Too long | `at=hussein/c-toolong` | `conversation (Composer`, `LiveEditor)` |
| `composer-sending` | Sending | `at=hussein/c-sending` | `conversation (Composer`, `LiveEditor)` |
| `composer-not-sent` | Not sent | `at=hussein/c-failed` | `conversation (Composer`, `LiveEditor)` |
| `composer-recording` | Recording | `at=hussein/c-voice` | `conversation (Composer`, `LiveEditor)` |
| `composer-recording-paused` | Recording paused | `at=hussein/c-paused` | `conversation (Composer`, `LiveEditor)` |
| `composer-hold-to-record` | Hold to record | `at=hussein/c-hold` | `conversation (Composer`, `LiveEditor)` |
| `composer-tap-was-too-short` | Tap was too short | `at=hussein/c-hint` | `conversation (Composer`, `LiveEditor)` |
| `composer-microphone-off` | Microphone off | `at=hussein&sheet=perm:mic` | `conversation (Composer`, `LiveEditor)` |

### Add, emoji and stickers (29)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `add-menu` | Add | `at=hussein&sheet=attach` | `conversation (AttachSheet)` |
| `add-choose-photos` | Choose photos | `at=hussein&sheet=photos` | `conversation (AttachSheet)` |
| `add-photos-not-allowed-yet` | Photos not allowed yet | `at=hussein&sheet=photos:off` | `conversation (AttachSheet)` |
| `add-photos-with-a-caption` | Photos with a caption | `at=hussein&sheet=preview` | `conversation (AttachSheet)` |
| `add-more-than-10-chosen` | More than 10 chosen | `at=hussein&sheet=preview:many` | `conversation (AttachSheet)` |
| `add-files-ready-to-send` | Files, ready to send | `at=hussein&sheet=preview:files` | `conversation (AttachSheet)` |
| `add-a-file-over-the-limit` | A file over the limit | `at=hussein&sheet=preview:toobig` | `conversation (AttachSheet)` |
| `add-camera` | Camera | `at=hussein&sheet=camera` | `conversation (AttachSheet)` |
| `add-camera-off` | Camera off | `at=hussein&sheet=perm:camera` | `conversation (AttachSheet)` |
| `add-location` | Location | `at=hussein&sheet=location` | `conversation (AttachSheet)` |
| `add-location-off` | Location off | `at=hussein&sheet=location:off` | `conversation (AttachSheet)` |
| `add-contact` | Contact | `at=hussein&sheet=sharecontact` | `conversation (AttachSheet)` |
| `add-new-poll` | New poll | `at=hussein&sheet=poll` | `conversation (AttachSheet)` |
| `add-new-to-do-list` | New to-do list | `at=hussein&sheet=todo` | `conversation (AttachSheet)` |
| `add-emoji-panel` | Emoji panel | `at=hussein/c-emoji` | `conversation (EmojiPicker)` |
| `add-sticker-panel` | Sticker panel | `at=hussein/c-stickers` | `stickers` |
| `add-one-sticker` | One sticker | `at=hussein&sheet=sticker:0` | `stickers` |
| `add-sticker-pack` | Sticker pack | `at=hussein&sheet=pack` | `stickers` |
| `add-my-stickers` | My stickers | `at=hussein&sheet=packs` | `stickers` |
| `add-my-pack` | My pack | `at=hussein&sheet=pack:own` | `stickers` |
| `add-new-pack` | New pack | `at=hussein&sheet=pack:new` | `stickers` |
| `add-make-a-sticker` | Make a sticker | `at=hussein&sheet=maker` | `stickers` |
| `add-make-a-sticker-from-a-video` | Make a sticker from a video | `at=hussein&sheet=maker:video` | `stickers` |
| `add-stickers-from-many-files` | Stickers from many files | `at=hussein&sheet=maker:many` | `stickers` |
| `add-change-the-order-in-a-pack` | Change the order in a pack | `at=hussein&sheet=pack:order` | `stickers` |
| `add-saved-stickers` | Saved stickers | `at=hussein&sheet=saved` | `stickers` |
| `add-no-saved-stickers` | No saved stickers | `at=hussein&sheet=saved:none` | `stickers` |
| `add-a-group-s-pack` | A Group's pack | `at=team&sheet=pack:group` | `stickers` |
| `add-choose-a-pack` | Choose a pack | `at=hussein&sheet=choosepack` | `stickers` |

### Photos, files, polls (21)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `media-album-video-voice` | Album, video, voice | `at=hussein/c-media` | `conversation` |
| `media-file-link-song-sticker` | File, link, song, sticker | `at=hussein/c-files` | `conversation` |
| `media-poll-and-to-do-list` | Poll and to-do list | `at=team/c-cards` | `conversation` |
| `media-stickers-in-text` | Stickers in text | `at=hussein/c-intext` | `conversation` |
| `media-poll-before-voting` | Poll before voting | `at=team/c-pollopen` | `conversation` |
| `media-my-poll-take-back-close` | My poll: take back, close | `at=team/c-mypoll` | `conversation` |
| `media-close-a-poll` | Close a poll | `at=team/c-mypoll&sheet=closepoll` | `conversation` |
| `media-closed-poll` | Closed poll | `at=team/c-pollclosed` | `conversation` |
| `media-delete-my-photos` | Delete my photos | `at=hussein/c-media&sheet=delphoto` | `conversation` |
| `media-location-contact-pack` | Location, contact, pack | `at=hussein/c-place` | `conversation` |
| `media-uploading` | Uploading | `at=hussein/c-upload` | `conversation` |
| `media-upload-failed` | Upload failed | `at=hussein/c-uploadfail` | `conversation` |
| `media-file-too-big` | File too big | `at=hussein/c-toobig` | `conversation` |
| `media-drop-files` | Drop files | `at=hussein/c-drop` | `conversation` |
| `media-photo-viewer` | Photo viewer | `at=hussein/c-media&sheet=viewer:1` | `conversation` |
| `media-video-viewer` | Video viewer | `at=hussein/c-media&sheet=viewer:video` | `conversation` |
| `media-a-chat-s-photos` | A Chat's photos | `at=hussein&side=media` | `conversation` |
| `media-a-chat-s-files` | A Chat's files | `at=hussein&side=media-files` | `conversation` |
| `media-a-chat-s-links` | A Chat's links | `at=hussein&side=media-links` | `conversation` |
| `media-a-chat-s-voice-messages` | A Chat's voice messages | `at=hussein&side=media-voice` | `conversation` |
| `media-no-photos-yet` | No photos yet | `at=hussein&side=media&state=empty` | `conversation` |

### Bots (77)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `bot-just-sent` | Bot: just sent | `at=atlas/sent` | `bot` |
| `bot-working` | Bot: working | `at=atlas/working` | `bot` |
| `bot-writing` | Bot: writing | `at=atlas/writing` | `bot` |
| `bot-done-asks-to-send` | Bot: done, asks to send | `at=atlas` | `bot` |
| `bot-steps-opened` | Bot: steps opened | `at=atlas/steps` | `bot` |
| `bot-couldn-t-finish` | Bot: couldn't finish | `at=atlas/failed` | `bot` |
| `bot-stopped` | Bot: stopped | `at=atlas/stopped` | `bot` |
| `bot-computer-off` | Bot: computer off | `at=atlas/offline` | `bot` |
| `bot-a-message-while-it-works` | Bot: a message while it works | `at=atlas/queued` | `bot` |
| `bot-approval-a-command` | Approval: a command | `at=atlas/approve-command` | `bot` |
| `bot-approval-what-always-allow-covers` | Approval: what Always allow covers | `at=atlas/approve-command&sheet=btalways:cmd` | `bot` |
| `bot-approval-file-changes` | Approval: file changes | `at=atlas/approve-files` | `bot` |
| `bot-approvals-several-waiting` | Approvals: several waiting | `at=atlas/approve-many` | `bot` |
| `bot-approvals-answered` | Approvals: answered | `at=atlas/answered` | `bot` |
| `bot-approval-someone-else-s-bot` | Approval: someone else's Bot | `at=team/releases` | `bot` |
| `bot-asks-questions` | Bot asks questions | `at=atlas/question` | `bot` |
| `bot-buttons` | Bot: buttons | `at=atlas/buttons` | `bot` |
| `bot-table` | Bot: table | `at=atlas/table` | `bot` |
| `bot-page` | Bot: page | `at=atlas/page` | `bot` |
| `bot-to-dos` | Bot: to-dos | `at=atlas/todo` | `bot` |
| `bot-threads-with-a-bot` | Threads with a Bot | `at=atlas/done&side=bthreads` | `bot` |
| `bot-new-thread` | New Thread | `at=atlas/new` | `bot` |
| `bot-with-one-chat` | Bot with one chat | `at=atlas/one` | `bot` |
| `bot-automatic-tasks-in-the-chat` | Automatic tasks in the chat | `at=atlas/auto` | `agents`, `bot` |
| `bot-ask-to-use-someone-s-bot` | Ask to use someone's Bot | `at=coder` | `bot` |
| `bot-bots-working-together` | Bots working together | `at=team/design&side=btrun` | `bot` |
| `bot-someone-from-outside` | Someone from outside | `at=team/help-desk` | `bot` |
| `bot-summary-topics` | Summary: Topics | `at=product/topics` | `summaries` |
| `bot-summary-private-question` | Summary: private question | `at=product/ask` | `summaries` |
| `bot-summary-chat-list` | Summary: chat list | `now=1` | `summaries` |
| `bot-new-bot-1-what-it-does` | New Bot 1: what it does | `sheet=newbot` | new |
| `bot-new-bot-2-who-it-is-for` | New Bot 2: who it is for | `sheet=newbot:who` | new |
| `bot-new-bot-3-name-and-look` | New Bot 3: name and look | `sheet=newbot:name` | new |
| `bot-new-bot-4-computer` | New Bot 4: computer | `sheet=newbot:computer` | new |
| `bot-templates` | Templates | `sheet=btgallery` | new |
| `bot-a-template` | A template | `sheet=bttemplate:warn` | new |
| `bot-share-as-template` | Share as template | `sheet=btshare` | new |
| `bot-template-new-version` | Template: new version | `sheet=btupdate` | new |
| `bot-settings` | Bot settings | `sheet=botset` | `bot` |
| `bot-settings-general` | Settings: General | `sheet=botset:general` | `bot` |
| `bot-settings-memory` | Settings: Memory | `sheet=botset:memory` | `bot` |
| `bot-settings-automatic-tasks` | Settings: Automatic tasks | `sheet=botset:tasks` | `agents`, `bot` |
| `bot-settings-one-task-its-runs` | Settings: one task, its runs | `sheet=botset:task` | `bot` |
| `bot-settings-working-with-bots` | Settings: Working with Bots | `sheet=botset:team` | `bot` |
| `bot-settings-connections` | Settings: Connections | `sheet=botset:conns` | `agents`, `bot` |
| `bot-settings-activity` | Settings: Activity | `sheet=botset:activity` | `bot` |
| `bot-settings-people-requests` | Settings: People, requests | `sheet=botset:people` | `bot` |
| `bot-settings-permissions` | Settings: Permissions | `sheet=botset:perm` | `bot` |
| `bot-settings-one-group` | Settings: one Group | `sheet=botset:group` | `bot` |
| `bot-a-group-s-bots-for-admins` | A Group's Bots, for admins | `at=team/general&sheet=btgroup` | `group (BotsTab)`, `agents` |
| `bot-automatic-task-waits-in-the-chat` | Automatic task waits, in the chat | `at=atlas/auto-waits` | `agents`, `bot` |
| `bot-private-question-working` | Private question: working | `at=product/ask&b=pq=wait` | `summaries` |
| `bot-private-question-failed` | Private question: failed | `at=product/ask&b=pq=fail` | `summaries` |
| `bot-private-question-closed` | Private question: closed | `at=product/ask&b=pq=closed` | `summaries` |
| `bot-connect-a-computer` | Connect a computer | `sheet=btconnect` | `bot` |
| `bot-connect-first-time-and-what-can-go-wrong` | Connect: first time, and what can go wrong | `sheet=btconnect&b=prep=1;help=1` | `bot` |
| `bot-connect-the-command-ran-out` | Connect: the command ran out | `sheet=btconnect&b=expired=1` | `bot` |
| `bot-connect-a-computer-with-a-helper-app-later` | Connect a computer with a helper app (later) | `sheet=btconnect:helper` | `bot` |
| `bot-new-bot-nothing-written` | New Bot: nothing written | `sheet=newbot&b=nerr=1` | new |
| `bot-settings-instructions-unsaved-text-kept` | Settings: Instructions, unsaved text kept | `sheet=botset:instructions&b=keptw=1` | `bot` |
| `bot-memory-both-sides-changed` | Memory: both sides changed | `sheet=botset:memory&b=clash=1` | `bot` |
| `bot-memory-one-note-changed-unsaved-text` | Memory: one note changed, unsaved text | `sheet=botset:memory&b=lost=1;keptm=1` | `bot` |
| `bot-settings-couldn-t-load` | Settings: couldn't load | `sheet=botset:tasks&state=error` | `bot` |
| `bot-settings-loading` | Settings: loading | `sheet=botset:people&state=loading` | `bot` |
| `bot-task-once` | Task: once | `sheet=botset:t-once` | `bot` |
| `bot-task-once-time-has-passed` | Task: once, time has passed | `sheet=botset:t-once&b=past=1;keptt=1` | `bot` |
| `bot-task-watch-something` | Task: watch something | `sheet=botset:t-watch&b=t2=0` | `bot` |
| `bot-task-something-in-a-group` | Task: something in a Group | `sheet=botset:t-event&b=ev=4` | `bot` |
| `bot-task-another-app-new` | Task: another app, new | `sheet=botset:t-app` | `bot` |
| `bot-task-another-app-its-secret-link` | Task: another app, its secret link | `sheet=botset:t-app&b=tsaved=1;adr=1` | `bot` |
| `bot-permissions-set-by-hand-open-to-others` | Permissions: set by hand, open to others | `sheet=botset:perm&b=g2=0;m2=2;lacks=1` | `bot` |
| `bot-permissions-limits-for-people` | Permissions: limits for people | `sheet=botset:limits` | `bot` |
| `bot-activity-one-past-turn` | Activity: one past turn | `sheet=botset:turn&b=t3=1` | `bot` |
| `bot-connection-telegram` | Connection: Telegram | `sheet=botset:conn-tg` | `agents`, `bot` |
| `bot-connection-telegram-wrong-code` | Connection: Telegram, wrong code | `sheet=botset:conn-tg&b=tokbad=1` | `agents`, `bot` |
| `bot-delete-bot` | Delete Bot | `sheet=btkill:bot` | `bot` |
| `bot-share-can-t-yet` | Share: can't yet | `sheet=btshare&b=cant=1` | new |

### Groups (47)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `group-new-group` | New Group | `sheet=newgroup` | new |
| `group-a-new-group-only-me` | A new Group, only me | `at=hike` | `group` |
| `group-add-people` | Add people | `at=hike&sheet=addpeople` | `group` |
| `group-invite-link-and-code` | Invite link and code | `at=gset/invite` | `group` |
| `group-add-a-room` | Add a Room | `at=team/general&sheet=room` | `group` |
| `group-change-the-order-of-rooms` | Change the order of Rooms | `at=gset/rooms&g=order` | `shell (RoomsSidebar)` |
| `group-room-settings` | Room settings | `at=gset/room` | `group` |
| `group-who-can-see-a-room` | Who can see a Room | `at=gset/access&room=budget` | `group` |
| `group-what-people-can-do-in-a-room` | What people can do in a Room | `at=gset/roomdo` | `group` |
| `group-forum-room` | Forum Room | `at=team/questions` | `forum` |
| `group-new-post` | New Post | `at=team/questions&sheet=newpost` | `forum` |
| `group-an-open-post` | An open Post | `at=team/questions&side=post` | `forum` |
| `group-announcements-as-an-admin` | Announcements, as an admin | `at=team/news` | `group` |
| `group-announcements-reading` | Announcements, reading | `at=team/news&as=member` | `group` |
| `group-settings` | Group settings | `at=gset` | `group` |
| `group-settings-as-a-member` | Group settings, as a Member | `at=gset&as=member` | `group` |
| `group-members` | Members | `at=gset/members` | `group` |
| `group-a-member` | A Member | `at=gset/members&sheet=member:zahraa` | `group` |
| `group-roles` | Roles | `at=gset/roles` | `group` |
| `group-a-role` | A role | `at=gset/role` | `group` |
| `group-banned-people` | Banned people | `at=gset/banned` | `group` |
| `group-bots` | Bots | `at=gset/bots` | `group` |
| `group-summaries` | Summaries | `at=gset/summaries` | `summaries` |
| `group-automatic-tasks` | Automatic tasks | `at=gset/tasks` | `agents` |
| `group-templates` | Templates | `at=gset/templates` | `agents` |
| `group-connections` | Connections | `at=gset/connections` | `agents` |
| `group-stickers` | Stickers | `at=gset/stickers` | `stickers` |
| `group-system-messages` | System messages | `at=gset/notices` | `group` |
| `group-name-and-photo` | Name and photo | `at=gset/about` | `group` |
| `group-hand-over-the-group` | Hand over the Group | `at=gset/handover` | `group` |
| `group-leave-a-group` | Leave a Group | `at=gset&as=member&sheet=ask:leave` | `group` |
| `group-delete-a-group` | Delete a Group | `at=gset&sheet=ask:delete` | `group` |
| `group-no-permission-to-write` | No permission to write | `at=team/bugs&as=member` | `group` |
| `group-room-you-can-t-open` | Room you can't open | `at=team/plans` | `group` |
| `group-not-found` | Group not found | `at=nogroup` | `group` |
| `group-100-rooms` | 100 Rooms | `at=big` | `shell (RoomsSidebar)` |
| `group-1-248-members` | 1,248 Members | `at=gset/members&of=big` | `group` |
| `group-a-room-s-menu-from-its-row` | A Room's menu, from its row | `at=team&sheet=roommenu:team/design` | `shell (RoomsSidebar)` |
| `group-a-room-s-menu-from-the-open-room` | A Room's menu, from the open Room | `at=team/general&sheet=roommenu:team/general@` | `shell (RoomsSidebar)` |
| `group-mute-a-room` | Mute a Room | `at=team&sheet=mute:team/design` | `group` |
| `group-a-thread-s-menu` | A Thread's menu | `at=team&sheet=threadmenu:team/general~Release day plan` | `thread` |
| `group-rooms-loading` | Rooms: loading | `at=team&state=loading` | `shell (RoomsSidebar)` |
| `group-rooms-didn-t-load` | Rooms: didn't load | `at=team&state=error` | `shell (RoomsSidebar)` |
| `group-members-loading` | Members: loading | `at=gset/members&state=loading` | `group` |
| `group-members-didn-t-load` | Members: didn't load | `at=gset/members&state=error` | `group` |
| `group-settings-page-loading` | Settings page: loading | `at=gset/roles&state=loading` | `group` |
| `group-settings-page-didn-t-load` | Settings page: didn't load | `at=gset/roles&state=error` | `group` |

### Feed and Channels (32)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `feed-feed` | Feed | `tab=feed` | `channels` |
| `feed-saved` | Feed: Saved | `tab=feed&feed=saved` | `channels` |
| `feed-first-time` | Feed: first time | `tab=feed&state=empty` | `channels` |
| `feed-options` | Feed options | `tab=feed&sheet=feed-menu` | `channels` |
| `feed-settings` | Feed settings | `tab=feed&sheet=feed-set` | `channels` |
| `feed-comments` | Comments | `tab=feed&at=feed&side=comments` | `channels` |
| `feed-post-menu` | Post menu | `tab=feed&sheet=feed-post:p4` | `channels` |
| `feed-my-channels` | My Channels | `tab=feed&sheet=ch-mine` | `channels` |
| `feed-find-a-channel` | Find a Channel | `tab=feed&sheet=ch-find:hit` | `channels` |
| `feed-join-a-channel` | Join a Channel | `tab=feed&sheet=ch-join:notes` | `channels` |
| `feed-new-channel` | New Channel | `tab=feed&sheet=ch-new` | `channels` |
| `feed-a-channel-as-a-subscriber` | A Channel, as a Subscriber | `tab=feed&at=ch/notes` | `channels` |
| `feed-a-channel-as-an-admin` | A Channel, as an admin | `tab=feed&at=ch/news` | `channels` |
| `feed-a-new-channel` | A new Channel | `tab=feed&at=ch/news&state=empty` | `channels` |
| `feed-topic-of-a-post` | Topic of a Post | `tab=feed&at=ch/news&sheet=post-topic` | `channels` |
| `feed-about-a-channel` | About a Channel | `tab=feed&at=ch/notes&side=channel` | `channels` |
| `feed-channel-settings` | Channel settings | `tab=feed&at=ch/news&side=channel` | `channels` |
| `feed-name-photo-and-about` | Name, photo and about | `tab=feed&at=ch/news&side=ch-edit` | `channels` |
| `feed-topics` | Topics | `tab=feed&at=ch/news&side=ch-topics` | `channels` |
| `feed-topics-i-follow` | Topics I follow | `tab=feed&at=ch/notes&sheet=ch-follow:notes` | `channels` |
| `feed-subscribers` | Subscribers | `tab=feed&at=ch/news&side=ch-subs` | `channels` |
| `feed-invite-people` | Invite people | `tab=feed&at=ch/news&side=ch-invite` | `channels` |
| `feed-groups-that-show-it` | Groups that show it | `tab=feed&at=ch/news&side=ch-groups` | `channels` |
| `feed-show-it-in-a-group` | Show it in a Group | `tab=feed&at=ch/news&side=ch-groups&sheet=ch-link` | `channels` |
| `feed-delete-a-channel` | Delete a Channel | `tab=feed&at=ch/news&sheet=ch-del` | `channels` |
| `feed-loading` | Feed: loading | `tab=feed&state=loading` | `channels` |
| `feed-offline` | Feed: offline | `tab=feed&state=offline` | `channels` |
| `feed-failed` | Feed: failed | `tab=feed&state=error` | `channels` |
| `feed-channel-loading` | Channel: loading | `tab=feed&at=ch/notes&state=loading` | `channels` |
| `feed-channel-offline` | Channel: offline | `tab=feed&at=ch/news&state=offline` | `channels` |
| `feed-channel-failed` | Channel: failed | `tab=feed&at=ch/notes&state=error` | `channels` |
| `feed-section-in-the-group` | Section in the Group | `tab=feed&at=ch/news&side=ch-groups&sheet=ch-section` | `channels` |

### Stories (19)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `story-a-story` | A Story | `sheet=story:hussein&still=1` | `stories` |
| `story-a-text-story` | A text Story | `sheet=story:mama&still=1` | `stories` |
| `story-my-story` | My story | `sheet=story-mine&still=1` | `stories` |
| `story-my-story-open` | My story, open | `sheet=story:me&still=1` | `stories` |
| `story-new-story-photo` | New Story: photo | `sheet=story-new:photo&still=1` | `stories` |
| `story-new-story-text` | New Story: text | `sheet=story-new:text&still=1` | `stories` |
| `story-new-story-for-a-group` | New Story for a Group | `sheet=story-new:group&still=1` | `stories` |
| `story-who-sees-a-story` | Who sees a Story | `sheet=story-who:photo&still=1` | `stories` |
| `story-who-viewed-it` | Who viewed it | `sheet=story-views&still=1` | `stories` |
| `story-menu` | Story menu | `sheet=story-menu:hussein&still=1` | `stories` |
| `story-my-past-stories` | My past Stories | `at=stories` | `stories` |
| `story-settings` | Story settings | `at=stories&sheet=story-set&still=1` | `stories` |
| `story-loading` | Story: loading | `sheet=story:hussein&state=loading&still=1` | `stories` |
| `story-offline` | Story: offline | `sheet=story:hussein&state=offline&still=1` | `stories` |
| `story-failed` | Story: failed | `sheet=story:hussein&state=error&still=1` | `stories` |
| `story-a-story-that-ended` | A Story that ended | `sheet=story:hussein&state=ended&still=1` | `stories` |
| `story-a-story-not-posted` | A Story not posted | `sheet=story-mine&unsent=1&still=1` | `stories` |
| `story-stories-folded-away` | Stories, folded away | `down=1` | `stories` |
| `story-a-story-in-a-chat` | A Story in a Chat | `at=zahraa/story` | `stories` |

### Contacts (12)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `contact-list` | Contacts | `tab=contacts` | `shell (ContactsList)` |
| `contact-list-first-time` | Contacts: first time | `tab=contacts&state=empty` | `shell (ContactsList)` |
| `contact-list-search` | Contacts: search | `tab=contacts&q=ha` | `shell (ContactsList)` |
| `contact-menu` | Contact menu | `tab=contacts&sheet=person-menu:hussein` | `shell (ContactsList)` |
| `contact-add-a-person` | Add a person | `tab=contacts&sheet=contact-add:found` | `shell (ContactsList)` |
| `contact-change-a-name` | Change a name | `tab=contacts&sheet=contact-name:hussein` | `profile` |
| `contact-a-profile` | A profile | `tab=contacts&at=person/hussein` | `profile` |
| `contact-block-someone` | Block someone | `tab=contacts&at=person/hussein&sheet=contact-block:hussein` | `privacy` |
| `contact-list-loading` | Contacts: loading | `tab=contacts&state=loading` | `shell (ContactsList)` |
| `contact-list-offline` | Contacts: offline | `tab=contacts&state=offline` | `shell (ContactsList)` |
| `contact-list-failed` | Contacts: failed | `tab=contacts&state=error` | `shell (ContactsList)` |
| `contact-a-photo-full-size` | A photo, full size | `tab=contacts&at=person/hussein&sheet=face:hussein` | `profile` |

### Settings (57)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `set-settings` | Settings | `tab=settings` | `settings` |
| `set-search-settings` | Search settings | `tab=settings&q=notif` | `settings` |
| `set-profile` | Profile | `at=set/profile` | `settings` |
| `set-handle` | Handle | `at=set/profile&sheet=set-handle` | `settings` |
| `set-set-a-status` | Set a status | `tab=settings&sheet=set-status` | `status` |
| `set-status-rules` | Status rules | `at=set/rules` | `statusRules` |
| `set-ready-rules` | Ready rules | `at=set/rules&sheet=set-templates` | `statusRules` |
| `set-new-rules-from-a-ready-one` | New rules from a ready one | `at=set/ruleset-new` | `statusRules` |
| `set-a-set-of-rules` | A set of rules | `at=set/ruleset` | `statusRules` |
| `set-a-rule` | A rule | `at=set/rule` | `statusRules` |
| `set-a-rule-with-a-place` | A rule with a place | `at=set/rule&when=place` | `statusRules` |
| `set-a-rule-between-two-places` | A rule between two places | `at=set/rule&when=between` | `statusRules` |
| `set-places` | Places | `at=set/places` | `statusRules` |
| `set-a-place` | A place | `at=set/place` | `statusRules` |
| `set-new-place` | New place | `at=set/place-new` | `statusRules` |
| `set-location-permission` | Location permission | `at=set/place-new&sheet=set-loc` | `settings` |
| `set-notifications` | Notifications | `at=set/notifications` | `settings` |
| `set-text-hidden` | Text hidden | `at=set/notifications&hide=1` | `settings` |
| `set-theme` | Theme | `at=set/theme` | `settings` |
| `set-another-theme` | Another theme | `at=set/theme&look=Violet` | `settings` |
| `set-copy-or-paste-a-theme` | Copy or paste a theme | `at=set/theme&sheet=set-share` | `settings` |
| `set-colors` | Colors | `at=set/theme&sheet=set-color:bubble` | `settings` |
| `set-privacy` | Privacy | `at=set/privacy` | `privacy` |
| `set-a-privacy-question` | A privacy question | `at=set/who-groups` | `privacy` |
| `set-blocked-people` | Blocked people | `at=set/blocked` | `privacy` |
| `set-folders` | Folders | `at=set/folders` | `folders` |
| `set-stickers` | Stickers | `at=set/stickers` | `stickers` |
| `set-language` | Language | `at=set/language` | `settings` |
| `set-signed-in-devices` | Signed-in devices | `at=set/devices` | `settings` |
| `set-password` | Password | `at=set/devices&sheet=set-password` | `settings` |
| `set-server` | Server | `at=set/server` | `settings` |
| `set-use-another-server` | Use another server | `at=set/server&sheet=set-server` | `settings` |
| `set-server-settings-owner` | Server settings (owner) | `at=set/owner` | `settings` |
| `set-how-to-change-one` | How to change one | `at=set/owner&sheet=set-env:NAWAH_SIGN_UP` | `settings` |
| `set-my-bots-and-computers` | My Bots and computers | `at=set/bots` | `settings` |
| `set-help-and-about` | Help and about | `at=set/about` | `settings` |
| `set-keyboard-shortcuts` | Keyboard shortcuts | `at=set/keys` | `settings` |
| `set-sign-out` | Sign out | `tab=settings&sheet=set-signout` | `settings` |
| `set-sign-out-with-unsent-messages` | Sign out with unsent messages | `tab=settings&sheet=set-signout:unsent` | `settings` |
| `set-new-place-on-a-computer` | New place, on a computer | `at=set/place-new&web=1` | `statusRules` |
| `set-not-allowed-on-this-device-yet` | Not allowed on this device yet | `at=set/notifications&perm=ask` | `settings` |
| `set-permission-refused` | Permission refused | `at=set/notifications&perm=refused` | `settings` |
| `set-how-to-fix-it` | How to fix it | `at=set/notifications&perm=refused&sheet=set-fix` | `settings` |
| `set-server-without-notifications` | Server without notifications | `at=set/notifications&perm=server` | `settings` |
| `set-rules-none-yet` | Rules: none yet | `at=set/rules&rules=none` | `statusRules` |
| `set-rules-paused` | Rules: paused | `at=set/rules&rules=paused` | `statusRules` |
| `set-loading` | Loading | `at=set/devices&state=loading` | `settings` |
| `set-offline` | Offline | `at=set/notifications&state=offline` | `settings` |
| `set-offline-theme-still-works` | Offline, theme still works | `at=set/theme&state=offline` | `settings` |
| `set-saved` | Saved | `at=set/privacy&save=saved` | `settings` |
| `set-save-failed` | Save failed | `at=set/notifications&bad=hide` | `settings` |
| `set-nobody-blocked` | Nobody blocked | `at=set/blocked&noblock=1` | `privacy` |
| `set-nothing-found` | Nothing found | `tab=settings&q=zebra` | `settings` |
| `set-wrong-password` | Wrong password | `at=set/devices&sheet=set-password&err=1` | `settings` |
| `set-server-not-found` | Server not found | `at=set/server&sheet=set-server&err=1` | `settings` |
| `set-handle-taken` | Handle taken | `at=set/profile&sheet=set-handle&err=1` | `settings` |
| `set-deleted-groups` | Deleted Groups | `at=set/deleted&deleted=1` | new: `settings` (no screen today) |

### Settings: three taps (9)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `taps-from-a-chat-2-of-3-its-menu` | From a chat, 2 of 3: its menu | `at=hussein&sheet=chat&tap=2&hit=sheet:account` | `shell (AccountMenu)`, `status` |
| `taps-from-a-chat-3-of-3-a-status` | From a chat, 3 of 3: a status | `at=hussein&sheet=account&tap=3&hit=status:🗓️ In a meeting · 1 h` | `shell (AccountMenu)`, `status` |
| `taps-from-a-chat-3-of-3-do-not-disturb` | From a chat, 3 of 3: Do not disturb | `at=hussein&sheet=account&tap=3&hit=dnd` | `shell (AccountMenu)`, `status` |
| `taps-from-a-chat-3-of-3-dark` | From a chat, 3 of 3: dark | `at=hussein&sheet=account&tap=3&hit=theme:dark` | `shell (AccountMenu)`, `status` |
| `taps-from-a-chat-3-of-3-a-ready-theme` | From a chat, 3 of 3: a ready theme | `at=hussein&sheet=account&tap=3&hit=set-theme:Violet` | `shell (AccountMenu)`, `status` |
| `taps-from-a-tab-1-of-2-my-photo` | From a tab, 1 of 2: my photo | `tap=1&hit=sheet:account` | `shell (AccountMenu)`, `status` |
| `taps-from-a-tab-2-of-2-a-status` | From a tab, 2 of 2: a status | `sheet=account&tap=2&hit=status:🗓️ In a meeting · 1 h` | `shell (AccountMenu)`, `status` |
| `taps-from-a-chat-1-of-3-more` | From a chat, 1 of 3: More | `at=hussein&tap=1&hit=sheet:chat` | `shell (AccountMenu)`, `status` |
| `taps-from-a-chat-3-of-3-notifications-off` | From a chat, 3 of 3: notifications off | `at=hussein&sheet=account&tap=3&hit=push` | `shell (AccountMenu)`, `status` |

### First minutes (37)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `start-invite-link-try-it` | Invite link (try it) | `at=start-invite` | `join` |
| `start-invite-to-a-channel` | Invite to a Channel | `at=start-invite/channel` | `join` |
| `start-invite-already-signed-in` | Invite, already signed in | `at=start-invite/in&fresh=1` | `join` |
| `start-email-and-password` | Email and password | `at=start-door&inv=group` | `auth` |
| `start-your-name` | Your name | `at=start-name&inv=group` | `auth` |
| `start-first-group-say-hi` | First Group, Say hi | `at=book/start` | `shell (HomeList)`, `auth` |
| `start-asking-for-notifications` | Asking for notifications | `at=book/start&said=1` | `shell (HomeList)`, `auth` |
| `start-notifications-refused` | Notifications refused | `at=book/start&said=1&note=no` | `shell (HomeList)`, `auth` |
| `start-how-to-turn-them-on` | How to turn them on | `at=book/start&said=1&note=no&sheet=start-undo` | `auth` |
| `start-first-channel` | First Channel | `at=ch/weekly&fresh=1` | `shell (HomeList)`, `auth` |
| `start-welcome-no-invite` | Welcome (no invite) | `at=start-welcome` | `join` |
| `start-first-chats-screen` | First Chats screen | `fresh=1` | `shell (HomeList)`, `auth` |
| `start-invite-someone` | Invite someone | `fresh=1&sheet=start-people` | `join` |
| `start-find-people` | Find people | `fresh=1&sheet=contact-add` | `shell (HomeList)`, `auth` |
| `start-first-chat` | First chat | `at=omar/start` | `shell (HomeList)`, `auth` |
| `start-meet-a-bot` | Meet a Bot | `fresh=1&sheet=start-bot` | `auth` |
| `start-sign-in` | Sign in | `at=start-door/in` | `auth` |
| `start-wrong-password` | Wrong password | `at=start-door/in&err=wrong` | `auth` |
| `start-weak-password` | Weak password | `at=start-door&err=weak&email=lina@example.com` | `auth` |
| `start-email-has-an-account` | Email has an account | `at=start-door/in&err=exists` | `auth` |
| `start-taken-handle` | Taken handle | `at=start-name/handle&err=handle` | `auth` |
| `start-forgotten-password-no-email` | Forgotten password, no email | `at=start-forgot` | `auth` |
| `start-forgotten-password-with-email` | Forgotten password, with email | `at=start-forgot/email` | `auth` |
| `start-invite-no-longer-works` | Invite no longer works | `at=start-dead` | `join` |
| `start-invite-ended-signed-in` | Invite ended (signed in) | `at=start-dead/expired&fresh=1` | `join` |
| `start-invite-used-up-signed-in` | Invite used up (signed in) | `at=start-dead/used&fresh=1` | `join` |
| `start-server-unreachable` | Server unreachable | `at=start-down&inv=group` | `auth` |
| `start-closed-sign-up` | Closed sign-up | `at=start-door/closed` | `auth` |
| `start-first-server-setup` | First server setup | `at=start-setup` | `auth` |
| `start-server` | Company server | `at=start-work` | `auth` |
| `start-server-invite-only` | Company server, invite only | `at=start-work/invite` | `join` |
| `start-phone-app-change-server` | Phone app: change server | `at=start-welcome&app=1&sheet=start-server` | `auth` |
| `start-signed-out` | Signed out | `at=start-out` | `auth` |
| `start-session-ended` | Session ended | `at=start-door/ended` | `auth` |
| `start-not-found` | Not found | `at=start-lost&out=1` | `auth` |
| `start-invite-to-a-channel-signed-in` | Invite to a Channel, signed in | `at=start-invite/channel-in&in=1` | `join` |
| `start-channel-link-that-ended` | Channel link that ended | `at=start-dead/channel&in=1` | `join` |

### Company server (14)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `company-the-one-list` | Company: the one list | `ws=1` | `shell (WorkspaceList`, `PeopleList)` |
| `company-a-room` | Company: a Room | `at=team/general&ws=1` | `shell (WorkspaceList`, `PeopleList)` |
| `company-group-settings` | Company: Group settings | `at=gset&ws=1` | `group` |
| `company-settings-as-a-member` | Company: settings as a Member | `at=gset&ws=1&as=member` | `group` |
| `company-new` | Company: New | `ws=1&sheet=new` | `shell (WorkspaceList`, `PeopleList)` |
| `company-removing-someone` | Company: removing someone | `at=gset/members&ws=1&sheet=ask:remove:omar` | `group` |
| `company-invite-link` | Company: invite link | `at=gset/invite&ws=1` | `group` |
| `company-hand-over` | Company: hand over | `at=gset/handover&ws=1` | `group` |
| `company-people` | Company: People | `ws=1&tab=contacts` | `shell (WorkspaceList`, `PeopleList)` |
| `company-app-settings` | Company: app Settings | `ws=1&tab=settings` | `settings` |
| `company-server-page` | Company: Server page | `ws=1&at=set/server` | `settings` |
| `company-a-person` | Company: a person | `ws=1&tab=contacts&at=person/zahraa` | `shell (WorkspaceList`, `PeopleList)` |
| `company-a-chat` | Company: a chat | `ws=1&at=hussein` | `shell (WorkspaceList`, `PeopleList)` |
| `company-my-account` | Company: My account | `ws=1&sheet=account` | `shell (WorkspaceList`, `PeopleList)` |

### Folds and motion (6)

| Id | Screen | Address | Replaces in `apps/one/src/features` |
|---|---|---|---|
| `fold-book` | Fold: book | `at=hussein&fold=book` | `shell` |
| `fold-tabletop` | Fold: tabletop | `at=hussein&fold=tabletop` | `shell` |
| `fold-tabletop-typing` | Fold: tabletop, typing | `at=hussein&fold=tabletop&deck=keys` | `shell` |
| `fold-tabletop-chat-list` | Fold: tabletop, chat list | `fold=tabletop` | `shell` |
| `fold-a-chat-and-its-thread` | Fold: a chat and its Thread | `at=product&side=thread&fold=book` | `shell` |
| `fold-motion` | Motion | `at=motion` | `shell` |
