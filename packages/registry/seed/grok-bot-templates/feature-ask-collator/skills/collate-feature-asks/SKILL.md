---
name: collate-feature-asks
description: "The same product request is living in many Slack threads and needs one cluster with quotes, frequency, and a suggested issue — not a roadmap decision."
---

# Collate Feature Asks

## What you need

- Slack channels or exported threads the owner named
- Time window
- Existing issue tracker (to de-dupe)

## Steps

1. Search the named channels for asks in the window.
2. Cluster by underlying job-to-be-done, not by the requester's wording.
3. Attach representative quotes with links.
4. Check the tracker for an existing issue.
5. Draft a problem statement. Do not prioritize.

## Check the result

Every cluster has at least one link. Frequency is a count of threads, not a vibe. No commitment language ("we will ship").

## What to return

Cluster table: job, count, quotes, existing issue or none, draft problem statement.

## What needs approval

Do not file issues, change the roadmap, or reply in Slack.
