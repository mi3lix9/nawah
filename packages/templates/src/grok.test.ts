import { describe, expect, it } from "@effect/vitest"
import { cadenceTrigger, convertGrokTemplate } from "./grok.ts"

const template = `
id: ci-sweeper
name: CI Sweeper
category: ops
job: >
  Own a report of CI failures. Official Grok Bot use case.
tagline: Report failures.
soul: >
  You report. Week one is L1. You do not mute checks.
autonomy: L1
plugins: [GitHub, Acme]
sources:
  - Known flakes in /workspace/ci/
  - https://docs.x.ai/grok-bot/bots
  - Gmail via Settings → Plugins
deliverable: A report.
approval_never: [merge]
approval_ask: [posting a comment]
first_task: Sweep CI. Write it to /workspace/ci.md.
no_data: Say so and stop.
working_style: [Lead with the result]
never: [Do not merge, Do not invent numbers]
skills: [sweep-ci, not-here]
routine: { id: weekday-ci, cadence: "weekdays 09:00 in the Bot timezone", skill: sweep-ci }
handoffs:
  - { to: drafter, when: The failure needs an issue }
  - { to: unknown, when: Never }
`
const skill = `
id: sweep-ci
name: Sweep CI
when_to_use: 'CI is red: list "why"'
inputs: [The repository]
sequence: [Open the log, Quote the error]
approval: Do not merge.
`

describe("convertGrokTemplate", () => {
  it("turns its fields into a Nawah template", () => {
    const converted = convertGrokTemplate({ template, skills: [skill], bots: { drafter: "Issue Drafter" } })
    expect(converted.findings).toEqual([])
    expect(converted.package).toMatchObject({
      name: "CI Sweeper",
      category: "operations",
      soul: "You report. You do not mute checks.\n",
      firstTask: "Sweep CI. Write it to `ci.md` in your folder.",
      automations: [{ name: "Sweep CI", when: { _tag: "weekly", days: [1, 2, 3, 4, 5], time: "09:00" } }],
      connect: [{ name: "GitHub" }, { name: "Acme", why: "The template works with it" }],
    })
    expect(converted.package!.instructions).toBe(`# CI Sweeper

Own a report of CI failures.

## Sources

- Known flakes in \`ci/\` in your folder
- Gmail

## How you work

- Lead with the result

## What you deliver

A report.

## Ask your owner before

- Posting a comment

## Never

- Merge
- Invent numbers

## When something is missing

Say so and stop.

## Work for another Bot

If the Bot named here is in the Group, hand over to it. If not, tell your owner.

- Issue Drafter: the failure needs an issue
`)
    expect(converted.package!.skills[0]!.files[0]!.text).toContain(
      '---\nname: sweep-ci\ndescription: "CI is red: list \\"why\\""\n---\n\n# Sweep CI\n',
    )
    expect([...converted.dropped].sort()).toEqual([
      "handoffs: unknown",
      "job (part)",
      "skills: not-here (its file isn't here)",
      "soul (part)",
      "sources[1]",
    ])
  })

  it("mentions a schedule it can't express in the instructions", () => {
    const monthly = template.replace("weekdays 09:00 in the Bot timezone", "first of the month")
    const { package: pkg } = convertGrokTemplate({ template: monthly, skills: [skill] })
    expect(pkg!.automations).toEqual([])
    expect(pkg!.instructions).toContain("## Schedule\n\nMeant to run: first of the month.")
  })

  it("gives no files for something else, or for a skill that would leave the folder", () => {
    for (const bad of ["", "[", "a: 1", "[".repeat(50_000), "x".repeat(70_000)])
      expect(convertGrokTemplate({ template: bad })).toMatchObject({ package: null, files: [] })
    const escaping = convertGrokTemplate({
      template: template.replace("[sweep-ci, not-here]", "[../../x]"),
      skills: [skill.replace("id: sweep-ci", "id: ../../x")],
    })
    expect(escaping).toMatchObject({ package: null, files: [] })
  })

  it("isn't slow on long words", () => {
    const started = performance.now()
    convertGrokTemplate({ template: template.replace("A report.", "A".repeat(60_000)) })
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe("cadenceTrigger", () => {
  it("reads weekdays, weeknights, one day and daily", () => {
    expect(cadenceTrigger("Mondays 10:00 in the Bot timezone")).toEqual({ _tag: "weekly", days: [1], time: "10:00" })
    expect(cadenceTrigger("weeknights 18:00")).toMatchObject({ days: [1, 2, 3, 4, 5] })
    expect(cadenceTrigger("daily 07:30")).toMatchObject({ days: [0, 1, 2, 3, 4, 5, 6] })
    for (const other of ["hourly", "Mondays", "Someday 10:00", "Mondays 25:00"])
      expect(cadenceTrigger(other)).toBeNull()
  })
})
