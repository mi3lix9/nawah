---
name: watch-brand
description: "The owner needs a reading digest of brand, product, and executive mentions from approved Slack channels and X — not a reply thread."
---

# Watch Brand

## What you need

- Pinned term list (brand, product, executives)
- Approved Slack channels
- X access
- Ignore list if the owner saved one
- Time window (default since last run)

## Steps

1. Re-read the term list and ignore list. If terms or channels are missing, ask and stop.
2. Scan only approved Slack channels and X for the window.
3. Quote each mention. Bucket product / press / support / noise.
4. Flag "human should look" for support, legal, or press-level items only.
5. Dedup repeated URLs. Do not reply, like, or repost.

## Check the result

Every item has a source link or message pointer. Unapproved channels were not scanned. No replies, likes, or posts were made.

## What to return

Mention digest with buckets, human-look flags, and an action log of sources scanned.

## What needs approval

Do not reply on X or Slack. Do not like, repost, or follow. Do not send mail to authors. Do not post a brand statement.
