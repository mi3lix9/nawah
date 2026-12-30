// The server stores a few lines in English (why a run started, how a turn ended, a gate's request). These show the
// ones we know in the app's language; anything else, a Bot's own words above all, stays exactly as it is.
import type { Approval, Message } from "@nawah/contracts"
import { locale, makeT, type Translation } from "@nawah/ui/i18n"
import { actionLine, toolStepWords } from "./actionWords.ts"
import { everyWords, isWeekdays, weekdayShort } from "./agentWords.ts"

const en = {
  "server.stopped": "Stopped.",
  "server.againstRules": "Stopped: this reply breaks the server's rules.",
  "server.interruptedOffline": "Interrupted: your computer went offline.",
  "server.interruptedRestart": "Interrupted: the server restarted.",
  "server.stoppedDeleted": "Stopped: the Bot was deleted.",
  "server.failedSomething": "Failed: something went wrong.",
  "server.somethingWrong": "Something went wrong.",
  "server.failed": "Failed: {why}",
  "server.notStarted": "Couldn't start this turn: {why}",
  "server.needsApproval": "Needs approval",
  "server.question": "Asks a question",
  "server.answered": "Answered",
  "server.allowed": "Allowed",
  "server.alwaysAllowed": "Always allowed",
  "server.denied": "Denied",
  "server.expired": "Expired",
  "server.newConversation": "Started fresh",
  "server.approval": "Approval",
  "server.askedElsewhere": "Asked in another chat",
  "server.nothingNew": "Nothing new",
  "server.waitingToPost": "Waiting for your Approval to post",
  "server.automationDeleted": "The automation was deleted",
  "server.paused": "The Bot is paused",
  "server.initiative": "The Bot's initiative doesn't allow this automation",
  "server.outsideHours": "Outside active hours",
  "server.previousRun": "The previous run hasn't ended",
  "server.busy": "The Bot is busy",
  "server.noRoom": "The Bot's Group has no room you both see",
  "server.noCard": "It needed your Approval, but there is no chat left to ask you in",
  "server.channelsOff": "Channels are off on this server",
  "server.scheduled": "Scheduled",
  "server.checkIn": "Check-in",
  "server.webhook": "Webhook",
  "server.event": "Event",
  "server.newMessage": "New message",
  "server.runNow": "Run now",
  "server.everyDay": "Every day",
  "server.weekdays": "Weekdays",
  "server.missed": "{reason} ({n} missed)",
  "server.answer": "{answer}: {what}",
  "server.postIn": "Post in {room}",
  "server.sendTo": "Send this reply to {name}",
  "server.sendThrough": "Send this reply to {name} through {via}",
  "server.byRule": "Allowed by your rule",
} as const
const ar: Translation<typeof en> = {
  "server.stopped": "توقف.",
  "server.againstRules": "توقف: يخالف هذا الرد قواعد الخادم.",
  "server.interruptedOffline": "انقطع: حاسوبك لم يعد متصلًا.",
  "server.interruptedRestart": "انقطع: أُعيد تشغيل الخادم.",
  "server.stoppedDeleted": "توقف: حُذف البوت.",
  "server.failedSomething": "لم ينجح: حدث خطأ ما.",
  "server.somethingWrong": "حدث خطأ ما.",
  "server.failed": "لم ينجح: {why}",
  "server.notStarted": "تعذّر البدء: {why}",
  "server.needsApproval": "يحتاج إلى موافقة",
  "server.question": "يطرح سؤالًا",
  "server.answered": "أُجيب",
  "server.allowed": "سُمح به",
  "server.alwaysAllowed": "سُمح به دائمًا",
  "server.denied": "رُفض",
  "server.expired": "انتهت مهلته",
  "server.newConversation": "بداية جديدة",
  "server.approval": "موافقة",
  "server.askedElsewhere": "طُلبت في محادثة أخرى",
  "server.nothingNew": "لا جديد",
  "server.waitingToPost": "ينتظر موافقتك لينشر",
  "server.automationDeleted": "حُذفت المهمة",
  "server.paused": "البوت متوقف مؤقتًا",
  "server.initiative": "إعدادات البوت لا تسمح بهذه المهمة",
  "server.outsideHours": "خارج أوقات العمل",
  "server.previousRun": "المرة السابقة لم تنتهِ بعد",
  "server.busy": "البوت مشغول",
  "server.noRoom": "لا توجد في مجموعة البوت غرفة تريانها معًا",
  "server.noCard": "احتاج إلى موافقتك، ولم تبقَ محادثة ليسألك فيها",
  "server.channelsOff": "القنوات متوقفة على هذا الخادم",
  "server.scheduled": "في موعدها",
  "server.checkIn": "تفقّد",
  "server.webhook": "Webhook",
  "server.event": "حدث",
  "server.newMessage": "رسالة جديدة",
  "server.runNow": "شُغّلت الآن",
  "server.everyDay": "كل يوم",
  "server.weekdays": "أيام العمل",
  "server.missed": "{reason} (فاتت {n})",
  "server.answer": "{answer}: {what}",
  "server.postIn": "النشر في {room}",
  "server.sendTo": "إرسال هذا الرد إلى {name}",
  "server.sendThrough": "إرسال هذا الرد إلى {name} عبر {via}",
  "server.byRule": "سمحت به قاعدتك",
}
export const serverEn: typeof en = en
export const serverAr = ar
const tServer = makeT(en, ar)

