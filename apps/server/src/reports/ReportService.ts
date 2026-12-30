import {
  APPEAL_ANSWER_MS,
  CHILD_REPORTS_PER_DAY,
  Conflict,
  Forbidden,
  known,
  NotFound,
  REPORTS_KEPT_MS,
  REPORTS_PER_DAY,
  REPORTS_TO_HIDE,
  type DecisionId,
  type GroupId,
  type GroupReport,
  type Media,
  type MyDecision,
  type Person,
  type PersonId,
  type PersonRecord,
  type ReportCase,
  type ReportCaseId,
  type ReportDetail,
  type ReportEntry,
  type ReportPreview,
  type ReportReason,
  type ReportStatus,
  type ReportTarget,
  type ReportedItem,
  type StickerId,
  type StoryId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type Statement } from "effect/sql"
import { ChannelService } from "../channels/ChannelService.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { holdMedia } from "../media/trash.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { PERSON_COLUMNS, PERSON_FROM, type PersonRow, toPerson } from "../people/rows.ts"
import { GroupPermissions, inRoom } from "../permissions/GroupPermissions.ts"
import { StoryService } from "../stories/StoryService.ts"
import { dedupe, newId, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { copyOf, excerptOf, type Reported, whoAre } from "./copy.ts"
import { mayReview } from "./files.ts"
import { ItemVisibility } from "./ItemVisibility.ts"
import { ReportTeller } from "./ReportTeller.ts"
import {
  appealWaits,
  CASE_COLUMNS,
  type CaseRow,
  DECISION_COLUMNS,
  type DecisionRow,
  APPEALED,
  standingOf,
  toDecision,
  toMine,
} from "./rows.ts"
import { BY_REPORTS } from "./withheld.ts"

const DAY = 86_400_000
const PAGE = 50
/** Reports marked as made up in the last 90 days, from which on somebody's reports hide nothing. */
export const MADE_UP_MAX = 3

const closed = new Forbidden(known("reports-closed"))
const notYours = new Forbidden(known("report-not-yours"))

/**
 * Reporting and reading reports (specs/safety/REPORTS.md). `Decisions` acts on them. A report is only ever read through
 * `mayReview` or, by a Group's moderators, `inGroup`.
 */
export class ReportService extends Context.Service<
  ReportService,
  {
    status(me: PersonId): Effect.Effect<ReportStatus>
    preview(me: PersonId, target: ReportTarget): Effect.Effect<ReportPreview, NotFound | Forbidden>
    send(
      me: PersonId,
      target: ReportTarget,
      reason: ReportReason,
      note: string,
      earlier: boolean,
    ): Effect.Effect<void, NotFound | Forbidden | Conflict>
    mine(me: PersonId): Effect.Effect<Array<MyDecision>>
    appeal(me: PersonId, decisionId: DecisionId, text: string): Effect.Effect<MyDecision, NotFound | Forbidden>
    list(me: PersonId, closed: boolean, offset: number): Effect.Effect<Array<ReportCase>, Forbidden>
    get(me: PersonId, id: ReportCaseId): Effect.Effect<ReportDetail, NotFound | Forbidden>
    keep(me: PersonId, id: ReportCaseId, keep: boolean): Effect.Effect<ReportDetail, NotFound | Forbidden>
    person(me: PersonId, personId: PersonId): Effect.Effect<PersonRecord, NotFound | Forbidden>
    trusted(me: PersonId): Effect.Effect<Array<Person>, Forbidden>
    setTrusted(me: PersonId, personId: PersonId, on: boolean): Effect.Effect<Array<Person>, NotFound | Forbidden>
    inGroup(me: PersonId, groupId: GroupId): Effect.Effect<Array<GroupReport>, NotFound | Forbidden>
    /** A report a moderator may answer for their Group, else NotFound. */
    requireModerated(me: PersonId, id: ReportCaseId): Effect.Effect<CaseRow, NotFound>
    /** Forbidden for anyone but the owner and trusted people. */
    requireReviewer(me: PersonId): Effect.Effect<{ readonly owner: PersonId | null }, Forbidden>
  }
>()("@nawah/server/reports/ReportService") {
  static readonly layer = Layer.effect(
    ReportService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const permissions = yield* GroupPermissions
      const conversations = yield* ConversationService
      const stories = yield* StoryService
      const visibility = yield* ItemVisibility
      const teller = yield* ReportTeller
      const store = yield* MediaStore
      const { policies } = yield* OwnerSettingsRef
      const forCopies = yield* Effect.context<
        | SqlClient.SqlClient
        | Workspace
        | ConversationService
        | GroupPermissions
        | GroupService
        | ChannelService
        | AccountPhotos
      >()
      const copy = (me: PersonId, target: ReportTarget) => copyOf(me, target).pipe(Effect.provide(forCopies))
      const who = (ids: ReadonlyArray<string | null>) => whoAre(ids).pipe(Effect.provide(forCopies), Effect.orDie)
      const standing = (id: string) => standingOf(id).pipe(Effect.provideService(SqlClient.SqlClient, sql))

      // ── who may ───────────────────────────────────────────────────────────────────────────────

      const isTrusted = (me: PersonId) =>
        sql`SELECT 1 FROM report_reviewers WHERE person_id = ${me}`.pipe(
          Effect.map((r) => r.length > 0),
          Effect.orDie,
        )
      const requireReviewer = Effect.fnUntraced(function* (me: PersonId) {
        const owner = yield* workspace.ownerId
        // Whoever is suspended or banned meanwhile isn't trusted while it lasts.
        if (owner !== me && !((yield* isTrusted(me)) && (yield* workspace.acts(me)))) return yield* notYours
        return { owner }
      })
      const requireOwner = Effect.fnUntraced(function* (me: PersonId) {
        if ((yield* workspace.ownerId) !== me) return yield* new Forbidden(known("report-owner-only"))
      })

      const status = Effect.fn("ReportService.status")(function* (me: PersonId) {
        const owner = yield* workspace.ownerId
        const reviewer = owner === me || (yield* isTrusted(me))
        const [n] = reviewer
          ? yield* sql<{ n: number }>`
              SELECT count(*)::int AS n FROM report_cases rc
              WHERE (rc.closed_at IS NULL OR ${appealWaits(sql)}) AND ${mayReview(sql, me, owner)}`
          : []
        const stickers = yield* sql<{ id: StickerId }>`
          SELECT DISTINCT rc.target_id AS id FROM reports r JOIN report_cases rc ON rc.id = r.case_id
          WHERE r.reporter_id = ${me} AND rc.kind = 'sticker'`
        return {
          open: owner !== null,
          owner: owner === me,
          reviewer,
          waiting: n?.n ?? 0,
          standing: yield* standing(me),
          stickers: stickers.map((s) => s.id),
        } satisfies ReportStatus
      }, Effect.orDie)

      // ── reporting ─────────────────────────────────────────────────────────────────────────────

      const reportable = Effect.fnUntraced(function* (me: PersonId, target: ReportTarget) {
        if ((yield* workspace.ownerId) === null) return yield* closed
        const found = yield* copy(me, target)
        if (
          found.subjectId === me &&
          (found.authorId === null || found.authorId === me || found.authorId.startsWith("b_"))
        )
          return yield* new Forbidden(known("report-own"))
        return found
      })

      const preview = Effect.fn("ReportService.preview")(function* (me: PersonId, target: ReportTarget) {
        const { item, earlier } = yield* reportable(me, target)
        return { item, earlier } satisfies ReportPreview
      })

      /** The bytes of a profile photo as they are now, as a file of the report's own. */
      const keepPhoto = Effect.fnUntraced(function* (found: Reported) {
        const photo = yield* found.photo
        if (photo === null) return null
        const bytes = new Uint8Array(Buffer.from(photo.data, "base64"))
        const id = newId("md")
        yield* sql`
          INSERT INTO media (id, uploader_id, kind, content_type, name, size, storage_key, created_at)
          VALUES (${id}, 'reports', 'image', ${photo.contentType}, 'photo', ${bytes.length}, ${id}, ${yield* now})`
        yield* store.put(id, bytes)
        return {
          id,
          kind: "image",
          contentType: photo.contentType,
          name: "photo",
          size: bytes.length,
          width: null,
          height: null,
          durationMs: null,
          waveform: null,
        } as Media
      }, Effect.orDie)

      /** In the transaction, one report of this person at a time: how many they sent today, and whether theirs hide things. */
      const allowance = Effect.fnUntraced(function* (me: PersonId, child: boolean, t: number) {
        const [person] = yield* sql<{ createdAt: number }>`SELECT created_at FROM people WHERE id = ${me} FOR UPDATE`
        const [sent] = yield* sql<{ child: number; other: number; madeUp: number }>`
          SELECT count(*) FILTER (WHERE reason = 'child' AND created_at > ${t - DAY})::int AS child,
                 count(*) FILTER (WHERE reason <> 'child' AND created_at > ${t - DAY})::int AS other,
                 count(*) FILTER (WHERE made_up)::int AS made_up
          FROM reports WHERE reporter_id = ${me} AND created_at > ${t - REPORTS_KEPT_MS}`
        if (child ? sent!.child >= CHILD_REPORTS_PER_DAY : sent!.other >= REPORTS_PER_DAY)
          return yield* new Forbidden(known("report-limit"))
        const trusted = sent!.madeUp < MADE_UP_MAX
        return { trusted, counts: trusted && t - person!.createdAt >= DAY }
      })

      const send = Effect.fn("ReportService.send")(function* (
        me: PersonId,
        target: ReportTarget,
        reason: ReportReason,
        note: string,
        withEarlier: boolean,
      ) {
        const found = yield* reportable(me, target)
        const child = reason === "child"
        const photo = yield* keepPhoto(found)
        const item: ReportedItem = {
          ...found.item,
          photo: false,
          files: photo === null ? found.item.files : [photo, ...found.item.files],
        }
        const t = yield* now
        const { caseId, news, hide } = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const { trusted, counts } = yield* allowance(me, child, t)
              // Two people who report the same thing at once meet in one report.
              yield* sql`SELECT pg_advisory_xact_lock(hashtextextended(${`report:${target.id}`}, 0))`
              const missing = yield* holdMedia(item.files.map((f) => f.id)).pipe(
                Effect.provideService(SqlClient.SqlClient, sql),
              )
              if (missing !== null) return yield* new NotFound({ what: target.kind, id: target.id })
              const [had] = yield* sql<{ id: string; child: boolean; mine: boolean }>`
                SELECT rc.id, rc.child, EXISTS (
                  SELECT 1 FROM reports r WHERE r.case_id = rc.id AND r.reporter_id = ${me}) AS mine
                FROM report_cases rc
                WHERE rc.kind = ${target.kind} AND rc.target_id = ${target.id} AND rc.closed_at IS NULL FOR UPDATE`
              if (had?.mine) return yield* new Conflict(known("report-open"))
              const caseId = had?.id ?? newId("rp")
              if (!had)
                yield* sql`
                  INSERT INTO report_cases (id, kind, target_id, subject_id, author_id, conversation_id, group_id, excerpt, child, opened_at)
                  VALUES (${caseId}, ${target.kind}, ${target.id}, ${found.subjectId}, ${found.authorId},
                          ${found.conversationId}, ${found.groupId}, ${excerptOf(item)}, ${child}, ${t})`
              else if (child && !had.child)
                yield* sql`UPDATE report_cases SET child = true, reminded_at = NULL WHERE id = ${caseId}`
              yield* sql`
                INSERT INTO reports (case_id, reporter_id, reason, note, item, earlier, counts, created_at)
                VALUES (${caseId}, ${me}, ${reason}, ${note.trim()}, ${JSON.stringify(item)}::jsonb,
                        ${JSON.stringify(withEarlier ? found.earlier : [])}::jsonb, ${counts}, ${t})`
              for (const f of item.files)
                yield* sql`INSERT INTO report_files (case_id, media_id) VALUES (${caseId}, ${f.id}) ON CONFLICT DO NOTHING`
              if (target.kind === "message" && found.conversationId !== null)
                yield* sql`
                  INSERT INTO message_hides (member_id, message_id, conversation_id, thread_root_id, main_flow, seq, at)
                  SELECT ${me}, m.id, m.conversation_id, m.thread_root_id, m.thread_root_id IS NULL OR m.also_sent_to_room, m.seq, ${t}::float8
                  FROM messages m WHERE m.id = ${target.id} ON CONFLICT DO NOTHING`
              const [votes] = yield* sql<{ n: number }>`
                SELECT count(*)::int AS n FROM reports WHERE case_id = ${caseId} AND counts`
              const hides = ["message", "story", "sticker"].includes(target.kind)
              return {
                caseId,
                news: !had || (child && !had.child),
                hide: hides && ((child && trusted) || (found.public && counts && votes!.n >= REPORTS_TO_HIDE)),
              }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        // The report is in: hanging up now doesn't leave the item up, nor the owner untold.
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (hide)
              yield* visibility.withhold({ kind: target.kind, id: target.id, authorId: found.authorId }, BY_REPORTS)
            if (target.kind === "message") {
              yield* visibility.takeFrom(target.id, [me])
              const row = yield* conversations.rowOf(me, found.conversationId as never)
              if (row) yield* teller.row(me, row)
            }
            if (target.kind === "story") yield* stories.conceal(target.id as StoryId, [me])
            if (news) yield* teller.reviewers(caseId, "report-new")
            else yield* teller.moved(caseId)
            yield* teller.changed([me])
          }),
        )
      })

      // ── about me ──────────────────────────────────────────────────────────────────────────────

      const mineWhere = Effect.fnUntraced(function* (which: Statement.Fragment) {
        const t = yield* now
        return (yield* sql<DecisionRow>`
          SELECT ${sql.unsafe(DECISION_COLUMNS)} FROM decisions d
          WHERE ${which} AND ${sql.in("d.action", [...APPEALED])} ORDER BY d.at DESC, d.id DESC LIMIT 100`).map((d) =>
          toMine(d, t),
        )
      }, Effect.orDie)
      const mine = Effect.fn("ReportService.mine")((me: PersonId) => mineWhere(sql`d.subject_id = ${me}`))

      const appeal = Effect.fn("ReportService.appeal")(function* (me: PersonId, id: DecisionId, text: string) {
        const [d] = yield* mineWhere(sql`d.id = ${id} AND d.subject_id = ${me}`)
        if (!d) return yield* new NotFound({ what: "decision", id })
        if (d.appealUntil === null) return yield* new Forbidden(known("appeal-over"))
        const [done] = yield* sql<{ caseId: string | null }>`
          UPDATE decisions SET appeal_text = ${text.trim()}, appeal_at = ${yield* now}
          WHERE id = ${id} AND appeal_at IS NULL AND undone_at IS NULL RETURNING case_id`.pipe(Effect.orDie)
        if (!done) return yield* new Forbidden(known("appeal-over"))
        if (done.caseId !== null) yield* teller.reviewers(done.caseId, "report-appeal")
        yield* teller.changed([me])
        return (yield* mineWhere(sql`d.id = ${id}`))[0]!
      })

      // ── the Reports screen ────────────────────────────────────────────────────────────────────

      type Listed = CaseRow & {
        readonly reasons: ReadonlyArray<ReportReason>
        readonly reports: number
        readonly hidden: boolean
        readonly outcome: ReportCase["outcome"]
        readonly appealAt: number | null
      }
      const cases = (me: PersonId, owner: PersonId | null, which: Statement.Fragment, offset = 0) =>
        Effect.gen(function* () {
          const rows = yield* sql<Listed>`
            SELECT ${sql.unsafe(CASE_COLUMNS)},
              ARRAY(SELECT DISTINCT r.reason FROM reports r WHERE r.case_id = rc.id ORDER BY 1) AS reasons,
              (SELECT count(*)::int FROM reports r WHERE r.case_id = rc.id) AS reports,
              EXISTS (SELECT 1 FROM withheld w WHERE w.item_id = rc.target_id) AS hidden,
              (SELECT d.action FROM decisions d WHERE d.case_id = rc.id ORDER BY d.at DESC, d.id DESC LIMIT 1) AS outcome,
              (SELECT min(d.appeal_at) FROM decisions d
                WHERE d.case_id = rc.id AND d.appeal_at IS NOT NULL AND d.answered_at IS NULL) AS appeal_at
            FROM report_cases rc WHERE ${mayReview(sql, me, owner)} AND ${which} OFFSET ${offset} LIMIT ${PAGE}`
          const names = yield* who(rows.map((r) => r.subjectId))
          const places = yield* sql<{ id: string; place: string | null }>`
            SELECT DISTINCT ON (case_id) case_id AS id, item ->> 'place' AS place FROM reports
            WHERE case_id = ANY(${rows.map((r) => r.id)}::text[]) ORDER BY case_id, created_at`
          const placeOf = new Map(places.map((p) => [p.id, p.place]))
          return rows.map((r): ReportCase => ({
            id: r.id as ReportCaseId,
            kind: r.kind,
            excerpt: r.excerpt,
            subject: names.get(r.subjectId ?? "") ?? null,
            place: placeOf.get(r.id) ?? null,
            child: r.child,
            reasons: r.reasons,
            reports: r.reports,
            openedAt: r.openedAt,
            closedAt: r.closedAt,
            hidden: r.hidden,
            outcome: r.outcome,
            appealDueAt: r.appealAt === null ? null : r.appealAt + APPEAL_ANSWER_MS,
            canDecide: me === owner || r.subjectId !== owner,
            keep: r.keep,
          }))
        }).pipe(Effect.orDie)

      const list = Effect.fn("ReportService.list")(function* (me: PersonId, over: boolean, offset: number) {
        const { owner } = yield* requireReviewer(me)
        return yield* cases(
          me,
          owner,
          over
            ? sql`rc.closed_at IS NOT NULL AND NOT ${appealWaits(sql)} ORDER BY rc.closed_at DESC, rc.id`
            : sql`(rc.closed_at IS NULL OR ${appealWaits(sql)}) ORDER BY rc.child DESC, rc.opened_at, rc.id`,
          offset,
        )
      })

      const decisionsWhere = (which: Statement.Fragment) =>
        Effect.gen(function* () {
          const rows = yield* sql<DecisionRow>`
            SELECT ${sql.unsafe(DECISION_COLUMNS)} FROM decisions d WHERE ${which} ORDER BY d.at DESC, d.id DESC LIMIT 50`
          const names = yield* who(rows.map((d) => d.byId))
          return rows.map((d) => toDecision(d, names))
        }).pipe(Effect.orDie)

      const get = Effect.fn("ReportService.get")(function* (me: PersonId, id: ReportCaseId) {
        const { owner } = yield* requireReviewer(me)
        const [found] = yield* cases(me, owner, sql`rc.id = ${id}`)
        if (!found) return yield* new NotFound({ what: "report", id })
        const rows = yield* sql<{
          reporterId: string | null
          reason: ReportReason
          note: string
          item: ReportedItem
          earlier: ReadonlyArray<ReportedItem>
          at: number
        }>`
          SELECT reporter_id, reason, note, item, earlier, created_at AS at FROM reports
          WHERE case_id = ${id} ORDER BY created_at`.pipe(Effect.orDie)
        const aboutMe = found.subject?.id === (me as string)
        const names = yield* who(rows.map((r) => r.reporterId))
        const versions = new Map<string, ReportedItem>()
        for (const { item } of rows) {
          // The same words again say nothing new; a photo copied twice has two ids.
          const key = JSON.stringify([item.name, item.about, item.words, item.page, item.files.map((f) => f.size)])
          if (!versions.has(key)) versions.set(key, item)
        }
        const earlier = new Map(rows.flatMap((r) => r.earlier.map((e) => [e.id, e] as const)))
        const subject = found.subject?.id.startsWith("p_") ? found.subject.id : null
        return {
          case: found,
          versions: [...versions.values()],
          earlier: [...earlier.values()].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
          entries: rows.map((r): ReportEntry => ({
            // Not even the owner learns who reported them; the words of a note could tell too.
            reporter: aboutMe || r.reporterId === null ? null : (names.get(r.reporterId) ?? null),
            reason: r.reason,
            note: aboutMe ? "" : r.note,
            at: r.at,
          })),
          decisions: yield* decisionsWhere(sql`d.case_id = ${id}`),
          past:
            subject === null
              ? []
              : yield* decisionsWhere(
                  sql`d.subject_id = ${subject} AND d.case_id IS DISTINCT FROM ${id} AND d.action <> 'dismiss'`,
                ),
          standing: subject === null ? null : yield* standing(subject),
          authority: policies?.facts.authority ?? null,
        } satisfies ReportDetail
      })

      const keep = Effect.fn("ReportService.keep")(function* (me: PersonId, id: ReportCaseId, on: boolean) {
        yield* get(me, id)
        yield* sql`UPDATE report_cases SET keep = ${on} WHERE id = ${id}`.pipe(Effect.orDie)
        yield* teller.moved(id)
        return yield* get(me, id)
      })

      const person = Effect.fn("ReportService.person")(function* (me: PersonId, personId: PersonId) {
        const { owner } = yield* requireReviewer(me)
        const [there] = yield* sql`SELECT 1 FROM people WHERE id = ${personId}`.pipe(Effect.orDie)
        if (!there) return yield* new NotFound({ what: "person", id: personId })
        // A trusted person may not read what was decided about themselves here: their own page says it as they may know it.
        if (personId === me) return { standing: null, decisions: [], canAct: false } satisfies PersonRecord
        return {
          standing: yield* standing(personId),
          decisions: yield* decisionsWhere(sql`d.subject_id = ${personId} AND d.action <> 'dismiss'`),
          canAct: personId !== owner,
        } satisfies PersonRecord
      })

      const trusted = Effect.fn("ReportService.trusted")(function* (me: PersonId) {
        yield* requireOwner(me)
        return (yield* sql<PersonRow>`
          SELECT ${sql.unsafe(PERSON_COLUMNS)} FROM ${sql.unsafe(PERSON_FROM)} JOIN report_reviewers rr ON rr.person_id = id
          ORDER BY rr.added_at, id`.pipe(Effect.orDie)).map(toPerson)
      })

      const setTrusted = Effect.fn("ReportService.setTrusted")(function* (me: PersonId, id: PersonId, on: boolean) {
        yield* requireOwner(me)
        if (on && id !== me) {
          const added = yield* sql`
            INSERT INTO report_reviewers (person_id, added_at) SELECT id, ${yield* now}::float8 FROM people
            WHERE id = ${id} AND ${workspace.isMember(sql`people.id`)}
            ON CONFLICT (person_id) DO UPDATE SET added_at = report_reviewers.added_at RETURNING person_id`.pipe(
            Effect.orDie,
          )
          if (added.length === 0) return yield* new NotFound({ what: "person", id })
        } else yield* sql`DELETE FROM report_reviewers WHERE person_id = ${id}`.pipe(Effect.orDie)
        yield* teller.changed([id, me])
        return yield* trusted(me)
      })

      // ── a Group's moderators ──────────────────────────────────────────────────────────────────

      /** Of a report `rc`: a Group's moderators may see it, whoever they are. */
      const forModerators = (me: PersonId) => sql`(rc.kind = 'message' AND rc.group_id IS NOT NULL AND NOT rc.child
        AND rc.closed_at IS NULL AND rc.group_done_at IS NULL AND rc.subject_id IS DISTINCT FROM ${me})`

      const moderates = Effect.fnUntraced(function* (me: PersonId, conversationId: string) {
        const [room] = yield* sql<{ id: string }>`SELECT id FROM rooms WHERE conversation_id = ${conversationId}`.pipe(
          Effect.orDie,
        )
        if (!room) return false
        return yield* permissions.require(inRoom(room.id as never), me, "ManageMessages").pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
        )
      })

      const inGroup = Effect.fn("ReportService.inGroup")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        const rows = yield* sql<CaseRow & { item: ReportedItem; reasons: ReadonlyArray<ReportReason> }>`
          SELECT ${sql.unsafe(CASE_COLUMNS)},
            (SELECT r.item FROM reports r WHERE r.case_id = rc.id ORDER BY r.created_at LIMIT 1) AS item,
            ARRAY(SELECT DISTINCT r.reason FROM reports r WHERE r.case_id = rc.id ORDER BY 1) AS reasons
          FROM report_cases rc WHERE rc.group_id = ${groupId} AND ${forModerators(me)}
          ORDER BY rc.opened_at LIMIT 100`.pipe(Effect.orDie)
        const rooms = new Map<string, boolean>()
        for (const id of dedupe(rows.map((r) => r.conversationId!))) rooms.set(id, yield* moderates(me, id))
        return rows
          .filter((r) => rooms.get(r.conversationId!))
          .map((r): GroupReport => ({
            id: r.id as ReportCaseId,
            item: r.item,
            reasons: r.reasons,
            openedAt: r.openedAt,
          }))
      })

      const requireModerated = Effect.fnUntraced(function* (me: PersonId, id: ReportCaseId) {
        const [row] = yield* sql<CaseRow>`
          SELECT ${sql.unsafe(CASE_COLUMNS)} FROM report_cases rc WHERE rc.id = ${id} AND ${forModerators(me)}`.pipe(
          Effect.orDie,
        )
        if (!row || !(yield* moderates(me, row.conversationId!))) return yield* new NotFound({ what: "report", id })
        return row
      })

      return ReportService.of({
        status,
        preview,
        send,
        mine,
        appeal,
        list,
        get,
        keep,
        person,
        trusted,
        setTrusted,
        inGroup,
        requireModerated,
        requireReviewer,
      })
    }),
  )
}
