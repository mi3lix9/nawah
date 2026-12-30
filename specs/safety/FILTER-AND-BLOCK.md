# Word filter and blocking

Apple's guideline 1.2 asks an app where people write to each other for a filter and for blocking that works. This is both. Reports are another spec.

## 1. The word filter

The server refuses text with a banned word or link where anyone may read it. It never looks at what people say to each other in private.

| Checked | Not checked, ever |
|---|---|
| A person's name and @handle, also at sign-up | Chats and Bot chats |
| A Group's name | Rooms, their Threads and Posts |
| The name, @handle and description of a public Channel | A private Channel's name and description, until it turns public |
| Posts and comments of every Channel: words, polls, lists, places, contacts, Thread names | Stories' replies and reactions (they are Chat messages) |
| A Story's text and caption | Contact names, Folders, Bot instructions, status |
| A Bot's name and @handle | |

Nawah has no bios and Groups have no description today. Whoever adds one calls `WordFilter.check` where it is saved.

- **Posts of a private Channel are checked too**: it can turn public later, with everything in it.
- **An edit is checked** like a new post. A name or description is checked only when it changes: someone whose old name is banned today can still turn comments off. A Channel that turns public is checked whole.
- **Bots follow the same rule.** A post is refused like a person's, and the Bot reads why. A Bot's reply in a Channel appears while it is written, so it can't be refused: words that break the rules are held back, and it ends as "Stopped: this reply breaks the server's rules."
- A forward into a Channel is a post.
- The writer sees "This breaks the server's rules. Change it and try again.", never which word. The text stays: a refused post offers Edit (with its photos back in the sheet), and a name, a Story and every form keep what was typed.

### Matching (`packages/contracts/src/wordFilter.ts`, pure; server and demo share it)

- Whole words, never parts: Scunthorpe, Niger and Essex pass. An Arabic word also matches behind the article or a one-letter prefix (و ف ب ل ك); a prefix alone counts only before four letters or more.
- A phrase matches its words in order, whatever stands between them that isn't a letter or digit.
- Both sides are folded first: compatibility forms, case, Latin accents, tashkeel, tatweel, zero-width and direction marks, أ إ آ ٱ as ا, ى ی as ي, ة as ه, ؤ as و, ئ as ي, ک as ك. A letter three or more times counts as one or two.
- Simple swaps count inside a word that has at least two letters: 0 1 3 4 5 7 @ $ ! and Cyrillic or Greek letters that look Latin.
- A link matches its site and everything under it: `bad.com` also refuses `www.bad.com/x` and `shop.bad.com`, not `notbad.com`. With a path (`t.me/scam`) only that path.

### The two lists

- **Nawah's** (`apps/server/src/safety/bannedWords.ts`): small, Arabic and English: slurs, sexual content, anything sexual about minors, clear scam phrases. It ships with the server and is always on. A word with an ordinary meaning in either language stays out, and its test says why: الزبى and الزبر, Lake Erie (إيري), Borno (بورنو), Nick (نيك), Dildo in Newfoundland, Kike as a name. Ordinary swearing isn't on it.
- **The owner's**, in the table `filter_words` (migration 0072): words, phrases and links, up to 1,000.

### The owner's page

Settings › Server › Server settings › Words and links. Only the server's owner sees it or can call `filter.list`, `filter.add` and `filter.remove`. A change counts from the next thing somebody writes; what is there stays.

An open server had an owner only when a rule named one. Now `NAWAH_SETUP_CODE` on an open server asks for one too, so a public server can have an owner without limiting who makes Groups or Bots.

### The error

`AgainstRules` in `packages/contracts/src/errors.ts`. An app from before it can't read a new tag, and would show no words at all. So on the wire it is an `Invalid` with the code `against-rules`: an older app shows its sentence, this one reads it back as `AgainstRules`.

## 2. Blocking

A block already ended Chats, hid photo, presence and Stories, and kept push silent. New, for the person who blocked, in Rooms, Threads and Channel comments:

- Each message or comment of theirs is one quiet line, "Message from someone you blocked". A tap opens it, until the app starts again.
- A quote of them, a pin and the last line of a chat say the same words in place of theirs.
- Their reactions aren't shown or counted, nor their typing.
- Their mentions, replies and pins make no Inbox item, no "@" on the chat and no notification, and don't make me follow a Thread. What was in the Inbox from before is hidden, and is back after an unblock.

The blocked person isn't told, and sees nothing different in the Group.

**Where:** folding, quotes, reactions and typing in the client, from `store.blocked`, which now loads whole. Inbox, "@" and notifications on the server.

**Moderators** see the same line and open it with the same tap; the open message has everything a moderator can do. A block is a person's own choice, and holding a role doesn't undo it, but nothing is out of a moderator's reach. A page made for moderating (reports) shows messages in full: it must not use `isFromBlocked`.

## 3. Chat requests

Until I accept a stranger's Chat, its photos, videos, files and links are covered: nothing is loaded, and a link is neither shown nor pressed. Their words can be read. Accepting uncovers everything. This is new; before, they were open.

## 4. Not in this

Reports ([REPORTS.md](REPORTS.md)); hashing or scanning pictures; the filter on file names; a switch for Nawah's own list.