type Key = keyof typeof en
/** Whole lines without anything to fill in, by their English. */
const LINES = new Map<string, Key>(
  (Object.entries(en) as Array<[Key, string]>).flatMap(([key, text]) => (text.includes("{") ? [] : [[text, key]])),
)
/** Lines the server still writes with a word the app no longer uses: shown in today's words, in English too. */
const REWORDED = new Map<string, Key>([
  ["New conversation", "server.newConversation"],
  ["Asked in another conversation", "server.askedElsewhere"],
  ["It needed your Approval, but there is no conversation left to ask you in", "server.noCard"],
])
const line = (s: string): string | null => {
  const key = REWORDED.get(s) ?? LINES.get(s)
  return key ? tServer(key) : null
}
const isolate = (s: string) => `\u2068${s}\u2069`

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** Why a run started: "Weekdays 09:00", "Sun, Mon 09:00", "Every 30 min", "Denied: git push". null: not one we know. */
const knownReason = (s: string): string | null => {
  const missed = /^(.*) \((\d+) missed\)$/s.exec(s)
  if (missed) {
    const reason = knownReason(missed[1]!)
    return reason && tServer("server.missed", { reason, n: missed[2]! })
  }
  const weekly = /^(.+) (\d\d:\d\d)$/.exec(s)
  if (weekly) {
    const [, days, time] = weekly as unknown as [string, string, string]
    const names = days.split(", ").map((d) => DAYS.indexOf(d))
    const words = names.includes(-1)
      ? line(days)
      : isWeekdays(names)
        ? tServer("server.weekdays")
        : names.map(weekdayShort).join(locale() === "ar" ? "، " : ", ")
    return words && `${words} ${time}`
  }
  const every = /^Every (\d+) min$/.exec(s)
  if (every) return everyWords(Number(every[1]))
  const answer = /^(Allowed|Denied): (.+)$/s.exec(s)
  if (answer) return tServer("server.answer", { answer: line(answer[1]!)!, what: isolate(answer[2]!) })
  return line(s)
}
/** English stays as the server wrote it, but for a reworded line, alone or after a task's name. */
const shown = (s: string, known: (s: string) => string | null) => {
  if (locale() !== "en") return known(s) ?? s
  const at = s.lastIndexOf(" · ")
  const tail = at < 0 ? s : s.slice(at + 3)
  const key = REWORDED.get(tail)
  return key ? s.slice(0, s.length - tail.length) + tServer(key) : s
}

export const reasonWords = (reason: string): string => shown(reason, knownReason)

/** A run's one line: the server's own reasons for skipping or failing, or what the Bot said. */
export const runSummaryWords = (summary: string): string => shown(summary, (s) => knownEnd(s) ?? knownReason(s))

/** The system line a run leaves: "Briefing · Weekdays 09:00". The task's name is its owner's. */
export const automationRunWords = (body: string): string =>
  shown(body, (s) => {
    const at = s.lastIndexOf(" · ")
    if (at < 0) return null
    const [name, reason] = [s.slice(0, at), s.slice(at + 3)]
    const words = knownReason(reason)
    return words && `${name === "Approval" ? tServer("server.approval") : name} · ${words}`
  })

/** T3 used to name a run's Thread after our English prompt ("Tidy: Sun, Mon, Tue 09:00"): the run's own line says it better. */
export const isPromptTitle = (m: Pick<Message, "body" | "ref" | "threadTitle">): boolean => {
  if (m.ref !== "automation-run" || m.threadTitle === null) return false
  const [days] = m.body.slice(m.body.lastIndexOf(" · ") + 3).split(" ")
  return /^Woken by/i.test(m.threadTitle) || (/^[A-Z][a-z]{2},$/.test(days ?? "") && m.threadTitle.includes(days!))
}

/** How a turn ended, when the server says it. */
const knownEnd = (s: string): string | null => {
  const failed = /^(Failed|Couldn't start this turn): (.+)$/s.exec(s)
  return (
    line(s) ??
    (failed
      ? tServer(failed[1] === "Failed" ? "server.failed" : "server.notStarted", { why: isolate(failed[2]!) })
      : null)
  )
}

/** The lines the server writes under what a Bot said: only its last paragraph can be one. */
const ENDS = /^(Stopped|Interrupted|Failed|Couldn't start this turn)\b/

/** A message's body in the app's language where the server wrote it; people's and Bots' own words are never touched. */
export const bodyWords = (m: Pick<Message, "kind" | "body" | "ref">): string => {
  switch (m.kind) {
    case "bot-reply":
      // In English it stays whole: nothing a Bot said is reworded.
      if (locale() === "en") return m.body
      return shown(m.body, (s) => {
        const at = s.lastIndexOf("\n\n")
        const last = at < 0 ? s : s.slice(at + 2)
        const words = ENDS.test(last) ? knownEnd(last) : null
        return words && (at < 0 ? words : `${s.slice(0, at)}\n\n${words}`)
      })
    case "approval":
      return shown(m.body, line)
    case "bot-step":
      return toolStepWords(m.ref, m.body) ?? shown(m.body, knownReason)
    case "system":
      return m.ref === "automation-run"
        ? automationRunWords(m.body)
        : m.ref === "new-conversation" || m.ref === "automation-quiet"
          ? shown(m.body, line)
          : m.body
    default:
      return m.body
  }
}

/** What an Approval asks for: a gate's request is the server's sentence, anything else is the command itself. */
export const approvalWords = (a: Pick<Approval, "reason" | "summary"> & Partial<Pick<Approval, "action">>): string =>
  a.action
    ? actionLine({ action: a.action })!
    : a.reason !== "gate"
      ? a.summary
      : shown(a.summary, (s) => {
          const post = /^Post in (#.+)$/.exec(s)
          if (post) return tServer("server.postIn", { room: isolate(post[1]!) })
          const send = /^Send this reply to (.+?)(?: through (.+))?$/.exec(s)
          if (!send) return null
          const name = isolate(send[1]!)
          return send[2]
            ? tServer("server.sendThrough", { name, via: isolate(send[2]) })
            : tServer("server.sendTo", { name })
        })
