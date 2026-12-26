import {
  DEFAULT_PRIVACY,
  Invalid,
  PRIVACY_KEYS,
  type PersonId,
  type PrivacyKey,
  type PrivacyRule,
  type PrivacySettings,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { asMember, dedupe } from "../util.ts"
import { PeopleService } from "./PeopleService.ts"

interface RuleRow {
  readonly key: string
  readonly base: PrivacyRule["base"]
  readonly allow: ReadonlyArray<PersonId>
  readonly deny: ReadonlyArray<PersonId>
}

/** The rule as it is stored: no duplicates, never myself, and `deny` wins over `allow`. */
export const normalizeRule = (me: string, rule: PrivacyRule): PrivacyRule => {
  const deny = dedupe(rule.deny).filter((p) => p !== me)
  const allow = dedupe(rule.allow).filter((p) => p !== me && !deny.includes(p))
  return { base: rule.base, allow, deny }
}

const isDefault = (rule: PrivacyRule) => rule.base === "everybody" && rule.allow.length === 0 && rule.deny.length === 0

/** My privacy settings (SPEC permissions §B): one rule for each key, and read receipts. Others apply them through `Privacy`. */
export class PrivacySettingsService extends Context.Service<
  PrivacySettingsService,
  {
    get(me: PersonId): Effect.Effect<PrivacySettings>
    /** Replaces one rule. A person in a list must exist. Pushes what my audience sees of me when it changes. */
    set(me: PersonId, key: PrivacyKey, rule: PrivacyRule): Effect.Effect<PrivacySettings, Invalid>
    setReadReceipts(me: PersonId, on: boolean): Effect.Effect<PrivacySettings>
  }
>()("@nawah/server/people/PrivacySettingsService") {
  static readonly layer = Layer.effect(
    PrivacySettingsService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const people = yield* PeopleService
      const events = yield* LiveEvents

      const get = Effect.fn("PrivacySettingsService.get")(function* (me: PersonId) {
        const rows = yield* sql<RuleRow>`SELECT key, base, allow, deny FROM privacy_rules WHERE person_id = ${me}`
        const [row] = yield* sql<{ readReceipts: boolean }>`SELECT read_receipts FROM people WHERE id = ${me}`
        const settings: Record<string, unknown> = { ...DEFAULT_PRIVACY, readReceipts: row?.readReceipts ?? true }
        for (const r of rows)
          if ((PRIVACY_KEYS as ReadonlyArray<string>).includes(r.key))
            settings[r.key] = { base: r.base, allow: r.allow, deny: r.deny }
        return settings as unknown as PrivacySettings
      }, Effect.orDie)

      /** Everyone who shares a conversation with me: the people whose view of me a setting can change. */
      const viewersOf = Effect.fnUntraced(function* (me: PersonId) {
        const { full, rounded } = yield* people.audience(me)
        return [...full, ...rounded].filter((p) => p !== me)
      })

      /** My own view of the people around me, pushed to my apps: what I may see of them just changed. */
      const pushMyView = Effect.fnUntraced(function* (me: PersonId) {
        const around = yield* viewersOf(me)
        // `withStatus` already answers in my view (exact or rounded); building a Status again would blank `lastSeen`.
        for (const p of yield* people.withStatus(around, me)) {
          const status = p.status
          yield* events.publish([me], {
            _tag: "PresenceChanged",
            memberId: asMember(p.person.id),
            presence: status.presence,
            dnd: status.dnd,
            dndUntil: null,
            custom: status.custom,
            lastSeen: status.lastSeen,
          })
        }
      })

      const set = Effect.fn("PrivacySettingsService.set")(function* (me: PersonId, key: PrivacyKey, rule: PrivacyRule) {
        const next = normalizeRule(me, rule)
        const named = dedupe([...next.allow, ...next.deny])
        if (named.length > 0) {
          const found = yield* sql<{ id: string }>`SELECT id FROM people WHERE ${sql.in("id", named)}`.pipe(
            Effect.orDie,
          )
          if (found.length !== named.length)
            return yield* new Invalid({ message: "Someone on that list doesn't exist" })
        }
        const before = yield* get(me)
        if (isDefault(next))
          yield* sql`DELETE FROM privacy_rules WHERE person_id = ${me} AND key = ${key}`.pipe(Effect.orDie)
        else
          yield* sql`
            INSERT INTO privacy_rules (person_id, key, base, allow, deny)
            VALUES (${me}, ${key}, ${next.base}, ${JSON.stringify(next.allow)}::jsonb, ${JSON.stringify(next.deny)}::jsonb)
            ON CONFLICT (person_id, key) DO UPDATE SET base = EXCLUDED.base, allow = EXCLUDED.allow, deny = EXCLUDED.deny`.pipe(
            Effect.orDie,
          )
        if (key === "photo" || key === "lastSeen") yield* people.pushViews(me, yield* viewersOf(me))
        // Hiding last seen from everybody (or no longer) changes what I may see of everyone else.
        if (key === "lastSeen") {
          const hid = (r: PrivacyRule) => r.base === "nobody" && r.allow.length === 0
          if (hid(before.lastSeen) !== hid(next)) yield* pushMyView(me)
        }
        return yield* get(me)
      })

      const setReadReceipts = Effect.fn("PrivacySettingsService.setReadReceipts")(function* (
        me: PersonId,
        on: boolean,
      ) {
        yield* sql`UPDATE people SET read_receipts = ${on} WHERE id = ${me}`.pipe(Effect.orDie)
        return yield* get(me)
      })

      return PrivacySettingsService.of({ get, set, setReadReceipts })
    }),
  )
}
