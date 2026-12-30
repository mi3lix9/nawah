# Bot consent: ask before a person's words go to an AI company

A Bot runs in T3 Code on its owner's computer and passes text to an AI company. Apple's guideline 5.1.2(i) wants people told clearly, and asked, before that happens. This spec covers the question, what a Bot gets before it is added, a Bot's own links, pages that load nothing from other sites, and a store build without the community gallery.

| Part | Scope |
|---|---|
| 1 · Ask first | Consent per person and Bot, and per person and Group; enforced on the server |
| 2 · Before adding | What a Bot gets on the computer and in a Group, shown before the confirm button |
| 3 · Links | A Bot's privacy policy and website |
| 4 · Pages | No page loads anything from another site |
| 5 · Community | `ONE_PUBLIC_NAWAH_STORE=1` hides the community gallery and the GitHub import |

Migration: `0073_bot_consent` (renumbered at the very end).

## 1 · Ask first

### The AI company

It comes from the Bot's model (`aiCompanyOf` in contracts): a key, compared, and a name, shown.

| Model | Key | Shown |
|---|---|---|
| One of T3's own providers | `anthropic`, `openai`, `cursor`, `xai`, `google` | Anthropic, OpenAI, Cursor, xAI, Google |
| OpenCode with `company/model` of a known company | that company's key | that company |
| Any other provider | `custom:<T3's name>` | T3's name for it |
| The project's default (no model chosen) | `owner:<ownerId>` | "an AI company chosen by <owner>" |

`bots.ai_company` and `bots.ai_company_name` hold it, written with the model. T3's name for a custom provider is asked of the computer when the model is chosen, and again when the computer comes on.

With the project's default, T3 picks the provider as the turn starts, so nobody can name it before. The owner's settings say so and offer to choose a model.

### Two questions

| Where | Question | Saved |
|---|---|---|
| A Bot Chat, a guest Bot, a Channel's Bot | Who runs it, that it works on that person's computer, which company gets the text, what it reads | per person, Bot and company |
| A Group the Bot is a member of | Which Bots are there, whose they are, which companies get text, what they read | per person, Group and company |

- **Allow** or **Not now**. Both are saved (`ai_consents`) and both can be changed in Settings › Privacy and safety › Privacy › Bots and AI companies.
- The company is part of the key: a Bot that moves to another company has no answer for it, so the question comes again.
- A Group's answer doesn't count in a Bot Chat, nor the other way round: each question said what is read there.
- A Bot's owner is never asked about their own Bot. Another Bot's messages aren't a person's words.

### Enforced on the server

One SQL function, `bot_may_read(bot, author, conversation)`, answers for every path. Text of an author it refuses is left out:

| Path | What happens |
|---|---|
| Sending in a Bot Chat (a forward too), or @mentioning a Bot | Refused: `Forbidden`, code `bot-consent`. Nothing is stored |
| A reply in a Thread the Bot answers in | Posted for the people there. The Bot takes no turn, and says once per person and Thread that it didn't read it |
| A turn that waited while consent was taken back | Dropped, with the same notice |
| Earlier messages, pins, the quote a guest sees, the T3 thread's title | Left out; the prompt says that some messages are left out |
| Tools (`messages_list`, `messages_search`, `threads_*`, `home_list`, …) | Filtered on the answer, at any depth: messages, quotes, previews, a pin notice's excerpt |
| Summaries | Readings, their open items and private follow-ups. A room is due by the messages that may be read |
| Automations woken by a message | The run is recorded as skipped, with the reason |
| Team runs | Each Bot asks for the starter's consent itself |

A forwarded message is the forwarder's words, like text they paste: they chose to hand it over. A quote is not, so it needs its own author's consent.

A T3 thread is sent to the AI company again with every turn. So when consent is taken back, or a Bot moves to another company, its T3 threads outside Bot Chats are not gone on in: the next turn starts a new one with what may be read. A Bot Chat has one person, and no turn runs there without them.

What was sent before can't be called back. The question says so.

### Website visitors

The web chat's box asks before the first message, when a Bot is in its room: the same facts, **Allow** and **Not now**. After "Not now" the visitor still writes to the people there. `outside_contacts.ai_companies` holds the answer. Email, Telegram and webhooks have no screen of ours: whoever runs that address tells its senders. They work as before.

### The day of the update

- No row means "not asked". Nobody but the owner is read until they answer.
- **Groups.** Each member sees a strip over the composer until they answer, and it opens the question. Until then people talk as always, and Bots answer whoever allowed them. A mention opens the question.
- **Bot Chats with other people.** The next message opens the question; the draft stays.
- **T3 threads** in Groups hold earlier words of people who weren't asked. The migration ends them, so each next turn starts a new one with only what may be read. A Bot forgets what it only knew from there; its notes, scratch and files stay.
- **Automations and summaries** go on with what may be read; skipped runs say why.
- **An older app** gets the refusal's text: "Update Nawah to write to this Bot. It now asks you first, because the Bot sends what you write to an AI company." A thread notice is a plain system message to it.

### Contract

`ConsentRpcs`, a group of its own: `consents.list`, `consents.set`. The app works out what to ask from `Bot.aiCompany` and `consents.list` (`askFor` in `packages/client`); the server decides.

## 2 · Before adding

`packages/client/src/botPowers.ts` works out plain sentences, shown above the confirm button of the screens that exist:

| Screen | Shows |
|---|---|
| A template's preview | On the computer, and its automations and connections |
| New Bot, last step | On the computer, as the form stands |
| Add a Bot to a Group (a confirm step, new: a tap added it at once) | In the Group, and on the computer when members ask |

On the computer: what it may do without asking (the mode), its folder, its tools and skills, connections to set up, automations (they start paused). In the Group: reads messages of members who allowed it, posts, sees members, and what its roles let it manage. When it needs nothing, it says so.

## 3 · Links

`Bot.privacyUrl` and `Bot.websiteUrl`: https, at most 500 characters, optional, set in Bot settings › General, shown on its profile and in the question. Without a privacy link: "This Bot has no policy of its own. Nawah's Bot rules apply."

## 4 · Pages

`HTML_CSP` names no host. As with images, the server fetches a page's library files when it is posted and the app puts them in as `data:` URIs.

- **Which:** `<script src>` and `<link rel=stylesheet href>` on jsdelivr (`/npm/…`), unpkg and cdnjs, with an exact version (`chart.js@4.4.1`). Anything else is left out: a range or no version could be other code tomorrow.
- **Limits:** 10 files, 3 MB together, 15 seconds. The file must come from that host, with no redirect.
- **Cache:** kept by address. An exact version never changes, so it is fetched once.
- **Fonts:** Google Fonts don't load. Pages use the system's.
- **Told to Bots** in the MCP server's instructions.
- **Old pages** have no files: they show without them, under the line "Parts of this page came from other sites and don't load."

## 5 · Community templates

`ONE_PUBLIC_NAWAH_STORE=1` at build time: no Community tab, no "All" (it holds community templates), no import from GitHub. Nawah's own, this server's and opening a file stay. Off by default, so the web keeps everything; set it in the environment of `one build` for a store, like the other `ONE_PUBLIC_…` settings.
