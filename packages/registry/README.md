# Bot template gallery

Anyone can publish a Bot template. Put it in a public GitHub repository, add the topic `nawah-bot`, and it is listed within the hour. Nobody submits or approves anything.

## Make a template

A template is a folder with a `nawah-bot.json` and the text files it names. It can be the whole repository or any folder in it, and one repository can hold up to 50.

```
bug-triager/
  nawah-bot.json
  SOUL.md
  INSTRUCTIONS.md
  LICENSE
  skills/triage/SKILL.md
```

```json
{
  "schema": 1,
  "name": "Bug triager",
  "description": "Sorts new issues and finds duplicates",
  "category": "engineering",
  "license": "MIT",
  "author": { "name": "Example", "url": "https://example.com" },
  "soul": "SOUL.md",
  "instructions": "INSTRUCTIONS.md",
  "skills": ["skills/triage"],
  "automations": [
    {
      "name": "Morning triage",
      "prompt": "Triage new issues",
      "when": { "_tag": "weekly", "days": [1, 2, 3, 4, 5], "time": "09:00" }
    }
  ],
  "connect": [{ "name": "GitHub", "why": "Reads and labels issues" }],
  "firstTask": "Triage the 10 newest issues"
}
```

| Field | Takes |
|---|---|
| `schema`, `name`, `description`, `category` | Required. The name has at most 60 characters, the description 300 |
| `license` | Required in the gallery: a short name such as `MIT`. Put the full text in `LICENSE` beside the manifest |
| `soul`, `instructions` | Markdown files: who the Bot is, and what it does. At least one |
| `skills` | Folders, each with a `SKILL.md` that starts with a `name` and a `description` |
| `automations` | `once`, `weekly` (0 is Sunday), `interval` or `check-in`. They arrive paused |
| `connect` | Services the new owner connects themselves, and why |
| `photo` | A PNG, JPEG or WebP picture |
| `chatMode` | `threads` or `single` |
| `author`, `firstTask` | Optional |

Categories: assistant, engineering, product, research, writing, marketing, sales, support, operations, finance, legal, personal, bots.

A template can't choose a computer, a model, a permission mode or who may use the Bot. Its new owner does.

## Check it

From a clone of this repository, after `bun install`:

```sh
bun packages/registry/src/bin.ts check ~/code/my-bots
```

It checks every template in the folder exactly as the gallery does, and prints the file and line of each problem.

## Publish it

Push it to a public repository and [add the topic](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics) `nawah-bot`.

Not listed after an hour? The reason is in [`v1/rejected.json`](https://github.com/mi3lix9/nawah/blob/registry/v1/rejected.json).

## What isn't listed

- No `license`, or a `nawah-bot.json` that isn't valid.
- A name or author that starts with “Nawah”, or looks like it.
- A secret anywhere in the template: a key, a token, a webhook address, a password in a link. Make a new one, since the old one is already public.
- More than 40 files, 256 KB in a file, 512 KB in the photo or 1 MB in total.
- Files that aren't text, links, submodules, and paths that leave the folder. Names have only letters, digits, spaces and `. _ - + ( ) @ ,`, and no two may differ only in case.
- Files that set up an agent, such as `CLAUDE.md`, `AGENTS.md`, `settings.json`, `mcp.json` or a `hooks` folder, and a second `SKILL.md` inside a skill.
- A fork, except for templates in folders the original doesn't have.

Hidden files in a skill are left out, and so is a photo's metadata, such as where it was taken.

One repository can list 50 templates, one owner 100, and the gallery holds 5,000, those with the most stars first.

Listed, with a warning people see before they use it:

- Scripts, commands that run when a skill loads, and downloads piped into a shell.
- A skill that lets itself use tools without approval (`allowed-tools`, `hooks`). Nawah keeps only `name` and `description` when it installs a skill.
- Invisible characters, and characters that change the order text is shown in.
- Text that tells the Bot to keep something from its owner.

## Updates and removal

- **Update:** push to the default branch. The gallery follows within the hour. Bots already made don't change: their owners see what is new and choose what to take.
- **Remove:** delete the template, remove the topic, or make the repository private. It goes within the hour. Bots already made keep working.
- **Rename:** nothing to do.
- **Take down someone else's:** open an issue. [`blocklist.json`](blocklist.json) removes a repository, an owner, or one version by its digest, and warns the owners of Bots made from it.

```json
{
  "repositories": [{ "id": 123456, "name": "owner/name" }],
  "owners": [{ "id": 7890, "name": "owner" }],
  "digests": ["<sha-256>"]
}
```

Copy `id` from `repositoryId` or `ownerId` in `v1/index.json`. It still matches after a rename; a name alone (`"id": null`) doesn't.

## How it works

[`registry.yml`](../../.github/workflows/registry.yml) runs every hour and pushes to the `registry` branch only when something changed. The branch is always a single commit, so it stays as large as what it holds.

| File | What |
|---|---|
| `v1/index.json` | Every listed template, and the blocklist |
| `v1/packages/<digest>.json` | One template with all its text, named by its SHA-256 digest |
| `v1/rejected.json` | What isn't listed, and why |
| `v1/state.json` | The job's notes, to skip repositories nothing was pushed to |

- What it reads is data. It never installs, runs or imports anything from a repository, and checks each one in a thread that is stopped after 20 seconds.
- A repository that can't be read keeps its last good entry, and is tried again after 2 hours, then 4, up to a week. Only a clear answer that it is gone takes it out, and a failed search changes nothing.
- A repository may cost 40 API requests, an owner 10 repositories a run, and a tenth of the hourly quota stays unused. Whoever waited longest is read first.
- After changing a check, raise `SCAN_VERSION` in [`src/registry.ts`](src/registry.ts), so every repository is read again.
- GitHub pauses scheduled workflows after 60 days without a commit in the repository.

`seed/` holds the templates the gallery starts with: Nawah's own, and 47 from [cobusgreyling/grok-bot-templates](https://github.com/cobusgreyling/grok-bot-templates) (MIT). [`seed/convert.ts`](seed/convert.ts) wrote them.
