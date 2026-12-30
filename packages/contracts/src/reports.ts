import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Media } from "./content.ts"
import { ApiError } from "./errors.ts"
import { GroupId, Millis, PersonId } from "./ids.ts"
import { Person } from "./person.ts"
import { StickerId } from "./sticker.ts"

// Reporting, deciding, suspending and appealing (specs/safety/REPORTS.md). An RPC group of its own on the same socket,
// like ConsentRpcs: NawahRpcs is at TypeScript's depth limit. A server from before it doesn't know these calls: the app
// then shows no Report button.

export const ReportCaseId = Schema.String.pipe(Schema.brand("ReportCaseId"))
export type ReportCaseId = typeof ReportCaseId.Type
export const DecisionId = Schema.String.pipe(Schema.brand("DecisionId"))
export type DecisionId = typeof DecisionId.Type

export const REPORT_KINDS = ["message", "person", "group", "channel", "story", "sticker", "bot"] as const
export const ReportKind = Schema.Literals(REPORT_KINDS)
export type ReportKind = typeof ReportKind.Type

export const ReportTarget = Schema.Struct({
  kind: ReportKind,
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
})
export type ReportTarget = typeof ReportTarget.Type

/** In the order the sheet lists them. */
export const REPORT_REASONS = [
  "spam",
  "harassment",
  "hate",
  "sexual",
  "intimate-image",
  "violence",
  "child",
  "copyright",
  "other",
] as const
export const ReportReason = Schema.Literals(REPORT_REASONS)
export type ReportReason = typeof ReportReason.Type

export const MAX_REPORT_NOTE = 1000
export const MAX_DECISION_REASON = 500
export const MAX_APPEAL = 2000
/** Earlier messages that go along with a reported one. */
export const EARLIER_MESSAGES = 5
export const REPORTS_PER_DAY = 20
/** Reports that a child is in danger have a count of their own, so the limit never stands in their way. */
export const CHILD_REPORTS_PER_DAY = 10
/** Reports by this many people hide a public item. */
export const REPORTS_TO_HIDE = 3
const DAY = 86_400_000
export const APPEAL_WINDOW_MS = 30 * DAY
export const APPEAL_ANSWER_MS = 14 * DAY
export const REPORTS_KEPT_MS = 90 * DAY
/** What the policies promise. */
export const REPORT_ANSWER_MS = DAY
export const SUSPEND_DAYS = [1, 7, 30] as const
export const SuspendDays = Schema.Literals(SUSPEND_DAYS)
export type SuspendDays = typeof SuspendDays.Type

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max))
const reasonText = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_DECISION_REASON))
const appealText = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_APPEAL))

/** An account as a report names it; a Channel for an unsigned Post. */
export const ReportWho = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  handle: Schema.NullOr(Schema.String),
})
export type ReportWho = typeof ReportWho.Type

/** The copy of what was reported, as it was then. What the sheet shows before sending is the same. */
export const ReportedItem = Schema.Struct({
  kind: ReportKind,
  id: Schema.String,
  /** Who wrote or made it; null for a person, Group, Channel or Bot, which `name` names. */
  by: Schema.NullOr(ReportWho),
  name: Schema.NullOr(Schema.String),
  /** A Channel's description, a handle, a Bot's website. */
  about: Schema.NullOr(Schema.String),
  /** Everything it says: text, a poll with its options, a list, a place, a contact. */
  words: Schema.String,
  /** The source of a Bot's page. */
  page: Schema.NullOr(Schema.String),
  files: Schema.Array(Media),
  /** Before sending: the profile photo goes along. In a report it is one of `files`. */
  photo: Schema.Boolean,
  /** "Group · Room" or the Channel; null in a Chat. */
  place: Schema.NullOr(Schema.String),
  at: Schema.NullOr(Millis),
})
export type ReportedItem = typeof ReportedItem.Type

export const ReportPreview = Schema.Struct({ item: ReportedItem, earlier: Schema.Array(ReportedItem) })
export type ReportPreview = typeof ReportPreview.Type

export const DECISION_ACTIONS = ["dismiss", "delete", "suspend", "ban", "close", "remove-bot", "lift"] as const
/** `lift` ends a suspension or ban early. */
export const DecisionAction = Schema.Literals(DECISION_ACTIONS)
export type DecisionAction = typeof DecisionAction.Type

export const Appeal = Schema.Struct({
  text: Schema.String,
  at: Millis,
  dueAt: Millis,
  /** Null while it waits. The answer is final. */
  accepted: Schema.NullOr(Schema.Boolean),
  reply: Schema.NullOr(Schema.String),
  answeredAt: Schema.NullOr(Millis),
})
export type Appeal = typeof Appeal.Type

