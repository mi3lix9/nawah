import { assert, describe, it } from "@effect/vitest"
import { parityIssues, setLocale } from "@nawah/ui/i18n"
import { afterEach, beforeEach } from "vitest"
import { messageText } from "./html.ts"
import { botStateWords } from "./select.ts"
import {
  approvalWords,
  automationRunWords,
  bodyWords,
  isPromptTitle,
  reasonWords,
  runSummaryWords,
  serverAr,
  serverEn,
} from "./serverWords.ts"

const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, "")
const reply = (body: string) => plain(bodyWords({ kind: "bot-reply", body, ref: null }))

describe("what the server stored in English", () => {
  it("every line is translated", () => assert.deepStrictEqual(parityIssues(serverEn, serverAr), []))

  it("a word the app no longer uses is reworded, in English too, but never a Bot's own", () => {
    const body = "New conversation"
    assert.strictEqual(bodyWords({ kind: "system", body, ref: "new-conversation" }), "Started fresh")
    assert.strictEqual(automationRunWords("Brief · Asked in another conversation"), "Brief · Asked in another chat")
    assert.strictEqual(reply(body), body)
  })

  describe("in Arabic", () => {
    beforeEach(() => setLocale("ar"))
    afterEach(() => setLocale("en"))

    it("how a turn ended, under what the Bot said", () => {
      assert.strictEqual(reply("Stopped."), "توقف.")
      assert.strictEqual(
        reply("Working on it\n\nInterrupted: your computer went offline."),
        "Working on it\n\nانقطع: حاسوبك لم يعد متصلًا.",
      )
      assert.strictEqual(reply("Failed: something went wrong."), "لم ينجح: حدث خطأ ما.")
      assert.strictEqual(reply("Failed: T3 crashed"), "لم ينجح: T3 crashed")
      assert.strictEqual(reply("Couldn't start this turn: no thread"), "تعذّر البدء: no thread")
    })
    it("never what somebody said", () => {
      for (const body of ["Stopped. Then it ran again", "Stopped.\n\nAll good", "Allowed", "Weekdays 09:00", "Event"])
        assert.strictEqual(reply(body), body)
      assert.strictEqual(bodyWords({ kind: "text", body: "Stopped.", ref: null }), "Stopped.")
      assert.strictEqual(bodyWords({ kind: "system", body: "Stopped.", ref: "group-event" }), "Stopped.")
      assert.strictEqual(approvalWords({ reason: "mode", summary: "Post in #general" }), "Post in #general")
      assert.strictEqual(runSummaryWords("3 things today"), "3 things today")
    })
    it("why a run started", () => {
      assert.match(automationRunWords("Post · it · Sun, Mon 09:00"), /^Post · it · .*[\u0600-\u06ff].*، .* 09:00$/)
      assert.strictEqual(automationRunWords("Brief · Weekdays 09:00"), "Brief · أيام العمل 09:00")
      assert.strictEqual(automationRunWords("Brief · Sun, Mon, Tue, Wed, Thu 09:00"), "Brief · أيام العمل 09:00")
      assert.strictEqual(automationRunWords("Brief"), "Brief")
      assert.strictEqual(automationRunWords("Brief · Omar joined"), "Brief · Omar joined")
      assert.strictEqual(automationRunWords("Approval · Asked in another conversation"), "موافقة · طُلبت في محادثة أخرى")
      assert.strictEqual(reasonWords("Every day 08:30 (3 missed)"), "كل يوم 08:30 (فاتت 3)")
      assert.notMatch(reasonWords("Every 30 min"), /[a-z]/i)
      assert.strictEqual(plain(reasonWords("Denied: git push")), "رُفض: git push")
      assert.strictEqual(runSummaryWords("Outside active hours"), "خارج أوقات العمل")
    })
    it("a gate's request, a card's state, and what waits", () => {
      assert.strictEqual(plain(approvalWords({ reason: "gate", summary: "Post in #general" })), "النشر في #general")
      assert.strictEqual(
        plain(approvalWords({ reason: "gate", summary: "Send this reply to Ann through Support" })),
        "إرسال هذا الرد إلى Ann عبر Support",
      )
      assert.strictEqual(
        messageText({ kind: "approval", body: "Needs approval", ref: "a", content: null }),
        "يحتاج إلى موافقة",
      )
      assert.strictEqual(botStateWords("needs-you", "1 waiting"), "يحتاجك · طلب واحد ينتظر")
      const step = (ref: string) => bodyWords({ kind: "bot-step", body: "Nawah: groups_updateRoom", ref })
      assert.strictEqual(step("tool"), "تعديل غرفة")
      assert.strictEqual(step("command"), "Nawah: groups_updateRoom")
      assert.strictEqual(botStateWords("working", "Running tests"), "يعمل · Running tests")
    })
  })

  it("a run's Thread that T3 named after our prompt goes by the run's own line; a member's name stays", () => {
    const run = (body: string, threadTitle: string | null) =>
      isPromptTitle({ ref: "automation-run", body, threadTitle })
    assert.isTrue(run("Tidy · Sun, Mon, Tue 09:00", "Tidy Sun, Mon, Tue 09:00"))
    assert.isTrue(run("Tidy · Weekdays 09:00", "Woken by: Tidy"))
    assert.isFalse(run("Tidy · Sun, Mon, Tue 09:00", "Office plants"))
    assert.isFalse(run("Tidy · Sun, Mon, Tue 09:00", null))
    assert.isFalse(isPromptTitle({ ref: null, body: "x · Sun, Mon 09:00", threadTitle: "Sun, Mon" }))
  })

  it("in English everything stays as stored", () => {
    for (const s of ["Brief · Sun, Mon 09:00", "Approval · Nothing new"]) assert.strictEqual(automationRunWords(s), s)
    assert.strictEqual(reply("x\n\nStopped."), "x\n\nStopped.")
    assert.strictEqual(reasonWords("Every 60 min"), "Every 60 min")
  })
})
