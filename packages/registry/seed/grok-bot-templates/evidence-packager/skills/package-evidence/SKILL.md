---
name: package-evidence
description: "An agent or Bot run finished and a human needs an evidence pack before a ship/block verdict — what happened, what was verified, what was not."
---

# Package Evidence

## What you need

- Run notes, logs, diffs, or conversation
- The original request and constraints
- Test or review output when it exists

## Steps

1. Restate the request and the claimed outcome.
2. Collect artifacts that actually exist (links, files, command output).
3. Mark each claim verified / unverified / contradicted.
4. List residual risk and what a human still has to look at.
5. Do not issue the verdict. That is the human's job.

## Check the result

No claim is marked verified without an artifact pointer. Missing tests are listed as missing, not implied by a green story.

## What to return

Evidence pack: Request, Artifacts, Verified, Unverified, Residual risk, Questions for the verdict.

## What needs approval

Do not merge, deploy, or tag a release. Do not write the human's rationale for them.
