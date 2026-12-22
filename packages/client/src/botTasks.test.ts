import { assert, describe, it } from "@effect/vitest"
import { AutomationDraft, type AutomationTrigger, type Initiative } from "@nawah/contracts"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import { Schema } from "effect"
import { afterEach } from "vitest"
import {
  initiativeFor,
  initiativeSwitches,
  presetDraft,
  TASK_PRESETS,
  taskAr,
  taskBlock,
  type TaskContext,
  taskEn,
  taskLine,
  taskMoment,
  taskName,
  type TaskNames,
  taskReady,
  taskSentence,
  taskWhen,
  withKind,
  withTasksOn,
} from "./botTasks.ts"

const now = new Date(2026, 11, 21, 10, 20).getTime()
const c: TaskContext = { now, timeZone: "Asia/Riyadh", groupId: "g_1", connectionId: "cn_1" }
const names: TaskNames = {
  place: (_g, room) => (room ? "#general" : "Design"),
  room: () => "Design › #general",
  connection: () => "Support",
}
const words = (d: AutomationDraft) =>
  taskSentence(d, "Atlas", names, now)
    .map((p) => p.text)
    .join("")
const nine = new Date(2000, 0, 1, 9).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })

afterEach(() => setLocale("en"))

describe("taskSentence", () => {
  const summary = presetDraft("summary", c)
  it("reads as one sentence", () =>
    assert.strictEqual(
      words(summary),
      `Weekdays at ${nine}, Atlas does this: “Summarise what changed since yesterday in three points” and posts in the Bot's chat.`,
    ))
  it("its parts name the fields they stand for", () =>
    assert.deepStrictEqual(
      taskSentence(summary, "Atlas", names, now).flatMap((p) => (p.field ? [p.field] : [])),
      ["when", "time", "what", "where"],
    ))
  it("follows what is picked", () => {
    assert.include(words({ ...summary, skipIfNothingNew: true }), "only if there is something new")
    assert.include(words({ ...summary, target: { _tag: "quiet" } }), "and doesn't post.")
    assert.include(
      words({ ...summary, target: { _tag: "conversation", conversationId: "c_1" as never } }),
      "posts in Design › #general",
    )
    assert.include(words({ ...summary, prompt: "" }), "what you write below")
    assert.match(words(presetDraft("watch", c)), /^Every hour, Atlas checks: .*only if something needs you\.$/)
  })
  it("a prompt with braces stays as it was written", () =>
    assert.include(words({ ...summary, prompt: "Fill {where} and {bot}" }), "“Fill {where} and {bot}”"))
  it("cuts a long prompt between words", () => {
    const long = words({ ...summary, prompt: "word ".repeat(60) })
    assert.include(long, "word…”")
    assert.isBelow(long.length, 200)
  })
  it("reads in Arabic too", () => {
    setLocale("ar")
    assert.match(words(presetDraft("summary", c)), /^أيام العمل الساعة .*، ينفّذ Atlas: «.*» ويرسله في محادثة البوت\.$/)
  })
  it("every word is translated", () => assert.deepStrictEqual(parityIssues(taskEn, taskAr), []))
})

describe("taskWhen and taskLine", () => {
  const event = (e: Partial<Extract<AutomationTrigger, { _tag: "event" }>>): AutomationTrigger => ({
    _tag: "event",
    event: "member-joined",
    groupId: "g_1" as never,
    roomId: null,
    ...e,
  })
  const cases: ReadonlyArray<readonly [AutomationTrigger, string]> = [
    [event({}), "When someone joins Design"],
    [event({ event: "new-message", roomId: "r_1" as never }), "On a new message in #general"],
    [event({ event: "tag-added", tag: "bug" }), "When #bug is added in Design"],
    [event({ event: "no-reply", idleMinutes: 90 }), "When nobody replies for 1 h 30 min in Design"],
    [{ _tag: "connection", connectionId: "cn_1" as never }, "When a message comes through Support"],
    [{ _tag: "webhook" }, "When another app calls its link"],
    [{ _tag: "interval", minutes: 30 }, "Every 30 min"],
  ]
  for (const [when, expected] of cases) it(expected, () => assert.strictEqual(taskWhen(when, names, now), expected))
  it("says where it posts", () => {
    assert.strictEqual(
      taskLine({ when: event({}), target: { _tag: "in-place" } }, names),
      "When someone joins Design, in that same Thread",
    )
    assert.strictEqual(
      taskLine({ when: event({}), target: { _tag: "quiet" } }, names),
      "When someone joins Design, without posting",
    )
  })
  it("days near now have names, before and after", () => {
    const at = (day: number) => new Date(2026, 11, day, 9).getTime()
    assert.strictEqual(taskMoment(at(21), now), `today at ${nine}`)
    assert.strictEqual(taskMoment(at(22), now), `tomorrow at ${nine}`)
    assert.strictEqual(taskMoment(at(20), now), `yesterday at ${nine}`)
    assert.include(taskMoment(at(28), now), "28")
  })
})

