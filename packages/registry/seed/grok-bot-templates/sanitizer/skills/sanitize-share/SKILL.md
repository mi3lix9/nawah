---
name: sanitize-share
description: "The owner wants to share a Bot as a public template and needs the instructions, skills, and automations stripped of secrets, customer data, and internal URLs before the link goes out."
---

# Sanitize Share

## What you need

- The Bot's current instructions, skill list, and automation prompts
- Optional extra files the owner is about to attach to the profile

## Steps

1. Read the instructions and any skill/automation prompts.
2. Flag API keys, tokens, emails, customer names, internal hostnames, and staging URLs.
3. Propose redacted instructions. Do not silently delete standing safety rules.
4. Confirm share-safe so identity, job, boundary, and first task remain; secrets gone.

## Check the result

No key-shaped strings, no @customer domains, no .internal hosts. Approval boundaries are still present after redaction.

## What to return

A share-safe profile and a diff of what was removed, plus a reminder that the link is public and does not copy the computer or logins.

## What needs approval

Do not create the public share link yourself. The owner copies it from the Bot after they accept the redaction.
