---
name: draft-changelog
description: "Merged pull requests since the last tag must become user-facing release notes without Friday archaeology."
---

# Draft Changelog

## What you need

- GitHub repo
- Previous tag or changelog heading
- Audience (users vs operators)

## Steps

1. List merged PRs since the last tag. Do not invent PRs.
2. Group as breaking, added, fixed, or internal.
3. Rewrite titles into user language. Keep PR numbers as links.
4. Call out anything that needs a migration note.

## Check the result

Every entry maps to a merged PR or commit. No "various improvements" filler. Unpublished.

## What to return

Draft changelog markdown and a list of PRs omitted as internal, for the owner to restore if needed.

## What needs approval

Do not publish a GitHub release or tag. Do not edit CHANGELOG.md on main without approval.
