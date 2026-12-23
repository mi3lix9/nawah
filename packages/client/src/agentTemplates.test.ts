import { assert, describe, it } from "@effect/vitest"
import { AutomationDraft, ConnectionDraft, DEFAULT_GATES } from "@nawah/contracts"
import { Schema } from "effect"
import {
  AGENT_TEMPLATES,
  connectionRef,
  findTemplate,
  missingChoices,
  planLines,
  planTemplate,
  runPlan,
  TEMPLATE_AREAS,
  TemplateIncomplete,
  templateName,
  templateRoleName,
  templatesIn,
  templateSub,
} from "./agentTemplates.ts"

const choices = (bots: Record<string, string>) => ({
  groupId: "g_team",
  roomId: "r_support",
  conversationId: "c_support",
  bots,
  timeZone: "Asia/Riyadh",
})
const allBots = (roles: ReadonlyArray<string>) => Object.fromEntries(roles.map((r) => [r, `b_${r}`]))

describe("agentTemplates", () => {
  it("every area has templates, and every template has words", () => {
    for (const a of TEMPLATE_AREAS) assert.isAbove(templatesIn(a).length, 0)
    for (const tpl of AGENT_TEMPLATES) {
      assert.notStrictEqual(templateName(tpl), `tpl.${tpl.id}`)
      assert.notStrictEqual(templateSub(tpl), `tpl.${tpl.id}.sub`)
      for (const r of tpl.roles) assert.notStrictEqual(templateRoleName(r), `tpl.role.${r}`)
    }
  })

  it("every planned draft decodes as the contracts want it", () => {
    const decodeA = Schema.decodeUnknownSync(AutomationDraft)
    const decodeC = Schema.decodeUnknownSync(ConnectionDraft)
    for (const tpl of AGENT_TEMPLATES)
      for (const p of planTemplate(tpl, choices(allBots(tpl.roles)))) {
        if (p.tag === "automations.save") decodeA(p.payload.draft)
        if (p.tag === "connections.save") decodeC(p.payload.draft)
      }
  })

  it("support desk: Bot settings, then the email Connection, then automations naming it", () => {
    const plan = planTemplate(findTemplate("support")!, choices({ front: "b_atlas", eng: "b_coder" }))
    assert.deepStrictEqual(
      plan.map((p) => p.tag),
      ["agents.updateBot", "agents.updateBot", "connections.save", "automations.save", "automations.save"],
    )
    const front = plan[0]!
    assert.strictEqual(front.tag === "agents.updateBot" && front.payload.gates?.promise, "always")
    // Gates not in the template keep what the Bot has.
    assert.strictEqual(front.tag === "agents.updateBot" && front.payload.gates?.outsideCode, DEFAULT_GATES.outsideCode)
    const first = plan[3]!
    assert.strictEqual(first.tag, "automations.save")
    if (first.tag === "automations.save") {
      assert.deepStrictEqual(first.payload.draft.when, { _tag: "connection", connectionId: connectionRef(0) as never })
      assert.strictEqual(first.payload.botId, "b_atlas")
    }
    const closed = plan[4]!
    if (closed.tag === "automations.save")
      assert.deepStrictEqual(closed.payload.draft.when, {
        _tag: "event",
        event: "thread-closed",
        groupId: "g_team" as never,
        roomId: "r_support" as never,
      })
  })

  it("a room target posts in the picked room; a check-in starts fresh", () => {
    const brief = planTemplate(findTemplate("briefing")!, choices({ assistant: "b_atlas" })).at(-1)!
    if (brief.tag === "automations.save")
      assert.deepStrictEqual(brief.payload.draft.target, { _tag: "conversation", conversationId: "c_support" as never })
    const checkIn = planTemplate(findTemplate("follow-ups")!, choices({ assistant: "b_atlas" })).at(-1)!
    if (checkIn.tag === "automations.save") {
      assert.strictEqual(checkIn.payload.draft.thread, "fresh")
      assert.strictEqual(checkIn.payload.draft.skipIfNothingNew, true)
    }
  })

  it("refuses without a Bot for every role, or without a room", () => {
    const tpl = findTemplate("code-crew")!
    assert.deepStrictEqual(missingChoices(tpl, { bots: { lead: "b_1" }, roomId: null }), {
      roles: ["coder", "qa"],
      room: false,
    })
    assert.throws(() => planTemplate(tpl, choices({ lead: "b_1" })), TemplateIncomplete)
    assert.strictEqual(missingChoices(findTemplate("support")!, { bots: {}, roomId: null }).room, true)
  })

  it("lists what it will add", () => {
    const lines = planLines(planTemplate(findTemplate("on-call")!, choices({ ops: "b_ops" })))
    assert.deepStrictEqual(
      lines.map((l) => l.kind),
      ["bot", "connection", "automation"],
    )
  })

  it("runPlan puts each new connection's id into the automations", async () => {
    const calls: Array<[string, unknown]> = []
    await runPlan(
      planTemplate(findTemplate("support")!, choices({ front: "b_atlas", eng: "b_coder" })),
      async (tag, payload) => {
        calls.push([tag, payload])
        return tag === "connections.save" ? { id: "cn_new" } : {}
      },
    )
    const saved = calls
      .filter(([tag]) => tag === "automations.save")
      .map(([, p]) => (p as { draft: AutomationDraft }).draft.when)
    assert.deepStrictEqual(saved[0], { _tag: "connection", connectionId: "cn_new" as never })
    assert.strictEqual(calls.length, 5)
  })

  it("a Bot for one Group posts in its room where a template says its own chat", () => {
    const room = { _tag: "conversation", conversationId: "c_general" } as never
    const plan = planTemplate(
      findTemplate("briefing")!,
      choices({ assistant: "b_atlas" }),
      undefined,
      () => true,
      () => room,
    )
    const [task] = plan.flatMap((p) => (p.tag === "automations.save" ? [p.payload.draft.target] : []))
    assert.deepStrictEqual(task, room)
  })
})
