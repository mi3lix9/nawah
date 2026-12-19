import { ruleAllows, type PrivacyKey, type PrivacyRule } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

/** One (viewer, target) pair as the database knows it. */
interface PairRow {
  readonly viewer: string
  readonly target: string
  /** The target's rule for the key; null when they have none (everybody). */
  readonly base: PrivacyRule["base"] | null
  readonly allow: ReadonlyArray<string> | null
  readonly deny: ReadonlyArray<string> | null
  /** The viewer is in the target's Contacts. */
  readonly isContact: boolean
  /** The target blocked the viewer. */
  readonly blocked: boolean
  /** The target owns a Bot the viewer shares a conversation with: the owner is never hidden from its users. */
  readonly usesBot: boolean
  /** The viewer's own `lastSeen` rule (for reciprocity). */
  readonly viewerBase: PrivacyRule["base"] | null
  readonly viewerAllow: ReadonlyArray<string> | null
}

/** Hiding last seen from everybody: the base is `nobody` and nobody is let in. */
const hidesFromEverybody = (base: PrivacyRule["base"] | null, allow: ReadonlyArray<string> | null) =>
  base === "nobody" && (allow ?? []).length === 0

/**
 * The rule (SPEC permissions §B): a block is a `nobody` for the blocked person; the owner of a Bot is never hidden
 * from the people who use it; then `deny` wins, then `allow`, then `base`. For `lastSeen`, someone who hides theirs
 * from everybody can't see anyone's exact time either.
 */
const decide = (r: PairRow, key: PrivacyKey): boolean => {
  if (r.viewer === r.target) return true
  if (r.blocked) return false
  if (key === "lastSeen" && hidesFromEverybody(r.viewerBase, r.viewerAllow)) return false
  if (r.usesBot) return true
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
    /** One blocked the other, in either direction. */
    isBlocked(a: string, b: string): Effect.Effect<boolean>
    /** `blocker` blocked `blocked`. */
    hasBlocked(blocker: string, blocked: string): Effect.Effect<boolean>
    /** In this Chat, the other person blocked `me` or `me` blocked them. */
    blockedInChat(conversationId: string, me: string): Effect.Effect<boolean>
    /** The people among `others` that `me` blocked or who blocked `me`. One query. */
    blockedAmong(me: string, others: ReadonlyArray<string>): Effect.Effect<Set<string>>
    /** `person` is in `owner`'s Contacts (one-way: `owner` added them). Bot access asks this for `contacts` guest access. */
    isContact(owner: string, person: string): Effect.Effect<boolean>
  }
>()("@nawah/server/permissions/Privacy") {
  static readonly layer = Layer.effect(
    Privacy,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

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
            EXISTS (SELECT 1 FROM contacts c WHERE c.person_id = pr.target AND c.contact_id = pr.viewer) AS is_contact,
            EXISTS (SELECT 1 FROM blocks b WHERE b.person_id = pr.target AND b.blocked_id = pr.viewer) AS blocked,
            -- Only a rule that can refuse someone needs to look for a Bot they share.
            CASE WHEN r.base IS NULL OR (r.base = 'everybody' AND r.deny = '[]'::jsonb) THEN false ELSE EXISTS (
              SELECT 1 FROM bots bt
              JOIN participants pb ON pb.member_id = bt.id
              JOIN participants pv ON pv.conversation_id = pb.conversation_id AND pv.member_id = pr.viewer
              WHERE bt.owner_id = pr.target) END AS uses_bot,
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

      const isBlocked = Effect.fn("Privacy.isBlocked")(function* (a: string, b: string) {
        return (yield* blockedAmong(a, [b])).has(b)
      })

      const blockedInChat = Effect.fn("Privacy.blockedInChat")(function* (conversationId: string, me: string) {
        const rows = yield* sql`
          SELECT 1 FROM participants p
          JOIN blocks b ON (b.person_id = ${me} AND b.blocked_id = p.member_id) OR (b.person_id = p.member_id AND b.blocked_id = ${me})
          WHERE p.conversation_id = ${conversationId} AND p.member_id <> ${me} LIMIT 1`.pipe(Effect.orDie)
        return rows.length > 0
      })

      const isContact = Effect.fn("Privacy.isContact")(function* (owner: string, person: string) {
        const rows = yield* sql`SELECT 1 FROM contacts WHERE person_id = ${owner} AND contact_id = ${person}`.pipe(
          Effect.orDie,
        )
        return rows.length > 0
      })

      return Privacy.of({
        canSee,
        allowedViewers,
        visibleTargets,
        isBlocked,
        hasBlocked,
        blockedInChat,
        blockedAmong,
        isContact,
      })
    }),
  )
}
