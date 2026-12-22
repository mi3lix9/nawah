---
name: cloud-bill-note
description: "A cloud invoice or usage notice arrived and the owner needs a note of what moved, with recommendations — not console edits."
---

# Cloud Bill Note

## What you need

- Gmail invoices or billing notices
- Google Drive cost export if attached
- Last period's note if it exists in your folder

## Steps

1. Pull this period's invoice or export. The billed total is the denominator.
2. Diff against the last note if present. Name services that moved and by how much.
3. Write recommendations (rightsize, reserved, anomaly) only with numbers from the bill.
4. Draft questions for the owner. Do not change the cloud account.
5. Write the note to `cloud-spend.md` in your folder.

## Check the result

Period total matches the invoice or the gap is explained. No line item is invented. No console, budget, or reservation change happened.

## What to return

Bill note: total, movers, recommendations, owner questions, action log.

## What needs approval

Do not change cloud accounts, budgets, or reservations. Do not pay the invoice.