/** A decision about me or something of mine. It never says who made it. */
export const MyDecision = Schema.Struct({
  id: DecisionId,
  action: DecisionAction,
  kind: ReportKind,
  /** What it was about, in a few of its own words; "" when nothing can be said. */
  excerpt: Schema.String,
  /** Null: it is about someone's safety and can't be told. */
  reason: Schema.NullOr(Schema.String),
  at: Millis,
  /** The end of a suspension. */
  until: Schema.NullOr(Millis),
  /** Until when I can appeal; null: I did, or it can't be appealed. */
  appealUntil: Schema.NullOr(Millis),
  appeal: Schema.NullOr(Appeal),
  undone: Schema.Boolean,
})
export type MyDecision = typeof MyDecision.Type

export const Standing = Schema.Struct({
  kind: Schema.Literals(["suspended", "banned"]),
  until: Schema.NullOr(Millis),
  decisionId: DecisionId,
})
export type Standing = typeof Standing.Type

/** What reports mean for me on this server. */
export const ReportStatus = Schema.Struct({
  /** Somebody answers reports here. */
  open: Schema.Boolean,
  /** I'm the server's owner: I choose the trusted people. */
  owner: Schema.Boolean,
  /** I'm the owner or a trusted person: the Reports screen is mine. */
  reviewer: Schema.Boolean,
  /** Open reports and appeals that wait for an answer; 0 for anyone but a reviewer. */
  waiting: Schema.Number,
  /** My suspension; null when I may do everything. */
  standing: Schema.NullOr(Standing),
  /** Stickers I reported: I don't see them any more. */
  stickers: Schema.Array(StickerId),
})
export type ReportStatus = typeof ReportStatus.Type

export const ReportCase = Schema.Struct({
  id: ReportCaseId,
  kind: ReportKind,
  /** The start of what it says, or its name. */
  excerpt: Schema.String,
  subject: Schema.NullOr(ReportWho),
  place: Schema.NullOr(Schema.String),
  child: Schema.Boolean,
  reasons: Schema.Array(ReportReason),
  /** How many people reported it; 0: a decision from a profile. */
  reports: Schema.Number,
  openedAt: Millis,
  closedAt: Schema.NullOr(Millis),
  /** Hidden from others while it waits. */
  hidden: Schema.Boolean,
  /** The last decision. */
  outcome: Schema.NullOr(DecisionAction),
  /** An appeal waits for an answer until then. */
  appealDueAt: Schema.NullOr(Millis),
  /** False on a report about the owner, for a trusted person. */
  canDecide: Schema.Boolean,
  keep: Schema.Boolean,
})
export type ReportCase = typeof ReportCase.Type

export const Decision = Schema.Struct({
  id: DecisionId,
  action: DecisionAction,
  kind: ReportKind,
  reason: Schema.String,
  days: Schema.NullOr(Schema.Number),
  until: Schema.NullOr(Millis),
  by: Schema.NullOr(ReportWho),
  /** A moderator of the Group made it, for the Group. */
  moderator: Schema.Boolean,
  at: Millis,
  /** Neutral words went out instead of the reason. */
  neutral: Schema.Boolean,
  appeal: Schema.NullOr(Appeal),
  undone: Schema.Boolean,
})
export type Decision = typeof Decision.Type

export const ReportEntry = Schema.Struct({
  /** Null: their account is gone, or the report is about whoever reads this. */
  reporter: Schema.NullOr(ReportWho),
  reason: ReportReason,
  note: Schema.String,
  at: Millis,
})
export type ReportEntry = typeof ReportEntry.Type

export const ReportDetail = Schema.Struct({
  case: ReportCase,
  /** The copies, the first one first; more than one when it was edited between two reports. */
  versions: Schema.Array(ReportedItem),
  /** Earlier messages the reporters sent along, oldest first. */
  earlier: Schema.Array(ReportedItem),
  entries: Schema.Array(ReportEntry),
  decisions: Schema.Array(Decision),
  /** Other decisions about the same person, newest first. */
  past: Schema.Array(Decision),
  standing: Schema.NullOr(Standing),
  /** Who child abuse is reported to, when the owner set it. */
  authority: Schema.NullOr(Schema.String),
})
export type ReportDetail = typeof ReportDetail.Type

/** As a moderator of the Group sees one: never who reported or what they wrote. */
export const GroupReport = Schema.Struct({
  id: ReportCaseId,
  item: ReportedItem,
  reasons: Schema.Array(ReportReason),
  openedAt: Millis,
})
export type GroupReport = typeof GroupReport.Type

