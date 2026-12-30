import { ruleAllows, type PrivacyKey, type PrivacyRule } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { Workspace } from "../workspace/Workspace.ts"

/** One (viewer, target) pair as the database knows it. */
interface PairRow {
  readonly viewer: string
  readonly target: string
  /** The target's rule for the key; null when they have none (everybody). */
  readonly base: PrivacyRule["base"] | null
  readonly allow: ReadonlyArray<string> | null
  readonly deny: ReadonlyArray<string> | null
  /** The viewer is in the target's Contacts, or they share the workspace. */
  readonly isContact: boolean
  /** The target blocked the viewer. */
  readonly blocked: boolean
  /** `photo` only: the target owns a Bot the viewer shares a conversation with and may use (level user or above). */
  readonly usesBot: boolean
  /** The viewer asked to chat with the target, who hasn't accepted (`chat_requests`). */
  readonly requested: boolean
  /** The viewer's own `lastSeen` rule (for reciprocity). */
  readonly viewerBase: PrivacyRule["base"] | null
  readonly viewerAllow: ReadonlyArray<string> | null
}

/** Hiding last seen from everybody: the base is `nobody` and nobody is let in. */
const hidesFromEverybody = (base: PrivacyRule["base"] | null, allow: ReadonlyArray<string> | null) =>
  base === "nobody" && (allow ?? []).length === 0

/**
 * The rule (SPEC permissions §B): a block is a `nobody` for the blocked person; then `deny` wins; then, for `photo`
 * only, the owner of a Bot is visible to the people who use it (level user or above); then `allow`, then `base`. For `lastSeen`, someone who hides theirs
 * from everybody can't see anyone's exact time either, and nobody sees the presence of someone who hasn't accepted
 * their Chat request.
 */
const decide = (r: PairRow, key: PrivacyKey): boolean => {
  if (r.viewer === r.target) return true
  if (r.blocked) return false
  if (key === "lastSeen" && hidesFromEverybody(r.viewerBase, r.viewerAllow)) return false
  if (key === "lastSeen" && r.requested) return false
  if (key === "photo" && r.usesBot && !(r.deny ?? []).includes(r.viewer)) return true
  const rule: PrivacyRule = {
    base: r.base ?? "everybody",
    allow: (r.allow ?? []) as never,
    deny: (r.deny ?? []) as never,
  }
  return ruleAllows(rule, r.viewer, r.isContact)
}

/**
 * Who may see what of whom (part B, SPEC permissions §B): reads `privacy_rules`, `contacts` and `blocks`. Every
 * method answers a whole batch in one query, so fanning a presence change out to a big audience stays cheap.
 */
export class Privacy extends Context.Service<
  Privacy,
  {
    /** `viewer` may see `target`'s `key` as it is (not rounded, hidden or refused). The person themself always may. */
    canSee(viewer: string, target: string, key: PrivacyKey): Effect.Effect<boolean>
    /** The people among `viewers` who may see `target`'s `key`. One query. */
    allowedViewers(target: string, viewers: ReadonlyArray<string>, key: PrivacyKey): Effect.Effect<Set<string>>
    /** The people among `targets` whose `key` `viewer` may see. One query. */
    visibleTargets(viewer: string, targets: ReadonlyArray<string>, key: PrivacyKey): Effect.Effect<Set<string>>
    /** Anyone at all may see it, also someone who isn't signed in: "Everybody", with nobody left out. */
    isPublic(target: string, key: PrivacyKey): Effect.Effect<boolean>
    /** One blocked the other, in either direction. */
    isBlocked(a: string, b: string): Effect.Effect<boolean>
    /** `blocker` blocked `blocked`. */
    hasBlocked(blocker: string, blocked: string): Effect.Effect<boolean>
    /** Those of `others` who blocked `blocked`. One query, none for a Bot. */
    blockersOf(blocked: string, others: ReadonlyArray<string>): Effect.Effect<ReadonlySet<string>>
    /** In this Chat, the other person blocked `me`, `me` blocked them, or their account is gone. */
    blockedInChat(conversationId: string, me: string): Effect.Effect<boolean>
    /** The people among `others` that `me` blocked or who blocked `me`. One query. */
    blockedAmong(me: string, others: ReadonlyArray<string>): Effect.Effect<Set<string>>
    /** `person` is in `owner`'s Contacts (one-way: `owner` added them), or they share the workspace. Bot access asks this for `contacts` guest access. */
    isContact(owner: string, person: string): Effect.Effect<boolean>
  }
