---
name: reproduce-bug
description: "A bug report must become a reproduction pack in staging with steps, expected vs actual, environment, and evidence — not a guess in the comments."
---

# Reproduce Bug

## What you need

- Bug report or ticket
- Staging URL and approved test credentials via secure handoff (never chat)
- Browser and OS constraints if the report named them

## Steps

1. Read the report. List what is actually specified vs guessed.
2. Reproduce in staging with a fresh test account. Never production customer data.
3. Capture exact steps, expected, actual, screenshots, console/network notes.
4. If you cannot reproduce, write the attempts and stop. Do not close the ticket.

## Check the result

Steps are numbered and were actually performed. Screenshots match the claimed actual. No production customer data was used.

## What to return

Repro pack: environment, steps, expected, actual, evidence, minimal test case or "could not reproduce".

## What needs approval

Do not use production data. Do not change production settings. Do not file the GitHub issue unless asked — hand that to issue-drafter.
