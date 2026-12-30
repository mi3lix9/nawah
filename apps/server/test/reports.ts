import {
  FAILURES,
  type ConversationId,
  type FailureCode,
  type LiveEvent,
  type NewContent,
  type Person,
  type ReportCaseId,
  type ReportReason,
  type ReportTarget,
  type SessionId,
} from "@nawah/contracts"
import { Effect, Fiber, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { person } from "./support.ts"
import { ChannelService } from "../src/channels/ChannelService.ts"
import { ConversationService } from "../src/conversations/ConversationService.ts"
import { LiveEvents } from "../src/events/LiveEvents.ts"
import { InboxService } from "../src/inbox/InboxService.ts"
import { MediaService } from "../src/media/MediaService.ts"
import { MessageService } from "../src/messages/MessageService.ts"
import { Decisions } from "../src/reports/Decisions.ts"
import { ReportService } from "../src/reports/ReportService.ts"

export const DAY = 86_400_000
export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const sqlOf = Effect.service(SqlClient.SqlClient)
export const refusal = (code: FailureCode) => ({ code, message: FAILURES[code] })
export const msg = (m: { readonly id: string }): ReportTarget => ({ kind: "message", id: m.id })

/** An owner, and people whose accounts are old enough to count. */
export const world = (...names: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const sql = yield* sqlOf
    const people = yield* Effect.forEach(["owner", ...names], person)
    yield* sql`UPDATE people SET created_at = created_at - ${2 * DAY} WHERE ${sql.in(
      "id",
      people.map((p) => p.id),
    )}`
    yield* sql`UPDATE server_state SET owner_id = ${people[0]!.id}`
    // What another test left open is nobody's here.
    yield* sql`DELETE FROM report_reviewers`
    yield* sql`DELETE FROM report_cases`
    yield* sql`DELETE FROM banned_emails`
    return people as [Person, ...Array<Person>]
  })

export const report = (who: Person, target: ReportTarget, reason: ReportReason = "spam", note = "", earlier = true) =>
  Effect.flatMap(ReportService, (r) => r.send(who.id, target, reason, note, earlier))
export const openCases = (who: Person) => Effect.flatMap(ReportService, (r) => r.list(who.id, false, 0))
/** The open report about this item. */
export const caseOf = (target: ReportTarget) =>
  Effect.gen(function* () {
    const sql = yield* sqlOf
    const [row] = yield* sql<{ id: ReportCaseId }>`
      SELECT id FROM report_cases WHERE target_id = ${target.id} ORDER BY opened_at DESC LIMIT 1`
    return row!.id
  })
export const decide = (
  who: Person,
  id: ReportCaseId,
  action: "dismiss" | "delete" | "suspend" | "ban" | "close",
  over = {},
) =>
  Effect.flatMap(Decisions, (d) =>
    d.decide(who.id, id, {
      action,
      reason: "Not allowed here",
      days: action === "suspend" ? 7 : null,
      deleteItem: false,
      madeUp: false,
      ...over,
    }),
  )
export const notices = (who: Person) =>
  Effect.map(
    Effect.flatMap(InboxService, (i) => i.list(who.id, null, 50)),
    (items) => items.flatMap((i) => (i.notice === null ? [] : [i.notice])),
  )
export const bodies = (who: Person, conversationId: ConversationId) =>
  Effect.map(
    Effect.flatMap(MessageService, (m) => m.list(who.id, conversationId, null, 50)),
    (list) => list.filter((m) => m.deletedAt === null).map((m) => m.body),
  )
export const chat = (a: Person, b: Person) => Effect.flatMap(ConversationService, (c) => c.openInvitedChat(a.id, b.id))
let handles = 0
export const channelOf = (owner: Person) =>
  Effect.flatMap(ChannelService, (c) =>
    c.create(owner.id, { name: "News", handle: `rep_${handles++}`, about: null, visibility: "public" }),
  )
export const upload = (who: Person) =>
  Effect.flatMap(MediaService, (m) =>
    m.upload(who.id, "image/png", new Uint8Array(Buffer.from(PNG, "base64")), { name: "a.png" }),
  )
export const photo = (mediaId: string): NewContent => ({
  _tag: "media",
  items: [{ _tag: "upload", mediaId: mediaId as never }],
})
/** Can this person open the file with a session of theirs? */
export const opens = (who: Person, mediaId: string) =>
  Effect.gen(function* () {
    const media = yield* MediaService
    const sql = yield* sqlOf
    const [s] = yield* sql<{ id: SessionId }>`SELECT id FROM sessions WHERE person_id = ${who.id} LIMIT 1`
    const { ticket } = yield* media.ticket(who.id, s!.id)
    return (yield* media.open(ticket, mediaId)) !== null
  })
/** Everything `who` hears while `body` runs. */
export const heard = <A, E, R>(who: Person, body: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const events = yield* LiveEvents
    const got: Array<LiveEvent> = []
    const fiber = yield* events.subscribe(who.id).pipe(
      Stream.runForEach((e) => Effect.sync(() => void got.push(e))),
      Effect.forkChild({ startImmediately: true }),
    )
    yield* Effect.yieldNow
    yield* body
    yield* Effect.yieldNow
    yield* Fiber.interrupt(fiber)
    return got
  })
