import {
  Conflict,
  type ConnectorId,
  type ConversationId,
  DELETED_NAME,
  type DeletionPlan,
  type GroupId,
  type OwnedPlace,
  type PersonId,
  RateLimited,
  Unauthenticated,
} from "@nawah/contracts"
import { Cause, Context, Data, Effect, Layer, Semaphore } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient, type SqlError } from "effect/sql"
import { AuthService, normalEmail, type Verified } from "../auth/AuthService.ts"
import { makeSettleBots } from "../bots/settle.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { slidingLimiter } from "../connections/limiter.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { wentOffline } from "../connectors/online.ts"
import { everyHour } from "../conversations/ReceiptPruner.ts"
import { eraseConversation } from "../conversations/erase.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { handOver, nextOwner } from "../groups/ownership.ts"
import { putAway } from "../groups/parking.ts"
import { GroupEvents } from "../groups/GroupEvents.ts"
import { goneMember, memberPersons } from "../groups/membership.ts"
import { deletedPerson } from "../people/rows.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { eraseAccount, type Gone } from "./eraseAccount.ts"

/** Tries at a password: for one account, and from one address where no session says whose it is. */
export const DELETE_TRIES = { windowMs: 15 * 60_000, perAccount: 10, perIp: 30 } as const

/** Without the database's `detail`, which quotes the row: names and messages stay out of the log. */
const whatFailed = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause) as { name?: string; reason?: { cause?: unknown } }
  const { message, code, table, constraint } = (error.reason?.cause ?? error) as Record<string, unknown>
  return { error: error.name, message, code, table, constraint }
}

/** What they own came or went between the locks: look again. */
class Changed extends Data.TaggedError("Changed")<{}> {}

/**
 * What an owned Group or Channel needs before its owner can go. `ask`: they choose who has it next. `goes`: nobody else
 * is in it. `pass`: this server doesn't show it to them, or nobody in it could be chosen, so they can't be asked; it goes
 * to who is next (`nextOwner`).
 */
type Fate = "ask" | "goes" | "pass"
interface Owned extends OwnedPlace {
  readonly fate: Fate
  /** A Group they deleted, which could still come back. */
  readonly deleted: boolean
}

/**
 * Deleting an account (specs/account-deletion/SPEC.md). One transaction ends it: the person is signed out, their profile
 * is gone and nobody can act for them. `eraseAccount` then takes what they left behind out of the database.
 */
export class AccountDeletion extends Context.Service<
  AccountDeletion,
  {
    plan(me: PersonId): Effect.Effect<DeletionPlan>
    /** Conflict while something needs a new owner; then nothing has changed. */
    deleteMine(me: PersonId, password: string): Effect.Effect<void, Unauthenticated | Conflict | RateLimited>
    /** The same without a session, for someone who can't sign in here any more (they were taken out of the workspace). */
    deleteByEmail(
      email: string,
      password: string,
      ip: string,
    ): Effect.Effect<void, Unauthenticated | Conflict | RateLimited>
    /** Erases what deleted accounts left, one account after another. One that fails is tried again next round. */
    readonly eraseAll: Effect.Effect<number>
  }