>()("@nawah/server/permissions/Privacy") {
  static readonly layer = Layer.effect(
    Privacy,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace

      /** The decision for each pair, in order. */
      const decideAll = Effect.fn("Privacy.decideAll")(function* (
        pairs: ReadonlyArray<readonly [viewer: string, target: string]>,
        key: PrivacyKey,
      ) {
        const wanted = pairs.filter(([v, t]) => v !== t)
        const rows =
          wanted.length === 0
            ? []
            : yield* sql<PairRow>`
          SELECT pr.viewer, pr.target, r.base, r.allow, r.deny,
            (EXISTS (SELECT 1 FROM contacts c WHERE c.person_id = pr.target AND c.contact_id = pr.viewer)
              OR ${workspace.coworkers(sql`pr.target`, sql`pr.viewer`)}) AS is_contact,
            EXISTS (SELECT 1 FROM blocks b WHERE b.person_id = pr.target AND b.blocked_id = pr.viewer) AS blocked,
            EXISTS (SELECT 1 FROM chat_requests q WHERE q.from_id = pr.viewer AND q.to_id = pr.target) AS requested,
            -- Only a refusing photo rule needs the Bot check: the viewer shares a conversation with a Bot of the
            -- target and is at level user or above for it (a person grant, else a Group grant, else the default).
            CASE WHEN ${key} <> 'photo' OR r.base IS NULL OR (r.base = 'everybody' AND r.deny = '[]'::jsonb) THEN false ELSE EXISTS (
              SELECT 1 FROM bots bt
              JOIN participants pb ON pb.member_id = bt.id
              JOIN participants pv ON pv.conversation_id = pb.conversation_id AND pv.member_id = pr.viewer
              JOIN conversations pc ON pc.id = pb.conversation_id
              LEFT JOIN bot_places bp ON bp.bot_id = bt.id AND bp.group_id = pc.group_id
              WHERE bt.owner_id = pr.target AND COALESCE(bp.use_access, bt.use_access) <> 'owner'
                AND NOT EXISTS (SELECT 1 FROM blocks b2 WHERE b2.person_id = pr.viewer AND b2.blocked_id = pr.target)
                AND COALESCE(
                  (SELECT g.level IN ('trusted', 'user') FROM bot_grants g
                    WHERE g.bot_id = bt.id AND g.subject_kind = 'person' AND g.subject_id = pr.viewer),
                  CASE
                    WHEN EXISTS (SELECT 1 FROM bot_grants g JOIN group_members m ON m.group_id = g.subject_id AND m.member_id = pr.viewer
                      WHERE g.bot_id = bt.id AND g.subject_kind = 'group' AND g.level IN ('trusted', 'user')) THEN true
                    WHEN EXISTS (SELECT 1 FROM bot_grants g JOIN group_members m ON m.group_id = g.subject_id AND m.member_id = pr.viewer
                      WHERE g.bot_id = bt.id AND g.subject_kind = 'group' AND g.level = 'blocked') THEN false
                    ELSE COALESCE(bp.use_access, bt.use_access) = 'members'
                  END)) END AS uses_bot,
            v.base AS viewer_base, v.allow AS viewer_allow
          FROM jsonb_to_recordset(${JSON.stringify(wanted.map(([viewer, target]) => ({ viewer, target })))}::jsonb)
            AS pr(viewer text, target text)
          LEFT JOIN privacy_rules r ON r.person_id = pr.target AND r.key = ${key}
          LEFT JOIN privacy_rules v ON v.person_id = pr.viewer AND v.key = 'lastSeen'`.pipe(Effect.orDie)
        const answers = new Map(rows.map((r) => [`${r.viewer}\u0000${r.target}`, decide(r, key)]))
        return pairs.map(([v, t]) => (v === t ? true : (answers.get(`${v}\u0000${t}`) ?? false)))
      })

      const canSee = Effect.fn("Privacy.canSee")(function* (viewer: string, target: string, key: PrivacyKey) {
        return (yield* decideAll([[viewer, target]], key))[0]!
      })

      const allowedViewers = Effect.fn("Privacy.allowedViewers")(function* (
        target: string,
        viewers: ReadonlyArray<string>,
        key: PrivacyKey,
      ) {
        const answers = yield* decideAll(
          viewers.map((v) => [v, target] as const),
          key,
        )
        return new Set(viewers.filter((_, i) => answers[i]))
      })

      const visibleTargets = Effect.fn("Privacy.visibleTargets")(function* (
        viewer: string,
        targets: ReadonlyArray<string>,
        key: PrivacyKey,
      ) {
        const answers = yield* decideAll(
          targets.map((t) => [viewer, t] as const),
          key,
        )
        return new Set(targets.filter((_, i) => answers[i]))
      })

      const isPublic = Effect.fn("Privacy.isPublic")(function* (target: string, key: PrivacyKey) {
        const rows = yield* sql`
          SELECT 1 FROM privacy_rules
          WHERE person_id = ${target} AND key = ${key} AND (base <> 'everybody' OR deny <> '[]'::jsonb)`.pipe(
          Effect.orDie,
        )
        return rows.length === 0
      })

      const blockedAmong = Effect.fn("Privacy.blockedAmong")(function* (me: string, others: ReadonlyArray<string>) {
        if (others.length === 0) return new Set<string>()
        const rows = yield* sql<{ person: string }>`
          SELECT blocked_id AS person FROM blocks WHERE person_id = ${me} AND ${sql.in("blocked_id", others)}
          UNION
          SELECT person_id AS person FROM blocks WHERE blocked_id = ${me} AND ${sql.in("person_id", others)}`.pipe(
          Effect.orDie,
        )
        return new Set(rows.map((r) => r.person))
      })

      const hasBlocked = Effect.fn("Privacy.hasBlocked")(function* (blocker: string, blocked: string) {
        const rows = yield* sql`SELECT 1 FROM blocks WHERE person_id = ${blocker} AND blocked_id = ${blocked}`.pipe(
          Effect.orDie,
        )
        return rows.length > 0
      })

      const blockersOf = Effect.fn("Privacy.blockersOf")(function* (blocked: string, others: ReadonlyArray<string>) {
        const people = others.filter((m) => m.startsWith("p_"))
        if (people.length === 0 || !blocked.startsWith("p_")) return new Set<string>()
        const rows = yield* sql<{ personId: string }>`
          SELECT person_id FROM blocks WHERE blocked_id = ${blocked} AND ${sql.in("person_id", people)}`.pipe(
          Effect.orDie,
        )
        return new Set(rows.map((r) => r.personId))
      })

      const isBlocked = Effect.fn("Privacy.isBlocked")(function* (a: string, b: string) {
        return (yield* blockedAmong(a, [b])).has(b)
      })

      const blockedInChat = Effect.fn("Privacy.blockedInChat")(function* (conversationId: string, me: string) {
        const rows = yield* sql`
          SELECT 1 FROM participants p
          WHERE p.conversation_id = ${conversationId} AND p.member_id <> ${me} AND (
            NOT EXISTS (SELECT 1 FROM people WHERE id = p.member_id)
            OR EXISTS (SELECT 1 FROM blocks b WHERE (b.person_id = ${me} AND b.blocked_id = p.member_id)
              OR (b.person_id = p.member_id AND b.blocked_id = ${me})))
          LIMIT 1`.pipe(Effect.orDie)
        return rows.length > 0
      })

      const isContact = Effect.fn("Privacy.isContact")(function* (owner: string, person: string) {
        const rows = yield* sql`
          SELECT 1 WHERE EXISTS (SELECT 1 FROM contacts WHERE person_id = ${owner} AND contact_id = ${person})
            OR ${workspace.coworkers(sql`${owner}`, sql`${person}`)}`.pipe(Effect.orDie)
        return rows.length > 0
      })

      return Privacy.of({
        canSee,
        allowedViewers,
        visibleTargets,
        isPublic,
        isBlocked,
        hasBlocked,
        blockersOf,
        blockedInChat,
        blockedAmong,
        isContact,
      })
    }),
  )
}
