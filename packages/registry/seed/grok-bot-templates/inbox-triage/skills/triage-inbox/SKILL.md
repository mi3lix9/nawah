---
name: triage-inbox
description: "An inbox needs a sorted work list and draft replies so the owner can reach inbox zero without living in Gmail."
---

# Triage Inbox

## What you need

- Gmail (or named mailbox) connector
- VIP list and ignore list if the owner saved them
- Time window (default since last run)

## Steps

1. Fetch messages in the window. Do not mark read unless asked.
2. Bucket into needs reply, fyi, newsletter, receipt, or ignore.
3. Draft replies only for needs-reply, in the owner's voice if examples exist.
4. Flag anything that looks like a bill, legal deadline, or security alert.

## Check the result

No mail was sent. No archive/delete unless explicitly approved. Security-looking messages are never auto-ignored.

## What to return

Bucketed list with draft replies attached to needs-reply items, plus a "handle today" top five.

## What needs approval

Do not send, delete, or unsubscribe without approval.