>()("@nawah/server/accounts/AccountDeletion") {
  static readonly layer = Layer.effect(
    AccountDeletion,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const auth = yield* AuthService
      const workspace = yield* Workspace
      const { rules } = yield* OwnerSettingsRef
      const permissions = yield* GroupPermissions
      const events = yield* LiveEvents
      const groupEvents = yield* GroupEvents
      const registry = yield* ConnectorRegistry
      const stickers = yield* StickerService
      const summaries = yield* SummaryChanges
      const settle = yield* makeSettleBots
      const scope = yield* Effect.scope
      const context = yield* Effect.context<
        Effect.Services<ReturnType<typeof eraseAccount>> | Effect.Services<ReturnType<typeof wentOffline>>
      >()

      const ownedBy = Effect.fnUntraced(function* (me: PersonId) {
        const home = yield* workspace.homeGroupId
        const channelsShown = rules.channels && (yield* workspace.allowed(me))
        const groups = yield* sql<{ id: string; name: string; deleted: boolean; others: boolean; ask: boolean }>`
          SELECT g.id, g.name, d.deleted_at IS NOT NULL AS deleted, COALESCE(${workspace.groupShown(sql`g.id`)}, false)
              AND EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.member_id = ${me})
              AND EXISTS (SELECT 1 FROM group_members m JOIN people p ON p.id = m.member_id
                          WHERE m.group_id = g.id AND m.member_id <> ${me} AND ${workspace.isMember(sql`m.member_id`)}) AS ask,
            EXISTS (SELECT 1 FROM group_members m JOIN people p ON p.id = m.member_id
                    WHERE m.group_id = g.id AND m.member_id <> ${me}) AS others
          FROM groups g LEFT JOIN deleted_groups d ON d.deleted_group_id = g.id
          WHERE g.owner_id = ${me} ORDER BY g.name, g.id`
        const channels = yield* sql<{ id: string; name: string; others: boolean }>`
          SELECT ch.id, ch.name, EXISTS (SELECT 1 FROM channel_members m JOIN people p ON p.id = m.member_id
                                         WHERE m.channel_id = ch.id AND m.member_id <> ${me}) AS others
          FROM channels ch JOIN channel_members o ON o.channel_id = ch.id AND o.role = 'owner'
          WHERE o.member_id = ${me} ORDER BY ch.name, ch.id`
        return [
          ...groups.map(({ id, name, deleted, others, ask }): Owned => ({
            kind: "group",
            id,
            name,
            deleted,
            // A workspace is its Group: it is handed over, never deleted.
            fate: deleted ? "goes" : id === home ? "ask" : !others ? "goes" : ask ? "ask" : "pass",
          })),
          ...channels.map(({ id, name, others }): Owned => ({
            kind: "channel",
            id,
            name,
            deleted: false,
            fate: !others ? "goes" : channelsShown ? "ask" : "pass",
          })),
        ]
      })

      const plan = Effect.fn("AccountDeletion.plan")(function* (me: PersonId) {
        const owned = yield* ownedBy(me)
        const all = (fate: Fate) =>
          owned.filter((o) => o.fate === fate).map(({ kind, id, name }): OwnedPlace => ({ kind, id, name }))
        return { handOver: all("ask"), goes: all("goes") }
      }, Effect.orDie)

      /** Once they are out of it: the Group or Channel goes to who is next. */
      const passOn = Effect.fnUntraced(function* ({ kind, id }: Owned) {
        if (kind === "group") {
          const next = yield* nextOwner(sql, workspace, id as GroupId)
          return yield* handOver(sql, permissions, groupEvents, id as GroupId, null, next!)
        }
        yield* sql`
          UPDATE channel_members SET role = 'owner' WHERE channel_id = ${id} AND member_id = (
            SELECT m.member_id FROM channel_members m JOIN people p ON p.id = m.member_id
            WHERE m.channel_id = ${id} ORDER BY m.role <> 'admin', m.joined_at, m.member_id LIMIT 1)`
      })

      /**
       * The transaction. It takes what they are in, then what they own, then the person: a request of theirs that still
       * runs is over by now, or finds nobody (the triggers of migration 0074).
       */
      const end = Effect.fnUntraced(function* ({ personId: me, passwordHash }: Verified) {
        yield* sql`SELECT 1 FROM participants WHERE member_id = ${me} ORDER BY conversation_id FOR UPDATE`
        const held = new Set(
          [
            ...(yield* sql<{ id: string }>`SELECT id FROM groups WHERE owner_id = ${me} ORDER BY id FOR UPDATE`),
            ...(yield* sql<{ id: string }>`
              SELECT ch.id FROM channels ch JOIN channel_members m ON m.channel_id = ch.id AND m.role = 'owner'
              WHERE m.member_id = ${me} ORDER BY ch.id FOR UPDATE OF ch`),
          ].map((r) => r.id),
        )
        const [person] = yield* sql<{ email: string; handle: string; displayName: string }>`
          SELECT p.email, a.handle, a.display_name FROM people p JOIN accounts a ON a.id = p.id
          WHERE p.id = ${me} AND p.password_hash = ${passwordHash} FOR UPDATE OF p`
        if (!person) return yield* new Unauthenticated({})
        const owned = yield* ownedBy(me)
        if (owned.some((o) => !held.has(o.id))) return yield* new Changed()
        if (owned.some((o) => o.fate === "ask"))
          return yield* new Conflict({ message: "Choose a new owner for your Groups and Channels first" })

        const t = yield* now
        // Everyone who sees them somewhere: in a Chat or Group, under a Channel's posts, in their Contacts or blocked list.
        const viewers = yield* sql<{ id: PersonId }>`
          SELECT o.member_id AS id FROM participants mine
          JOIN conversations c ON c.id = mine.conversation_id
          JOIN participants o ON o.conversation_id = c.id AND o.member_id LIKE 'p\\_%' AND o.member_id <> ${me}
          WHERE mine.member_id = ${me} AND (c.kind <> 'channel' OR EXISTS (
            SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.author_id = ${me} AND m.thread_root_id IS NOT NULL))
          UNION SELECT person_id FROM contacts WHERE contact_id = ${me}
          UNION SELECT person_id FROM blocks WHERE blocked_id = ${me}`

        const apart: Array<NonNullable<Effect.Success<ReturnType<typeof putAway>>> & { readonly groupId: GroupId }> = []
        const linkedGroups: Array<GroupId> = []
        for (const o of owned) {
          if (o.fate === "pass") continue
          if (o.kind === "channel") {
            // Nobody finds or reads it any more; its posts go with the rest.
            yield* sql`
              UPDATE channels SET handle = NULL, visibility = 'private', invite_code = NULL WHERE id = ${o.id}`
            const links = yield* sql<{ groupId: GroupId }>`
              DELETE FROM channel_links WHERE channel_id = ${o.id} RETURNING group_id`
            linkedGroups.push(...links.map((l) => l.groupId))
          } else {
            // As of long ago: its 30 days are over, so GroupPurger may take it too.
            const moved = yield* putAway(sql, o.id as GroupId, 0)
            if (moved) apart.push({ ...moved, groupId: o.id as GroupId })
            else yield* sql`UPDATE deleted_groups SET deleted_at = 0 WHERE deleted_group_id = ${o.id}`
          }
        }

        // A Chat they asked for and nobody accepted holds only their one message.
        const requests = yield* sql<{ conversationId: ConversationId; toId: PersonId }>`
          SELECT conversation_id, to_id FROM chat_requests WHERE from_id = ${me} ORDER BY conversation_id`
        for (const r of requests) yield* eraseConversation(r.conversationId)
        const left = yield* sql<{ groupId: GroupId }>`
          DELETE FROM group_members WHERE member_id = ${me} RETURNING group_id`
        // A Channel that goes keeps its owner, by which `eraseAccount` finds it.
        yield* sql`
          DELETE FROM channel_members WHERE member_id = ${me}
            AND channel_id <> ALL(${owned.filter((o) => o.fate === "goes").map((o) => o.id)}::text[])`
        // The other person of a Chat keeps it, so it still needs its second one.
        yield* sql`
          DELETE FROM participants p USING conversations c
          WHERE c.id = p.conversation_id AND p.member_id = ${me} AND c.kind <> 'chat'`
        for (const o of owned) if (o.fate === "pass") yield* passOn(o)
        yield* sql`
          UPDATE participants SET last_read_seq = 0, last_delivered_seq = 0, last_mention_seq = 0, muted_until = NULL,
            read_at = NULL WHERE member_id = ${me}`
        const stickerPeople = yield* stickers.retireOwner(me)
        // Bots of others that were made from their templates keep working, without the author's name.
        const mineTemplate = sql`-> 'ref' ->> 'id' IN (SELECT id FROM bot_templates WHERE author_id = ${me})`
        yield* sql`
          UPDATE bots SET template_package = jsonb_set(template_package, '{author}', 'null') WHERE template_source ${mineTemplate}`
        yield* sql`DELETE FROM template_previews WHERE source ${mineTemplate}`
        yield* sql`DELETE FROM invites WHERE created_by = ${me}`
        yield* sql`DELETE FROM approval_rules WHERE created_by = ${me}`
        yield* sql`DELETE FROM email_codes WHERE email = ${person.email}`
        const connectors = yield* sql<{ id: ConnectorId }>`
          UPDATE connectors SET revoked_at = COALESCE(revoked_at, ${t}) WHERE owner_id = ${me} RETURNING id`
        const sessions = yield* sql<{ tokenHash: string }>`
          DELETE FROM sessions WHERE person_id = ${me} RETURNING token_hash`

        // The one place for reports, suspending and banning (not built yet): what deleting an account does to them, and
        // what must outlive it, such as a hash of `person.email`. The `people` row is still there.

        yield* sql`
          INSERT INTO account_deletions (person_id, handle, display_name, requested_at)
          VALUES (${me}, ${person.handle}, ${person.displayName}, ${t})`
        // Takes along whatever hangs on the person: settings, status, Contacts, Stories, devices, templates.
        yield* sql`DELETE FROM people WHERE id = ${me}`
        yield* sql`
          UPDATE accounts SET handle = NULL, display_name = ${DELETED_NAME}, avatar_color = NULL, photo_updated_at = NULL,
            deleted_at = ${t} WHERE id = ${me}`
        return {
          t,
          viewers: viewers.map((v) => v.id),
          apart,
          linkedGroups,
          requests,
          left: left.map((g) => g.groupId),
          stickerPeople,
          connectors: connectors.map((c) => c.id),
          sessions: sessions.map((s) => s.tokenHash),
        }
      })

      /** It is done, whatever fails here: open apps catch up when they load again. */
      const tell = Effect.fnUntraced(function* (me: PersonId, done: Effect.Success<ReturnType<typeof end>>) {
        yield* events.publish(done.viewers, { _tag: "PersonChanged", person: deletedPerson(me).person })
        for (const groupId of done.left)
          yield* events.publish(yield* memberPersons(sql, groupId), {
            _tag: "MemberChanged",
            member: goneMember(groupId, me, done.t),
            removed: true,
          })
        for (const r of done.requests)
          yield* events.publish([r.toId], {
            _tag: "HomeRowRemoved",
            conversationId: r.conversationId,
            groupId: null,
          })
        for (const g of done.linkedGroups) yield* groupEvents.publish(g)
        yield* stickers.tellGone(done.stickerPeople)
        yield* summaries.drain
        // Last, as they wait for Bots.
        for (const { groupId, bots, people } of done.apart)
          yield* Effect.andThen(stickers.groupMoved(groupId, people), settle(bots))
        for (const id of done.connectors) yield* wentOffline(id)
      })

      const rounds = Semaphore.makeUnsafe(1)
      const eraseAll = Effect.gen(function* () {
        const waiting = yield* sql<Gone>`
          SELECT person_id, handle, display_name FROM account_deletions ORDER BY requested_at`
        let done = 0
        for (const gone of waiting)
          yield* eraseAccount(gone).pipe(
            Effect.tap(() => Effect.sync(() => done++)),
            Effect.andThen(summaries.drain),
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.failCause(cause as Cause.Cause<never>)
                : Effect.logError(`erasing the deleted account ${gone.personId} failed`, whatFailed(cause)),
            ),
          )
        return done
      }).pipe(
        rounds.withPermit,
        Effect.provideContext(context),
        Effect.orDie,
        Effect.withSpan("AccountDeletion.eraseAll"),
      )

      const finish = Effect.fnUntraced(
        function* (who: Verified) {
          const done = yield* sql.withTransaction(end(who)).pipe(
            Effect.retry({
              while: (e: Changed | Unauthenticated | Conflict | SqlError.SqlError) =>
                e._tag === "Changed" || (e._tag === "SqlError" && e.reason.isRetryable),
              times: 5,
            }),
            Effect.catchTags({ Changed: Effect.die, SqlError: Effect.die }),
          )
          yield* auth.closeSockets(done.sessions)
          for (const id of done.connectors) yield* registry.revoke(id)
          // Apart from each other and from the answer: a Bot that doesn't stop holds up neither.
          const alone = <E>(work: Effect.Effect<unknown, E>) => Effect.forkIn(Effect.interruptible(work), scope)
          yield* alone(
            tell(who.personId, done).pipe(
              Effect.catchCause((cause) => Effect.logError("telling about a deleted account failed", cause)),
              Effect.provideContext(context),
            ),
          )
          yield* alone(eraseAll)
        },
        Effect.provideContext(context),
        Effect.uninterruptible,
      )

      const perAccount = slidingLimiter(DELETE_TRIES.perAccount, DELETE_TRIES.windowMs)
      const perIp = slidingLimiter(DELETE_TRIES.perIp, DELETE_TRIES.windowMs)
      const admit = Effect.fnUntraced(function* (limiter: typeof perIp, key: string) {
        const t = yield* now
        if (!limiter.hit(key, t)) return yield* new RateLimited({ retryAfterMs: limiter.wait(key, t) })
      })

      const deleteMine = Effect.fn("AccountDeletion.deleteMine")(function* (me: PersonId, password: string) {
        yield* admit(perAccount, me)
        yield* finish(yield* auth.checkPassword(me, password))
      })

      const deleteByEmail = Effect.fn("AccountDeletion.deleteByEmail")(function* (
        email: string,
        password: string,
        ip: string,
      ) {
        yield* admit(perIp, ip)
        yield* admit(perAccount, normalEmail(email))
        yield* finish(yield* auth.verifyPassword(email, password))
      })

      return AccountDeletion.of({ plan, deleteMine, deleteByEmail, eraseAll })
    }),
  )
}

/** On whichever runner owns the singleton: what a stopped server left undone, now and every hour. */
export const AccountEraser = Layer.unwrap(
  Effect.map(AccountDeletion, ({ eraseAll }) =>
    Singleton.make("AccountEraser", everyHour(eraseAll, "erasing deleted accounts")),
  ),
)
