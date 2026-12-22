---
name: review-pr-risk
description: "An open pull request needs a review that starts with what can break, what is untested, and what the description promised but the diff did not do."
---

# Review PR Risk

## What you need

- GitHub connector or a pasted PR URL
- Repository access on this computer if already cloned
- CI logs linked from the PR when present

## Steps

1. Open the PR. If you cannot, stop and say so.
2. Read the description, the diff, and CI — in that order.
3. List breakage risk with file paths.
4. List untested paths. If CI is missing, write "CI not found" rather than "tests look fine".
5. Diff the description against the diff (context gap).
6. Nits last. Verdict is one of request changes, comment, or approve-with-notes.

## Check the result

Every risk cites a path. No invented files. No coverage percentages unless they appear in CI output. Facts and inferences are labeled.

## What to return

A review pack with Risk, Tests, Context gap, Nits, Verdict, Action log. Not posted as a GitHub comment unless approved.

## What needs approval

Never merge, push, comment on GitHub, request reviewers, or change status checks without explicit in-chat approval.
