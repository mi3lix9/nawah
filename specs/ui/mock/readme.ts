// bun readme.ts: writes README.md. The table of screens comes from entries.json, so it never falls behind.
const E: any[] = await Bun.file("entries.json").json()
const areas = [...new Set(E.map((e) => e.area))]
const esc = (s: string) => s.replaceAll("|", "\\|")
const table = areas.map((a) => { const l = E.filter((e) => e.area === a); return `### ${a} (${l.length})\n\n| Id | Screen | Address | Replaces in \`apps/one/src/features\` |\n|---|---|---|---|\n${l.map((e) => `| \`${e.id}\` | ${esc(e.label)} | \`${esc(e.query) || "(none)"}\` | ${e.replaces.split(", ").map((x: string) => (x.includes("new") ? x : `\`${x}\``)).join(", ")} |`).join("\n")}` }).join("\n\n")
await Bun.write("README.md", `# The prototype of the rebuilt interface

One clickable app, drawn on one kit. The real app is built from it and compared with it. Every name, chat and server in it is made up.

## Open and build

| What | How |
|---|---|
| Look at it | open \`prototype.html\` in any browser: one file, no network. Pick an area, a screen, a window size, light or dark, English or Arabic. The arrows go through every screen |
| The app alone | \`dist.html?<address>\`; it follows the real window |
| Build | \`bun thread.ts\` writes \`dist.html\` and \`prototype.html\` (stops above 3 MB). \`bun build.ts\` writes only \`dist.html\` |
| This file | \`bun readme.ts\` |
| Captures | \`../final/<id>-<width>-<theme>-<dir>.png\`; phones at 2×, from 1024 at 1× |

Tokens, themes, name colours and icons are the app's own: \`ui/\` is a copy of \`packages/ui/src\` from \`feat/one-ui-foundation\` at 8743e04d,
so switching branches can't change the design. \`REPO=<checkout> bun thread.ts\` builds from a live checkout instead. Icons the app lacks are in \`kit-icons.js\`.

## Files

| File | Holds | Component names in SPEC §5 |
|---|---|---|
| \`kit.js\` | state, words, layout, panes, sheets, focus, the message bar, keyboard | \`Sheet\`, \`Menu\`, \`Toast\`, \`Photo\`, \`Badge\`, \`BotTag\`, \`IconButton\`, \`SearchPill\` |
| \`kit-pieces.js\` | \`Row Group Radios Seg Swatches Field Find Head Foot Btn Confirm Empty Failed Sk Note Page Kebab\` | \`Row\`, \`RowGroup\`, \`Section\`, \`Switch\`, \`Choice\`, \`Check\`, \`Segmented\`, \`Field\`, \`Button\`, \`Confirm\`, \`Empty\`, \`Failed\`, \`Skeleton\`, \`PageHeader\` |
| \`kit-talk.js\` | one bubble, one composer, one conversation, one side conversation | \`Capsule\` (\`head\`) |
| \`kit-art.js\` | demo pictures and stickers | |
| \`kit.css\` | the look of all of the above; no token is set here | |
| \`screens/*\` | each area's own screens | |
| \`entries.json\` | every screen: id, name, address, area, what it replaces | |

An area adds \`SCREENS\`, \`SHEETS\` and \`ACTIONS\`; \`SECOND\` for a list beside a conversation; \`BEFORE\` and \`AFTER\` around a drawing.
Nothing wraps \`render()\` or \`sheet()\`.

## Address

| Part | Values |
|---|---|
| \`tab\` | \`chats feed contacts settings\` |
| \`at\` | a chat (\`hussein\`), a Room (\`team/design\`), a page (\`set/theme\`, \`gset/roles\`, \`person/zahraa\`, \`inbox\`, \`ch/notes\`, \`stories\`), a signed-out page (\`start-…\`). \`<chat>/c-<name>\`: a state of the composer |
| \`side\` | \`thread info threads pins media comments post channel …\` |
| \`sheet\` | \`<name>\` or \`<name>:<about what>\` |
| \`state\` | \`loading offline error empty\`: the same four for every screen |
| \`theme\` \`dir\` | \`light dark\` · \`ltr rtl\` |
| \`ws=1\` | the company server: one Group, no Feed, no Stories, nobody leaves by themselves |
| \`fresh=1\` | a new person's app |
| \`as=member\` | a Group as a plain Member |
| \`find\` \`q\` | search: \`all\` or a chat, and the words |
| \`fold\` \`deck\` | \`book tabletop\` · \`keys\` |
| \`list\` \`pick\` \`sel\` \`show\` \`swipe\` \`listw\` \`quiet\` | the chat list: \`one long many\`, chosen chats, chosen messages, filter, a swiped row, its width, Do not disturb |
| \`toast\` \`said\` \`kept\` \`blocked\` \`noblock\` \`deleted\` \`still\` | a message bar that stays, an answer given, a draft, someone blocked, nobody blocked, a deleted Group, a Story that does not run on |
| \`b\` \`g\` \`role\` \`room\` \`of\` | flags of Bots (\`key=value;…\`) and Groups |
| \`perm\` \`rules\` \`when\` \`look\` \`save\` \`bad\` \`err\` \`web\` \`tap\` \`hit\` | Settings: permission, rules, kind of rule, theme, saved, failed row, a form's error, on a computer, the numbered taps |

## What it draws that the server cannot do yet

Until the server has it, the app leaves the control out. It never shows one that does nothing.

| Drawn | Missing |
|---|---|
| Search messages in every chat | \`messages.search\` takes one chat |
| "Tell me about": All, Mentions, Nothing for each chat | only \`chats.mute\` with a time |
| Mute one Room, mute one Thread | \`chats.mute\` refuses Rooms; nothing for Threads |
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
| A custom status hidden from people who may not see my presence | \`PeopleService.toStatus\` sends it |
| Counts beside # tags | unchecked |
| Server settings changed in the app | read-only page now |
| A link to one Post | \`/t/<id>\` has no web screen |

## Every screen (${E.length})

${table}
`)
console.log("README.md", Bun.file("README.md").size)
