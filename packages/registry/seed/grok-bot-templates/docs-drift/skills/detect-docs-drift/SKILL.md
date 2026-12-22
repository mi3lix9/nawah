---
name: detect-docs-drift
description: "README, API docs, or comments claim behavior that the current code may not match, and the owner needs a draft doc diff — not a commit."
---

# Detect Docs Drift

## What you need

- GitHub repository or attached docs plus code
- Paths the owner named (README, API docs, OpenAPI, generated refs)
- Optional last-known-good tag

## Steps

1. Open the named docs and the code they describe (routes, flags, types, CLI).
2. List each drift as doc claim vs code fact, with paths.
3. Draft a doc diff the owner can paste. Prefer the smallest truthful edit.
4. Do not commit, push, or merge. Do not "fix" the code to match a wrong README.

## Check the result

Every drift cites a doc path and a code path. No invented APIs. The deliverable is a draft, unpublished.

## What to return

Drift table plus a proposed doc patch. Action log of files read.

## What needs approval

Do not commit, merge, or publish the docs. Do not edit GitHub wiki or the production doc site.
