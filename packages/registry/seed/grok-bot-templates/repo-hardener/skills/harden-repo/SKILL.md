---
name: harden-repo
description: "A repository needs a security and hygiene review that recommends issues and PRs without touching main or branch protection."
---

# Harden Repo

## What you need

- GitHub repository
- Org or repo settings the connector can read
- Optional prior harden notes in `repo-hardener/` in your folder

## Steps

1. Read default branch, protection summary, CODEOWNERS, secret scanning, Dependabot, and workflow permissions as the connector exposes them.
2. List concrete gaps with paths or setting names. Separate facts (what is off) from inferences (what an attacker could do).
3. Draft recommended issues and PR titles/bodies. Do not open them.
4. Never push to main. Never change branch protection, required reviewers, or org policies.

## Check the result

Each finding cites a setting, file, or workflow. No invented scanners. Main is untouched. Branch protection is unchanged.

## What to return

Hygiene pack: Findings, Recommended issues, Recommended PRs, Out of scope, Action log.

## What needs approval

Do not push, merge, publish, or change production. Do not edit branch protection or org security settings. Filing issues waits for the owner.
