import {
  NotFound,
  roundLastSeen,
  type ContactRef,
  type CustomStatus,
  type LastSeen,
  type Person,
  type PersonId,
  type PersonWithStatus,
  type Presence,
  type Status,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { asMember, dedupe, likeEscape, now } from "../util.ts"
import { deletedPerson, PERSON_COLUMNS, PERSON_FROM, toPerson, type PersonRow } from "./rows.ts"

export interface StatusRow {
  readonly personId: string
  readonly presence: string
  readonly dnd: boolean
  /** When `dnd` ends by itself. */
  readonly dndUntil?: number | null
  readonly custom: CustomStatus | null
  /** When they were last online (the Presence entity writes it when they go offline); null when never seen. */
  readonly lastSeenAt?: number | null
}

/**
 * What others see: DND wins over online/away, and a custom status past its `until` is gone. `exact: false` is the
 * view of someone who may not see their presence: always offline and never in "do not disturb", without the custom
 * status (it says where they are and what they do), with the time of `lastSeen` rounded (SPEC permissions §B). `mine`:
 * my own status, the only one that says when Do not disturb ends.
 */
export const toStatus = (r: StatusRow, t: number, exact = true, mine = false): Status => {
  const dndUntil = r.dndUntil ?? null
  const dnd = r.dnd && !(dndUntil !== null && dndUntil <= t)
  const custom = r.custom && !(r.custom.until !== undefined && r.custom.until <= t) ? r.custom : null
  const online = r.presence !== "offline"
  const lastSeenAt = r.lastSeenAt ?? null
  if (exact) {
    const lastSeen: LastSeen | null = !online && lastSeenAt !== null ? { at: lastSeenAt } : null
    return {
      personId: r.personId as PersonId,
      presence: (dnd && online ? "dnd" : r.presence) as Presence,
      dnd,
      dndUntil: mine && dnd ? dndUntil : null,
      custom,
      lastSeen,
    }
  }
  return {
    personId: r.personId as PersonId,
    presence: "offline",
    dnd: false,
    dndUntil: null,
    custom: null,
    lastSeen: online ? { approx: "recently" } : lastSeenAt === null ? null : { approx: roundLastSeen(lastSeenAt, t) },
  }
}

/** The viewers of one person, split by what they may see of it (the key asked: `lastSeen` or `photo`). */
export interface Audience {
  /** Who may see it as it is, the person themself included. */
  readonly full: Array<PersonId>
  /** Everyone else who shares a conversation with them: rounded or hidden. */
  readonly rounded: Array<PersonId>
}

export class PeopleService extends Context.Service<
  PeopleService,
  {
    /** The person as stored: no viewer, so no `contact` and no hidden photo. */
    get(id: PersonId): Effect.Effect<Person, NotFound>
    /**
     * People with their status, in the order asked. With a `viewer`: their own name for each person who is in their
     * Contacts, no photo for someone whose photo they may not see, and presence and last seen as they may see them.
     * A deleted account comes as `deletedPerson`.
     */
    withStatus(ids: ReadonlyArray<PersonId>, viewer?: PersonId): Effect.Effect<Array<PersonWithStatus>>
    /** Contacts first, then the rest, by handle. People who blocked `viewer` or hide from search are left out; in a workspace, everyone outside it. */
    search(viewer: PersonId, query: string, limit: number): Effect.Effect<Array<PersonWithStatus>>
    /**
     * Everyone who shares a conversation with the person, plus the person, grouped by what they may see of `key`.
     * Two queries, whatever the size: the viewers, then their privacy.
     */
    audience(personId: PersonId, key?: "lastSeen" | "photo"): Effect.Effect<Audience>
    /** Tells the people who share a conversation with them that their name or photo changed (`PersonChanged`, once per group). */
    announceChange(personId: PersonId): Effect.Effect<Person, NotFound>
    /**
     * Pushes what `viewers` may now see of `subject` (their photo and presence), after a privacy setting, a Contact
     * or a block changed. One event per group, never one per viewer.
     */
    pushViews(subject: PersonId, viewers: ReadonlyArray<PersonId>): Effect.Effect<void>
  }
>()("@nawah/server/people/PeopleService") {
  static readonly layer = Layer.effect(
    PeopleService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const privacy = yield* Privacy
      const events = yield* LiveEvents

      const withStatus = Effect.fn("PeopleService.withStatus")(function* (
        ids: ReadonlyArray<PersonId>,
        viewer?: PersonId,
      ) {
        if (ids.length === 0) return []
        const unique = dedupe(ids)
        const t = yield* now
        const people = yield* sql<PersonRow & { lastSeenAt: number | null }>`
          SELECT ${sql.unsafe(PERSON_COLUMNS)}, last_seen_at FROM ${sql.unsafe(PERSON_FROM)} WHERE ${sql.in("id", unique)}`
        const statuses =
          yield* sql<StatusRow>`SELECT person_id, presence, dnd, dnd_until, custom FROM person_status WHERE ${sql.in("person_id", unique)}`
        const byId = new Map(statuses.map((s) => [s.personId, s]))
        const others = viewer ? unique.filter((id) => id !== viewer) : []
        // The viewer's Contacts and what they may see: three queries for any number of people.
        const contacts = new Map<string, ContactRef>()
        let seesPhoto = new Set<string>(unique)
        let seesPresence = new Set<string>(unique)
        if (viewer && others.length > 0) {
          const rows = yield* sql<{ contactId: string; name: string | null }>`
            SELECT contact_id, name FROM contacts WHERE person_id = ${viewer} AND ${sql.in("contact_id", others)}`
          for (const r of rows) contacts.set(r.contactId, { name: r.name })
          seesPhoto = new Set([viewer, ...(yield* privacy.visibleTargets(viewer, others, "photo"))])
          seesPresence = new Set([viewer, ...(yield* privacy.visibleTargets(viewer, others, "lastSeen"))])
        }
        const found = new Map(people.map((p) => [p.id, p]))
        const missing = unique.filter((id) => !found.has(id))
        const deleted = new Set(
          missing.length === 0
            ? []
            : (yield* sql<{ id: string }>`
                SELECT id FROM accounts WHERE deleted_at IS NOT NULL AND ${sql.in("id", missing)}`).map((r) => r.id),
        )
        return unique.flatMap((id): Array<PersonWithStatus> => {
          const p = found.get(id)
          if (!p) return deleted.has(id) ? [deletedPerson(id)] : []
          const person = toPerson(p)
          return [
            {
              person: {
                ...person,
                photoUpdatedAt: seesPhoto.has(id) ? person.photoUpdatedAt : null,
                contact: contacts.get(id) ?? null,
              },
              status: toStatus(
                {
                  ...(byId.get(id) ?? { personId: id, presence: "offline", dnd: false, custom: null }),
                  lastSeenAt: p.lastSeenAt,
                },
                t,
                seesPresence.has(id),
                id === viewer,
              ),
            },
          ]
        })
      }, Effect.orDie)

      const get = Effect.fn("PeopleService.get")(function* (id: PersonId) {
        const [row] =
          yield* sql<PersonRow>`SELECT ${sql.unsafe(PERSON_COLUMNS)} FROM ${sql.unsafe(PERSON_FROM)} WHERE id = ${id}`.pipe(
            Effect.orDie,
          )
        if (!row) return yield* new NotFound({ what: "person", id })
        return toPerson(row)
      })

      const search = Effect.fn("PeopleService.search")(function* (viewer: PersonId, query: string, limit: number) {
        const text = query.trim().toLowerCase()
        const q = `${likeEscape(text)}%`
        // More candidates than asked for, since the search rule drops some of them afterwards.
        const rows = yield* sql<{ id: string; handle: string; isContact: boolean }>`
          SELECT a.id, a.handle, (c.contact_id IS NOT NULL) AS is_contact
          FROM accounts a
          LEFT JOIN contacts c ON c.person_id = ${viewer} AND c.contact_id = a.id
          WHERE a.kind = 'person' AND a.deleted_at IS NULL AND ${workspace.isMember(sql`a.id`)}
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.person_id = a.id AND b.blocked_id = ${viewer})
            AND (a.handle LIKE ${q} OR lower(a.display_name) LIKE ${q} OR lower(c.name) LIKE ${q})
          ORDER BY (c.contact_id IS NOT NULL) DESC, a.handle LIMIT 60`
        const visible = yield* privacy.visibleTargets(
          viewer,
          rows.map((r) => r.id),
          "search",
        )
        // A contact of theirs who types their exact handle finds them even when they hide from search.
        const hidden = rows.filter((r) => !visible.has(r.id) && r.handle === text.replace(/^@/, ""))
        const exact = new Set<string>()
        if (hidden.length > 0) {
          const asContact = yield* sql<{ personId: string }>`
            SELECT person_id FROM contacts WHERE contact_id = ${viewer} AND ${sql.in(
              "person_id",
              hidden.map((r) => r.id),
            )}`
          for (const r of asContact) exact.add(r.personId)
        }
        const ids = rows
          .filter((r) => visible.has(r.id) || exact.has(r.id))
          .slice(0, Math.min(limit, 20))
          .map((r) => r.id as PersonId)
        return yield* withStatus(ids, viewer)
      }, Effect.orDie)

      const audience = Effect.fn("PeopleService.audience")(function* (
        personId: PersonId,
        key: "lastSeen" | "photo" = "lastSeen",
      ) {
        const rows = yield* sql<{ memberId: string }>`
          SELECT DISTINCT p2.member_id FROM participants p1
          JOIN conversations pc ON pc.id = p1.conversation_id AND pc.kind <> 'channel'
          JOIN participants p2 ON p2.conversation_id = p1.conversation_id
          WHERE p1.member_id = ${personId} AND p2.member_id LIKE 'p\\_%' AND p2.member_id <> ${personId}`.pipe(
          Effect.orDie,
        )
        const viewers = rows.map((r) => r.memberId as PersonId)
        const allowed = yield* privacy.allowedViewers(personId, viewers, key)
        return {
          full: [personId, ...viewers.filter((v) => allowed.has(v))],
          rounded: viewers.filter((v) => !allowed.has(v)),
        } satisfies Audience
      })

      const announceChange = Effect.fn("PeopleService.announceChange")(function* (personId: PersonId) {
        const person = yield* get(personId)
        const { full, rounded } = yield* audience(personId, "photo")
        yield* events.publish(full, { _tag: "PersonChanged", person })
        yield* events.publish(rounded, { _tag: "PersonChanged", person: { ...person, photoUpdatedAt: null } })
        return person
      })

      const pushViews = Effect.fn("PeopleService.pushViews")(function* (
        subject: PersonId,
        viewers: ReadonlyArray<PersonId>,
      ) {
        const others = dedupe(viewers).filter((v) => v !== subject)
        if (others.length === 0) return
        const person = yield* get(subject).pipe(Effect.orDie)
        const t = yield* now
        const [row] = yield* sql<StatusRow>`
          SELECT p.id AS person_id, COALESCE(s.presence, 'offline') AS presence, COALESCE(s.dnd, false) AS dnd, s.dnd_until, s.custom,
                 p.last_seen_at
          FROM people p LEFT JOIN person_status s ON s.person_id = p.id WHERE p.id = ${subject}`.pipe(Effect.orDie)
        if (!row) return
        const photo = yield* privacy.allowedViewers(subject, others, "photo")
        const presence = yield* privacy.allowedViewers(subject, others, "lastSeen")
        const split = (set: Set<string>) =>
          [others.filter((v) => set.has(v)), others.filter((v) => !set.has(v))] as const
        const [photoFull, photoHidden] = split(photo)
        yield* events.publish(photoFull, { _tag: "PersonChanged", person })
        yield* events.publish(photoHidden, { _tag: "PersonChanged", person: { ...person, photoUpdatedAt: null } })
        const [seeFull, seeRounded] = split(presence)
        for (const [group, exact] of [
          [seeFull, true],
          [seeRounded, false],
        ] as const) {
          const status = toStatus(row, t, exact)
          yield* events.publish(group, {
            _tag: "PresenceChanged",
            memberId: asMember(subject),
            presence: status.presence,
            dnd: status.dnd,
            dndUntil: null,
            custom: status.custom,
            lastSeen: status.lastSeen,
          })
        }
      })

      return PeopleService.of({ get, withStatus, search, audience, announceChange, pushViews })
    }),
  )
}
