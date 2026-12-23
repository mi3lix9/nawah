# Bot model: one computer, three kinds, templates, public gallery

A Bot runs on its owner's computer and nowhere else. Where it can be used is a choice made when it is created. To give someone else the same Bot, share a template: they get their own Bot on their own computer.

This replaces part D ("Bots on people's computers") of `specs/permissions/SPEC.md`, except the recipe (soul, instructions, the Bot's own folder), which stays.

| Part | Scope | Migration |
|---|---|---|
| 1 · Computer and permissions | Remove runners; move a Bot; own folder for owners; modes that hold | `0047_bot_owner_computer` |
| 2 · Kinds and places | Just me / One Group / Everywhere; settings and notes per Group | `0048_bot_kinds` |
| 3 · Templates | `nawah-bot.json`, share, preview, create, update, GitHub link | `0049_bot_templates` |
| 4 · Public gallery | An hourly job finds templates on GitHub and publishes `index.json` | `0050_template_gallery` |

The migrator runs only numbers above the last one it ran, so numbers follow `main` without a gap: check again before each merge.

## 0 · Rules for every part

**Wire compatibility.** Clients (installed apps too), connectors and servers deploy separately.
- A field added to a server payload gets `Schema.withDecodingDefaultKey`, with a test that decodes a payload without it.
- Never send an older client a new event `_tag` or a new literal in an existing field: it can't decode it, and one bad Bot fails the whole bootstrap. Add an optional key to an existing payload instead.
- A field an older client requires keeps being sent after its feature is gone (`BotActivityItem.ranOn` is always `"owner"`, `Bot.t3ProjectId` is never null on the wire, `RunnerStatusChanged` stays decodable but is never sent).
- A new connector command or StartTurn key is sent only to a connector with the matching capability.

**UI.** The Bot settings redesign (#99, approved by the owner) owns the settings frame, its sections, its wording and its save behaviour (`specs/bot-platform/SPEC.md` §1). This spec's UI is added to those sections, never beside them. Every string is added in English and Arabic.

## 1 · Computer and permissions

### One computer

- Every turn runs on `bots.connector_id`, whoever asked. `BotRunners`, `bots.myRunner` / `setRunner` / `removeRunner`, `runsOn`, `preferModel`, `runnerPersonId` and `person_id` on approval rules are removed.
- Migration: a Bot with `runs_on = 'user'` never ran on its owner's computer for others, so it gets `use_access = 'owner'`, `chat_access = 'owner'`, `guest_access = 'off'` and its grants other than `blocked` are removed. Queued or running turns with a `runner_person_id` become `stopped`, and their pending approvals `expired`. Rules with a `person_id` are deleted. Then `bot_runners`, `bots.runs_on`, `bot_turns.runner_person_id` and `approval_rules.person_id` are dropped.
- `bots.move(botId, connectorId, t3ProjectId | null)`, owner only. The connector must be the owner's and not revoked; the project is checked live on it; null means the Bot's own folder and needs `bot-recipes`. The old computer may be offline or revoked. A running turn is stopped first and queued turns go to the new computer. A model the new computer doesn't list becomes null. The existing "moved" path in `promptFor` starts new T3 threads with the last 20 messages.
- `bots.create` accepts a null project (its own folder). In the database the project is then NULL; on the wire `t3ProjectId` and `t3ProjectName` are `""` and the new key `Bot.ownFolder` is `true` (default `false`).
- `Bot.computerName` (default `null`): the connector's name, sent only to the owner. Others see "Runs on <owner>'s computer".
- New Bot never fills in a computer or project silently when there is more than one to choose from.

### Modes that hold

- `bots.update` takes a patch: every field but `botId` is optional and a field left out is unchanged. Clients send only what changed.
- After any change to a Bot, `BotStatusChanged` goes to the Bot's audience with the optional key `bot`, so open clients replace their copy. Owner-only fields are never sent to other people.
- `bot_places` (`bot_id`, `group_id`, PK both): the Bot's settings in one Group; a missing row or null column means "Same as Bot". Part 1 adds `mode` (when the owner asks), `member_mode` (when others ask) and `limit_mode` (the most a Group admin allows).
- The mode of a turn:
  1. Owner: `place.mode ?? bot.runtimeMode`.
  2. Others: the stricter of 1 and `place.member_mode ?? cap(level) ?? bot.runtimeMode`. In a Group, `member_mode` replaces the `user` cap; `trusted` keeps its own cap when that is more permissive.
  3. In a Group, never above `limit_mode`.
  4. An outside person's turn (with `outsideCode: always`) and a wake with someone else's payload are always `approval-required`.
  5. `member_mode` never applies to an outside person, whatever `outsideCode` says: they stay at the `user` cap.
  6. When the provider has no Auto, only the owner's own turns fall back to Full access. Anyone else's fall back to Ask.
  7. Last, whoever or whatever started the turn: never above the server owner's `NAWAH_BOT_MAX_ACCESS` (`specs/server-owner/SPEC.md`).
- `StartTurn.maxRuntimeMode` is the strictest limit on the turn, whoever set it: the Group, the server, or rule 6. The connector picks no stand-in above it (`mode-cap`): Auto then becomes Ask. A connector without `mode-cap` gets Ask instead of a limited Auto.
- `bots.places(botId)` and `bots.setPlace(botId, groupId, patch)`. The owner sets `mode` and `member_mode`; a member with `ManageBots` sets only `limit_mode`. Raising `member_mode` above `approval-required` asks for confirmation once, in the client: "Anyone in <Group> can make this Bot run commands on your computer without asking."
- A change applies from the next turn. The server resolves the mode when the turn starts, not when it is queued.
- **Gates follow the mode.** `Bot.gatesFollowMode` (default `false` when the key is missing; new Bots `true`). While it is true, `promise` and `spend` are `always` for Ask and Accept edits, `unsure` for Auto and `never` for Full access, and in Full access the prompt has no "ask your owner" line. Setting either gate by hand sets it to false, and what the owner set then holds in every mode. Migration: true where both are still `always`. `sendOutside`, `outsideCode` and `proactivePost` don't change.
- **Unsupported modes.** The connector maps a mode the provider lacks: `auto` → `full-access` (the owner's earlier decision), `full-access` → `auto`, else `approval-required`; `auto-accept-edits` → `approval-required`. `@nawah/client` exports the same function, and the picker offers only supported modes and names the one that will run.
- **Always allow.** `ApprovalRule.match`: `exact` (default) or `prefix`. The decision `always-allow-similar` stores a prefix rule: the program, and its subcommand or script (`git status`, `bun run test`). It is offered only for a single simple command of a listed program, with listed options. Anything not listed gets no rule and no match: other options, shell control or expansion, paths to scripts, installs, and commands on Windows. Matching compares parsed words, not text.
  - Prefix rules answer only the owner's own turns. Exact rules answer everyone's, except outside people's turns and turns held down by a Group's or the server's limit.
  - Rules were given for one computer: moving the Bot to another one deletes them.
- **In the app.** The client counts everything in with the server's own `turnMode` (`modesHere`), and a setting that doesn't hold says what runs instead. Whatever takes others from always asking to anything more asks once and names the places (`opensToOthers`: the Bot's own settings, a level's, its model, a Group's), and a warning with the way back stays for as long as members don't have to ask. "Always" is offered only where a rule would answer (`approvalChoices`): not for outside people, a limit, or what the Bot asked by itself.
- **Why it asked.** `Approval.reason` (default `null`): `mode`, `member-mode`, `group-limit`, `server-limit`, `outside`, `gate`, `question` or `provider` (the provider asked although the mode is Full access). The card says it in one line and links the owner to the setting. It names the computer.

### Nawah's own tools

On **Ask**, a provider asks before every MCP tool, also Nawah's own. The server allows some of them itself (`apps/server/src/mcp/cards.ts`). This decides only the card: what a turn may do is checked on every call, as before.

| Card | Tools |
|---|---|
| None: it ends or reports on its own turn, or the server checks all it does | `nawah_context`, `wake_done`, `approvals_request` (its Approval is the card), `bots_ask` (level, team and rate limits; posts in its own Thread), `bots_roster`, `notes_read` (this place's), `people_search` |
| None where the turn answers (its conversation and Group; an outside person's Thread) and in the owner's own Bot Chat, else it asks: the answer may show people there what they can't see | `messages_list`, `messages_search`, `conversations_get`, `threads_list`, `threads_inConversation`, `groups_get`, `groups_members`, `roles_list`, `home_list`, `automations_list` |
| Always | `messages_send`, `messages_edit`, `messages_delete`, `messages_react`, `pin_message`, `unpin_message`, `polls_*`, `todos_mark`, `threads_rename`, `threads_setTags`, `threads_close`, `threads_reopen`, every other `groups_*`, `roles_assign`, `roles_unassign`, `automations_create`, `automations_cancel`, `notes_write`, `media_upload`, and any tool nobody placed |

**What the card says.** Such an Approval carries `action`: the tool, exactly the arguments that will run, and what each id in them names (`apps/server/src/mcp/action.ts`). The server looks names up as the Bot's owner: an id that names nothing they can see is null, and the card says so beside the id. The app words it in its language (`packages/client/src/actionWords.ts`): one sentence ("Post in #general, Nawah Team"), the text as written, and every argument that changes the outcome; one without words is shown as it came, and so is a tool the app doesn't know. The words and the table of cards are records over `NAWAH_TOOLS`, so a new tool must have both. Names and texts are other people's: plain text, apart from the sentence, with hidden characters shown by code. Only the owner gets `action`, as with the rest of an Approval. `summary` and `detail` stay for older apps.

**Who sees a turn's steps.** Everyone in the conversation sees them, also the command an Approval waits for; the card's details are the owner's alone (as before this spec).

**It must be our server.** The connector says which requests are ours (`ApprovalRequested.nawahTool`), by three things together: T3 ties the request to the tool call with the provider's own id (never by the request's words); the call's server has the random name only T3's settings hold (`specs/v0/SPEC.md` §9.6), so a server named `nawah`, also in a project's `.mcp.json`, has another one; and the server knows the turn as one that runs on that computer now. Anything less asks. Codex's requests aren't tied to a call: there the server marks the tools of the first row as harmless (MCP `annotations`), and Codex doesn't ask for them.

## 2 · Kinds and places

`Bot.kind`: `me | group | everywhere` (default `everywhere`) and `Bot.homeGroupId` (default `null`).

| | Just me | One Group | Everywhere |
|---|---|---|---|
| Bot Chat | the owner | nobody | `chatAccess` |
| Groups | none | its home Group | any the owner adds it to |
| Channels | none | none | as today |
| Guest mode | off | off | `guestAccess` |

- The server enforces every cell: access level, adding to Groups and channels, guest lookup, opening a Bot Chat, team handoffs and automation targets. A setting a kind doesn't allow is refused with a clear message, not ignored.
- A Group Bot is created with `bots.create({ kind: "group", homeGroupId })` by a member with `AddBots`, and joins in the same transaction. It runs on its maker's computer.
- Its automations post in its home Group. The default target is the Group's default room; `bot-chat` isn't offered and `quiet` posts nothing but the card of an Approval it needs. A held post's Approval shows in the owner's Inbox and in the target room.
- When its owner leaves or is removed, or the Group is deleted, the Bot leaves and becomes `me`, with its automations paused. It is never deleted.
- When a Group Bot itself is removed or banned there, the same happens.
- `bots.setKind(botId, kind, homeGroupId?)`, owner only. Switching to `me` or `group` removes it from the places it can no longer be in and pauses the automations that watch or post there; the client lists them first with `bots.kindChanges` and asks. A Bot Chat that closes keeps its messages and opens again with them.
- Migration: a Bot that is in a Group, a channel or another conversation than its owner's Bot Chat, or that others can open or call as a guest, or that its owner has called as a guest, becomes `everywhere`; every other Bot becomes `me`.
- **Per Group**, `bot_places` also gets `reply_in`, `use_access`, `instructions` (≤ 4 000 characters) and `notes`. The owner sets them. The Group's instructions go in front of a T3 thread's first message, and again when they have changed since that thread last got them.
- **Outside people** get the Group's instructions, never notes. A turn whose payload someone else wrote (an event, a webhook, a Connection) gets no notes, always asks, and passes both on to what follows it: the turn after an Approval and the Bots it hands work to.
- **Who goes on in a T3 thread.** A T3 thread mixes all that was ever said in it. In one place (`bots/threads.ts`), as a turn starts and however it was woken, the server decides which one it goes on in:
  1. Every turn has an origin: a person (the owner or a member), a run of the owner's automation, what an event or a webhook brought, or an outside person (one who asked, or a Connection's run). What follows from a turn, after an Approval or by handing work on, keeps its origin. T3 threads of these four are never mixed: a member's turn doesn't go on in a visitor's, nor a visitor's where a run answered the members.
  2. Once a turn at owner level used what is the owner's alone in it (the notes, an owner-only tool, anything outside the turn's conversation), nobody below the owner goes on in it.
  3. It is on the Bot's computer and project of now. An automation's runs share one per place, and only their own, so two webhooks never share one. One for outside people holds one person's turns alone, also when two of them write in one Thread.

  A turn that may not go on starts a new T3 thread with the visible conversation (the last 20 messages) as quoted context. One that goes on also gets what was said meanwhile in the Thread's other T3 threads. No turn that acts on a stranger's words reads internal notes, and one that answers an outside person reads only what they wrote or got in their own Thread, and what other Bots answered to it for them (`readableFor`): no room chat, no room pins, no other visitor, no Bot's answer that never went out, in its prompt and with its tools. It isn't told the room's name or which other Bots there are; it may hand work only to Bots its owner named (`@handle`) in the Bot's soul or instructions, the Group's instructions or the automation's prompt (after an Approval too), and knows them by handle alone. What follows from an internal note, after an Approval too, stays internal.
- **Members and the owner share a Thread's T3 thread** until rule 2 closes it. They talk to the Bot together, and a restart at every change of speaker would lose its work each time. It would protect little: a member's words reach the owner's turn as quoted context anyway, the owner sees them in the Thread and starts the turn themself, and a member's own turn still runs in the members' mode. What a shared T3 thread does show members is what the Bot read or ran for the owner in it.
- **Access is looked at twice.** A turn that waited checks its asker again as it starts: blocked, gone from the conversation, no longer allowed or paused ends it, and a lower level counts.
- **The owner's own.** `soul`, `instructions` and `t3ProjectName` go to a Bot's owner only; everyone else gets "" wherever the Bot is listed.
- **Whom a turn answers.** `bot_turns.contact_id` says it, decided once as the turn is queued: the outside person who asked, or whose message woke the run; `x_unknown` when nobody can say who; NULL for members. Its prompt, T3 thread, Thread title and tools all follow it. What follows from the turn keeps it.
- **Requests between Bots.** When a Bot hands work to another on a turn for an outside person, that is a request with a state of its own (`team_requests`; the rules are `teams/requestMachine.ts`): `open`, then once `answered`, `failed` or `dropped`.
  - The answer is the asked Bot's last word. While it has a turn going, waits for a Bot it asked itself, or waits for its owner's Approval (which has no time limit), the request stays open; "I asked…" is never the answer.
  - `answered` and `failed` wake the Bot that asked, with the answer or a short reason that says nothing of what went wrong ("its computer is offline"). What that Bot writes goes to the person. The answer itself never goes out, whoever owns the Thread, and nobody but the Bot that asked reads it on a turn for that person.
  - A Bot whose computer is away gets ten minutes, as long as `approvals_request` waits; then the one that asked is told, and the work left there doesn't run any more.
  - Being told doesn't count towards the hourly turns: each request has exactly one such turn. There is one request for a Bot and turn. At the run's step limit the Bot that asked is told at once, and once.
  - When a member writes to the person, or someone stops the Bots, open requests are dropped and nobody is woken: a person took over. An internal note changes nothing.
  - Every state is kept in the database. What a crash leaves behind, the scheduler's round (every 15 seconds) finishes.
  - For members nothing changes: they read the answer in the Thread, and no Bot is woken by it.
- **Scratch.** Runs woken by an event or a webhook keep a scratch of their own; it never reaches the owner's runs, nor theirs it. Runs that answer an outside person keep none: it would carry one person's words to the next.
- **An Approval always has a card its owner can answer.** An owner who can't see it where it was asked (they aren't in the conversation, the Thread was deleted, the Bot Chat closed) gets one in their Bot Chat, or for a Group Bot in its default room. With nowhere left, the request is refused, the turn fails and the owner's Inbox says why.
- **Notes per place.** `notes_read` and `notes_write` use the notes of the turn's Group; in a Bot Chat, the Bot's own notes. Notes never cross places: anywhere else (a Chat, a channel, as a guest) the Bot has none. `agents.notes` and `agents.setNotes` take an optional `groupId`. Existing notes stay the Bot Chat's.
- Group admins see each Bot in the Group's settings (`bots.inGroup`, needs `ManageBots`) with its owner, whose computer it runs on, its effective modes, a limit and Remove.
- **In a workspace** (`NAWAH_MODE=workspace`) the only Group people see is the company's. All three kinds make sense: One Group is a Bot for the company's rooms, and Everywhere adds Bot Chats with coworkers, guest mode in their Chats and, when they are on, channels. A hidden Group can't be a home, and a Group Bot whose home is hidden runs nothing until it is shown again or its owner picks another kind. Someone removed from the workspace takes their Group Bots out with them (they become `me`, paused); their other Bots run for nobody until the person is back.

## 3 · Bot templates

### The format

A folder with `nawah-bot.json` at a repository's root or in any folder of it. Text lives in files beside it.

```json
{
  "schema": 1,
  "name": "Bug triager",
  "description": "Sorts new issues and finds duplicates",
  "category": "engineering",
  "license": "MIT",
  "author": { "name": "Example", "url": "https://example.com" },
  "photo": "photo.png",
  "soul": "SOUL.md",
  "instructions": "INSTRUCTIONS.md",
  "chatMode": "threads",
  "skills": ["skills/triage"],
  "automations": [{ "name": "Morning triage", "prompt": "Triage new issues", "when": { "_tag": "weekly", "days": [0, 1, 2, 3, 4], "time": "09:00" } }],
  "connect": [{ "name": "GitHub", "why": "Reads and labels issues" }],
  "firstTask": "Triage the 10 newest issues"
}
```

- `@nawah/contracts` holds the schema (`BotTemplateManifest`) and the resolved form (`BotTemplatePackage`: the manifest with its text and skill files inlined). `packages/templates` holds the pure code used by the server, the client and the gallery job: read a package from a list of files, validate it, digest it, compare two versions, scan it, and convert Grok-style `template.yaml`.
- Limits: 40 files, 256 KB each, 1 MB in total, 20 skills, 10 automations, the soul and instructions limits in `bot.ts`. Text files only, except the photo (PNG, JPEG or WebP, ≤ 512 KB). Paths are relative, without `..`, links or absolute parts.
- Automations carry only triggers that need no room, Connection or webhook: once, weekly, interval, check-in.
- **Never in a template:** messages, notes, project files, computer, project, model account, people, Groups, access, permission mode, gates, or webhook addresses.
- **The scan** answers a list of findings: `error` (invalid file, too large, a secret, no licence when public) and `warning` (scripts or executable code in a skill, commands that pipe a download into a shell, hidden or bidirectional Unicode, text telling the agent to hide things from its owner). Findings name the file and line and never repeat a secret.

### In Nawah

- `bot_templates` (`id`, `author_id`, `bot_id` null, `listed`, `delisted`, `created_at`, `deleted_at`) and `bot_template_versions` (`template_id`, `version`, `digest`, `package` jsonb, `created_at`). `bots.template_source` (jsonb, null): the template id or the repository and path, the version or commit, GitHub's ids, and the digest it was made from. `bots.template_package` is that version whole, to tell an update from the owner's edits, and `bots.template_skills` the skills the Bot has now. `template_previews` keeps what a person was shown from GitHub or a file for a day, so their Bot is made from exactly that.
- RPCs: `templates.draft(botId, edits)` (the package as it would be shared, with findings) · `templates.publish(botId, edits, digest, listed)` (`digest`: the draft's) · `templates.get(ref)` · `templates.list(tab, query, category, sort, cursor)` (Nawah's, this server's listed ones and the community) · `templates.unpublish` · `templates.unlist` · `templates.resolveGithub(link)` · `templates.import(files | text)` · `templates.updateFor(botId)` (the newer version and the difference) · `templates.applyUpdate(botId, digest, fields, skills)`.
- A server template's id is its link's secret (256 random bits). Unpublishing deletes its text; Bots made from it have their own copy.
- Server admins are the server's owner, a workspace's admins and the people named by id in `NAWAH_ADMINS`. They may take a template out of this server's gallery, which its author can't undo: it holds for the Bot, for the same content in another Bot of that author, and after taking it back. They may also stop everything one author shares (`author: true`). The link still works. In a workspace, the templates of someone who is out can't be found, opened or used until they are back.
- Who may make a Bot (`NAWAH_CREATE_BOTS`) and in which mode (`NAWAH_BOT_MAX_ACCESS`) holds for Bots made from a template too.
- No skill is in a draft until the owner picks it. The draft says where each one is: the Bot's folder, the project, or this computer.
- **Create from a template.** `bots.create` takes `template: { ref, digest }`. The server uses the package with exactly that digest, so what was previewed is what is made. Automations are added paused. The new owner picks the computer and the permission mode; the mode is never read from the template. The first task is offered in the composer, never sent by itself.
- **Skills** are files. A Bot with template skills uses its own folder; the connector writes them there (`bot-skills` capability; `Recipe.skills`, optional) in the folders T3's providers read, only under the Bot's folder, and removes only the ones it wrote. Nothing is executed on install. `SKILL.md` is written with `installedSkillFile`, which keeps only `name` and `description` from its front matter, so a skill can't grant itself tools or hooks; text that a provider would run when it loads the skill (`` !`…` ``) is made inert. A skill that can't be written is left out, a line on the turn says so once, and the turn goes on.
- **Files named with `@`.** Claude Code reads a file into the agent's context when a skill or a prompt has `@~/path`, without a tool call or an Approval, and for `CLAUDE.md` once imports from outside were allowed in that folder. `inertImports` puts a space after such an `@`. Every turn's text goes through it (`turnText` in `bots/prompt.ts`), whoever wrote it and whatever it is, except what the owner typed themself for their own turn (not forwarded, nothing attached). So do its title, the recipe of a Bot made from a template (also after the owner edited it) and its skills. The recipe of a Bot that was made without a template is left as it is. The scan warns (`file-import`).
- **Whose folder.** `Recipe.botId` says whose the folder is. A new Bot that gets a handle again starts without the skills, `AGENTS.md` and `CLAUDE.md` Nawah wrote for the one before. What the person changed in those two stays beside them as `AGENTS.previous-1.md`; every other file stays.
- To share a skill, the connector reads it from the owner's computer with `ReadSkill`, only for a name in that Bot's `ListSkills` answer, within the limits above and without following links out of the skill's folder.
- **Share:** a link (`/bots/t/<id>`), a card in a chat, or a downloaded file. A template that isn't listed is still visible to anyone who has the link and an account on this server.
- **Updates** are never applied by themselves, and are applied whole or not at all. The owner sees the difference and chooses which parts to take; their own edits are kept unless they choose otherwise.
- **GitHub links.** `owner/repo`, a repository URL, or a URL to a folder. The server resolves the default branch to a commit and downloads that commit (a link to another branch is refused, since GitHub answers for a fork's commits under the original's name), from GitHub's own hosts only, with size and time limits, and without following redirects elsewhere. A template that isn't in the gallery is marked "Not checked".
- The preview shows everything: soul, instructions, every skill file, automations, what to connect and the findings. A template's text is untrusted and is shown as text.

### The screens

One window of one size (760 × 680; on a phone each step is a page with Back). `apps/one/src/features/new`: sheets `NewBot`, `ShareBotTemplate`, `TemplateUpdate`.

- **New Bot.** 1: "Who is this Bot for?" (three picture cards; One Group asks which) and "Start from": from scratch or a template. 2: the computer by name and state, its own folder or a project, name and handle, permission mode, model, and, from scratch, the personality and instructions. The mode shown is the one that will run; the one stored is the one chosen, so another model later runs it. With no computer connected, the page gives the command that connects one. Then the Bot Chat opens, or a Group Bot's first Room, with the first task in the composer.
- **Gallery.** From New Bot and from Settings › My Bots. Search with sort and category inside it, tabs All / From Nawah / From this server / Community, a GitHub link or a file. Pages of 30 load as it scrolls and only the rows on screen are drawn.
- **Preview.** Text with line numbers, in full (400 lines at a time; a skill's files are drawn as they are opened). In a line where the scan finds hidden characters, each shows by its code, such as `U+202E`, a run of them once with how many. Only the author's and the repository's `https` links can be followed. A finding opens its line.
- **Changed meanwhile.** Create asks for the template again first. Another digest, or a block, shows the new preview and says so.
- **What was shown is what goes out.** Sharing sends the digest of the draft on screen, and a file is made from the draft of the edits on screen. When the Bot changed meanwhile, the parts that did are named and nothing goes out until the owner presses again.
- **Share.** Skills are off until picked, and those of the whole computer are apart. Sharing again starts from what is shared now and names the parts that changed. "Everyone, through GitHub" downloads a zip and shares nothing here.
- **The link** opens the preview over the chats, after signing in when needed. In a chat it shows as a card. Outside Nawah it has only Nawah's general card, since a template needs an account.
- **`TemplateNotice`** (profile, General): the template's name, a newer version, or that it was taken down. An update lists the differences by part; parts the owner edited start as "Keep mine".

## 4 · Public gallery

- **Listing.** A public GitHub repository with the topic `nawah-bot` and at least one valid `nawah-bot.json` is listed. Nobody submits or approves anything.
- **The job** is `packages/registry`, run hourly by a GitHub Actions workflow in this repository. It searches by topic, reads each repository at its newest commit, runs the scan, and publishes `v1/index.json` and one package file per digest to the `registry` branch, which holds a single commit. An unchanged commit isn't read again. An error on one repository doesn't stop the others, and a failed search never empties the index.
- An entry has the repository, path, commit, digest, name, description, category, author, licence, stars, `updatedAt`, warnings and `source` (`nawah`, `community` or `catalogue`). Rejected templates are listed in `v1/rejected.json` with the reason, so authors can see why.
- `packages/registry/blocklist.json` names repositories and owners, by GitHub's permanent id and by name, and digests that are removed. `bots.template_source` stores the repository and owner ids too, so a rename doesn't hide a block. The index carries it, and a Bot made from a blocked template shows its owner a warning.
- **Repository code is data.** The job never installs, imports or runs anything from a scanned repository. The workflow's token can write only to this repository's contents, and scanned text never reaches a shell command.
- **Seed.** The Nawah templates and the converted templates of `cobusgreyling/grok-bot-templates` (MIT, commit `4f3f28b`), each with its author, licence text and link.
- The server reads the index from `BOT_REGISTRY_URL` (default: this repository's `registry` branch; `off` turns the community part off), at most once an hour, checks every package against its digest, and keeps the last good copy in `template_gallery`, one for all instances. Nawah's own templates come with the server and need no network.
- **Gallery UI:** From Nawah, From this server, Community; search, categories, sorted by stars or newest. No install counts are collected.

## Tests

- Migrations: a Bot of each `runs_on` value; a Bot in and out of Groups.
- The mode table: owner, trusted, user, outside and wake turns, with and without a place, a limit and Full access.
- Prefix rules: chained commands, substitutions, quotes, newlines and the refused programs.
- Every cell of the kind table, through the RPCs.
- Notes and instructions never cross places.
- Templates: path escapes, limits, secrets, digests that don't match, an update that keeps the owner's edits.
- The gallery job against recorded responses, with a hostile repository.

## Owner decisions (2026-12-22)

1. A Bot runs only on its owner's computer.
2. Templates replace running someone else's Bot, in the style of Grok Bot's templates.
3. The gallery fills itself from GitHub, as skills.sh does, with no submissions.
4. Members stay on Ask in a Group until the owner raises it. "Just me" Bots stay out of Groups.