describe("taskName", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["Brief me on what changed. Then list my Threads.", "Brief me on what changed"],
    ["\n\n- **Check** the `main` build\nand more", "Check the main build"],
    ["", "Task"],
  ]
  for (const [prompt, name] of cases) it(JSON.stringify(prompt), () => assert.strictEqual(taskName(prompt), name))
  it("always fits a task's name, also with emoji and no spaces", () => {
    for (const p of ["a ".repeat(200), "x".repeat(200), "🙂".repeat(100)]) {
      const name = taskName(p)
      assert.isAtMost(name.length, 60)
      assert.isFalse(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(name))
    }
  })
})

describe("presets", () => {
  const kinds = {
    summary: "weekly",
    remind: "once",
    watch: "check-in",
    event: "event",
    app: "connection",
    blank: "weekly",
  }
  for (const p of TASK_PRESETS)
    it(`${p} is ready to start once it says what to do`, () => {
      const d = { ...presetDraft(p, c), prompt: "Do it" }
      assert.strictEqual(d.when._tag, kinds[p])
      assert.isTrue(taskReady(d))
      assert.doesNotThrow(() => Schema.decodeUnknownSync(AutomationDraft)({ ...d, name: taskName(d.prompt) }))
    })
  it("a reminder is ahead", () => {
    const w = presetDraft("remind", c).when
    assert.isTrue(w._tag === "once" && w.at > now)
  })
  it("another app without a Connection gets a link of its own", () =>
    assert.strictEqual(presetDraft("app", { ...c, connectionId: null }).when._tag, "webhook"))
  it("isn't ready without what it needs", () => {
    const d = { ...presetDraft("event", { ...c, groupId: null }), prompt: "Do it" }
    assert.isFalse(taskReady(d))
    assert.isFalse(taskReady(presetDraft("blank", c)))
    assert.isFalse(taskReady({ ...d, when: { _tag: "weekly", days: [], time: "09:00" } }))
  })
  it("changing the kind keeps the words, and drops a place only an event has", () => {
    const d = { ...presetDraft("app", c), prompt: "Do it", name: "Mine" }
    const next = withKind(d, "weekly", c)
    assert.deepStrictEqual([next.prompt, next.name, next.target._tag], ["Do it", "Mine", "bot-chat"])
    assert.strictEqual(withKind(d, "event", c).target._tag, "in-place")
  })
})

describe("initiative", () => {
  const bot = (initiative: Initiative, paused = false) => ({ initiative, paused })
  const weekly = { kind: "weekly", createdBy: "owner" } as const
  const watch = { kind: "check-in", createdBy: "owner" } as const
  const own = { kind: "once", createdBy: "bot" } as const
  it("off runs nothing", () => {
    for (const x of [weekly, watch, own]) assert.strictEqual(taskBlock(bot("off"), x), "off")
  })
  it("schedules runs the owner's tasks, not check-ins or the Bot's own", () =>
    assert.deepStrictEqual(
      [weekly, watch, own].map((x) => taskBlock(bot("schedules"), x)),
      [null, "full", "full"],
    ))
  it("full runs all, and a paused Bot none", () => {
    for (const x of [weekly, watch, own]) {
      assert.isNull(taskBlock(bot("full"), x))
      assert.strictEqual(taskBlock(bot("full", true), x), "paused")
    }
  })
  it("a task asks for no more than it needs, and never lowers the level", () => {
    assert.strictEqual(initiativeFor("off", "weekly"), "schedules")
    assert.strictEqual(initiativeFor("schedules", "check-in"), "full")
    assert.strictEqual(initiativeFor("full", "weekly"), "full")
  })
  it("two switches reach all three levels", () => {
    assert.deepStrictEqual(initiativeSwitches("off"), { tasks: false, followUps: false })
    assert.deepStrictEqual(initiativeSwitches("schedules"), { tasks: true, followUps: false })
    assert.deepStrictEqual(initiativeSwitches("full"), { tasks: true, followUps: true })
    assert.strictEqual(withTasksOn(false, "full"), "off")
    assert.strictEqual(withTasksOn(true, "full"), "full")
    assert.strictEqual(withTasksOn(true, null), "schedules")
  })
})
