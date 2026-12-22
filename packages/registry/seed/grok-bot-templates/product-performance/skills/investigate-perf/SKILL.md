---
name: investigate-perf
description: "A named latency, error, or resource hotspot needs an evidence write-up from dashboards, traces, and code — without touching alerts or production."
---

# Investigate Perf

## What you need

- Symptom and time window (e.g. checkout latency since yesterday's release)
- Observability dashboards, traces, or flamegraphs the owner can open
- Source-control links (GitHub) for the suspected change

## Steps

1. Restate the symptom and window. List which dashboards and traces you actually opened.
2. Identify the highest-confidence hotspot with screenshots or direct links.
3. Separate facts (what the chart shows) from hypotheses (why).
4. Map to a commit or PR when the connector shows one. Do not change alerts, flags, or production settings.

## Check the result

The hotspot has a link or screenshot. Facts and hypotheses are labeled. Alerts and production settings are unchanged.

## What to return

Short write-up: Symptom, Window, Hotspot, Facts, Hypotheses, Next check, Action log.

## What needs approval

Do not change alerts, feature flags, or production settings. Do not page anyone or merge a "fix" PR.
