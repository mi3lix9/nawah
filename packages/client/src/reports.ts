// Reporting, for views on any platform (specs/safety/REPORTS.md). The server decides everything; this says what to offer.
import {
  type InboxItem,
  type MyDecision,
  REPORT_ANSWER_MS,
  REPORT_NOTICES,
  type ReportCase,
  type ReportNotice,
  type ReportStatus,
  type ReportTarget,
  type Standing,
} from "@nawah/contracts"
import { tReport } from "./reportWords.ts"
import { sameId } from "./live.ts"
import type { Store } from "./store.ts"

export const withReports = (store: Store, reports: ReportStatus | null): Store => ({ ...store, reports })

/**
 * Report is offered: the server takes reports and somebody answers them, and it isn't mine. `ownerId`: who wrote it, made
 * it or runs it, when that is known.
 */
export const canReport = (store: Store, ownerId: string | null = null): boolean =>
  store.reports?.open === true && !(ownerId !== null && sameId(ownerId, store.me?.person.id))

/** A sticker I reported: I don't see it any more. */
export const isReportedSticker = (store: Store, id: string): boolean =>
  store.reports?.stickers.some((s) => sameId(s, id)) ?? false

/** The suspension that runs at `now`; the server lets me write again the moment it ends. */
export const suspension = (store: Store, now: number): Standing | null => {
  const s = store.reports?.standing
  return s && s.kind === "suspended" && (s.until ?? 0) > now ? s : null
}

const isNotice = (notice: string): notice is ReportNotice => (REPORT_NOTICES as ReadonlyArray<string>).includes(notice)

/** What an Inbox item from the server itself says; the server's English for one this app doesn't know. */
export const noticeWords = (item: Pick<InboxItem, "notice" | "preview">): string =>
  item.notice !== null && isNotice(item.notice) ? tReport(`report.n.${item.notice}`) : item.preview

/** Where it leads: the report, for who may read it, or the decisions about me. */
export const noticeOpens = (item: Pick<InboxItem, "notice">): "reports" | "mine" | null => {
  switch (item.notice) {
    case "report-new":
    case "report-late":
    case "report-appeal":
      return "reports"
    case "decision":
    case "appeal-accepted":
    case "appeal-refused":
      return "mine"
    default:
      return null
  }
}

/** It waits longer than the policies promise. */
export const isLate = (c: Pick<ReportCase, "openedAt" | "closedAt">, now: number): boolean =>
  c.closedAt === null && now - c.openedAt > REPORT_ANSWER_MS

/** The heading of a decision about me. */
export const myDecisionTitle = (d: MyDecision, now: number): string => {
  const kind = tReport(`report.kind.${d.kind}`)
  switch (d.action) {
    case "suspend":
      return tReport(!d.undone && (d.until ?? 0) > now ? "report.mine.suspend" : "report.mine.suspendWas")
    case "ban":
      return tReport(d.undone ? "report.mine.banWas" : "report.mine.ban")
    case "remove-bot":
      return tReport("report.mine.remove-bot")
    case "close":
      return tReport("report.mine.close", { kind })
    default:
      return tReport("report.mine.delete", { kind })
  }
}

export const sameTarget = (a: ReportTarget, b: ReportTarget): boolean => a.kind === b.kind && sameId(a.id, b.id)