/** For a reviewer on someone's profile. */
export const PersonRecord = Schema.Struct({
  standing: Schema.NullOr(Standing),
  decisions: Schema.Array(Decision),
  /** False for the owner, and for myself. */
  canAct: Schema.Boolean,
})
export type PersonRecord = typeof PersonRecord.Type

const rpc = <const Tag extends string, const P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: ApiError })

const Id = { id: ReportCaseId }

export const ReportRpcs = RpcGroup.make(
  rpc("reports.status", {}, ReportStatus),
  /** An element each time my status, the reports I may see or the decisions about me may have changed; ask again then. */
  Rpc.make("reports.changes", { success: Schema.Literal("changed"), error: ApiError, stream: true }),

  // reporting
  /** Exactly what `reports.send` would send now. NotFound for what I can't see. */
  rpc("reports.preview", { target: ReportTarget }, ReportPreview),
  /**
   * Conflict (`report-open`) while an earlier report of mine about it waits; Forbidden with `report-limit` past the day's
   * limit, and `reports-closed` where nobody answers.
   */
  rpc(
    "reports.send",
    { target: ReportTarget, reason: ReportReason, note: text(MAX_REPORT_NOTE), earlier: Schema.Boolean },
    Schema.Void,
  ),

  // about me
  /** Decisions about me and what is mine, newest first. */
  rpc("reports.mine", {}, Schema.Array(MyDecision)),
  /** Once, within APPEAL_WINDOW_MS. */
  rpc("reports.appeal", { decisionId: DecisionId, text: appealText }, MyDecision),

  // the Reports screen: the owner and trusted people
  /** Open: child reports first, then the oldest, with closed ones whose appeal waits. Closed: the newest first. */
  rpc(
    "reports.list",
    { closed: Schema.Boolean, offset: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)) },
    Schema.Array(ReportCase),
  ),
  rpc("reports.get", Id, ReportDetail),
  rpc(
    "reports.decide",
    {
      ...Id,
      action: DecisionAction,
      reason: text(MAX_DECISION_REASON),
      /** For `suspend`. */
      days: Schema.NullOr(SuspendDays),
      /** With `suspend` and `ban`: the item goes too. */
      deleteItem: Schema.Boolean,
      /** With `dismiss`: the reporters made it up. */
      madeUp: Schema.Boolean,
    },
    ReportDetail,
  ),
  rpc("reports.keep", { ...Id, keep: Schema.Boolean }, ReportDetail),
  rpc("reports.answerAppeal", { decisionId: DecisionId, accept: Schema.Boolean, reply: reasonText }, ReportDetail),
  rpc("reports.person", { personId: PersonId }, PersonRecord),
  /** Without a report. `lift` ends what runs. */
  rpc(
    "reports.sanction",
    {
      personId: PersonId,
      action: Schema.Literals(["suspend", "ban", "lift"]),
      days: Schema.NullOr(SuspendDays),
      reason: reasonText,
    },
    PersonRecord,
  ),
  /** The trusted people. The owner only, as is `setTrusted`. */
  rpc("reports.trusted", {}, Schema.Array(Person)),
  rpc("reports.setTrusted", { personId: PersonId, on: Schema.Boolean }, Schema.Array(Person)),

  // a Group's moderators
  /** Open reports about messages in rooms of the Group where I hold ManageMessages. */
  rpc("reports.inGroup", { groupId: GroupId }, Schema.Array(GroupReport)),
  /** `dismiss` takes it off the Group's list; the owner still has it. */
  rpc(
    "reports.decideInGroup",
    { ...Id, action: Schema.Literals(["delete", "dismiss"]), reason: text(MAX_DECISION_REASON) },
    Schema.Void,
  ),
)

/** `POST /api/auth/appeal`: someone banned can't sign in, so their password says who they are. */
export const BannedAppeal = Schema.Struct({ email: Schema.String, password: Schema.String, text: appealText })
/** In the 403 of a sign-in by someone banned, and the answer to `BannedAppeal`. */
export const BannedAnswer = Schema.Struct({
  ban: MyDecision.pipe(Schema.NullOr, Schema.withDecodingDefaultKey(Effect.succeed(null))),
})

/** What an Inbox item with `notice` set is about. */
export const REPORT_NOTICES = [
  "report-new",
  "report-late",
  "report-appeal",
  "report-acted",
  "report-dismissed",
  "decision",
  "appeal-accepted",
  "appeal-refused",
] as const
export type ReportNotice = (typeof REPORT_NOTICES)[number]
