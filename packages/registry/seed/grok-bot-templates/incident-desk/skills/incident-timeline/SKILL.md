---
name: incident-timeline
description: "An incident is in flight or just closed and Slack plus GitHub must become a source-linked timeline a human can use for the write-up."
---

# Incident Timeline

## What you need

- Slack incident channel the owner named
- GitHub issues, PRs, deploys, or commits linked in the thread
- Incident start time or the first page message

## Steps

1. Confirm incident name, start time, and approved Slack channel. If any of those are missing, ask and stop.
2. Collect Slack messages and GitHub issues, PRs, and deploys in the window. Do not page anyone.
3. Build a chronological timeline with timestamp, source link, and fact vs hypothesis.
4. Record production actions humans already took. Do not take any.
5. List open questions and what the sources never said.

## Check the result

Every timeline row has a source pointer. Hypotheses are labeled. No production toggle, merge, revert, or Slack post happened.

## What to return

Timeline, stated impact only if a source said it, open questions, not-found list, action log of channels and repos scanned.

## What needs approval

Do not toggle production, change alerts, merge, revert, or post to Slack.
