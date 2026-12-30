import { ReportRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { Decisions } from "./Decisions.ts"
import { ReportService } from "./ReportService.ts"
import { ReportSignals } from "./ReportSignals.ts"

/** The ReportRpcs handlers of one socket. */
export const reportHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const reports = yield* ReportService
  const decisions = yield* Decisions
  const signals = yield* ReportSignals
  return ReportRpcs.of({
    "reports.status": () => reports.status(me),
    "reports.changes": () => signals.changes(me),
    "reports.preview": ({ target }) => reports.preview(me, target),
    "reports.send": ({ target, reason, note, earlier }) => reports.send(me, target, reason, note, earlier),
    "reports.mine": () => reports.mine(me),
    "reports.appeal": ({ decisionId, text }) => reports.appeal(me, decisionId, text),
    "reports.list": ({ closed, offset }) => reports.list(me, closed, offset),
    "reports.get": ({ id }) => reports.get(me, id),
    "reports.decide": ({ id, ...what }) => decisions.decide(me, id, what),
    "reports.keep": ({ id, keep }) => reports.keep(me, id, keep),
    "reports.answerAppeal": ({ decisionId, accept, reply }) => decisions.answerAppeal(me, decisionId, accept, reply),
    "reports.person": ({ personId }) => reports.person(me, personId),
    "reports.sanction": ({ personId, action, days, reason }) => decisions.sanction(me, personId, action, days, reason),
    "reports.trusted": () => reports.trusted(me),
    "reports.setTrusted": ({ personId, on }) => reports.setTrusted(me, personId, on),
    "reports.inGroup": ({ groupId }) => reports.inGroup(me, groupId),
    "reports.decideInGroup": ({ id, action, reason }) => decisions.decideInGroup(me, id, action, reason),
  })
})
