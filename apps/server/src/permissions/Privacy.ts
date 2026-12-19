import type { PrivacyKey } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"

/**
 * Who may see what of whom (part B, SPEC permissions §B). Today nobody hides anything and nobody is blocked, so
 * this answers yes and no for everyone. Part B reads `privacy_rules`, `contacts` and `blocks` here and the callers
 * (presence, photos, search, `chats.open`, group adds, forwards) already ask.
 */
export class Privacy extends Context.Service<
  Privacy,
  {
    /** `viewer` may see `target`'s `key` as it is (not rounded, hidden or refused). */
    canSee(viewer: string, target: string, key: PrivacyKey): Effect.Effect<boolean>
    /** One blocked the other, in either direction. */
    isBlocked(a: string, b: string): Effect.Effect<boolean>
    /** `person` is in `owner`'s Contacts (one-way: `owner` added them). Bot access asks this for `contacts` guest access. */
    isContact(owner: string, person: string): Effect.Effect<boolean>
  }
>()("@nawah/server/permissions/Privacy") {
  static readonly layer = Layer.succeed(
    Privacy,
    Privacy.of({
      canSee: () => Effect.succeed(true),
      isBlocked: () => Effect.succeed(false),
      isContact: () => Effect.succeed(false),
    }),
  )
}
