import { Effect, Schema } from "effect"
import { Millis, PersonId, SessionId } from "./ids.ts"

export const Handle = Schema.String.check(Schema.isPattern(/^[a-z0-9_]{3,30}$/))
/** Handles are case-insensitive: `@Ann` is `ann`. A leading `@` and spaces are dropped. */
export const normalizeHandle = (value: string) => value.trim().replace(/^@/, "").toLowerCase()
/** What a deleted account is called, and what stands in place of its @handle. Apps say the name in their own language. */
export const DELETED_NAME = "Deleted account"
export const DELETED_HANDLE = "deleted_account"
/**
 * Handles no account may take: Group mentions (`@everyone`, `@room`) and what stands for a deleted account. Accounts that
 * already hold one keep it.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set(["everyone", "room", DELETED_HANDLE])
/** Folders of Bot summaries on an owner's computer are named like handles that start with this; no account or channel is. */
export const SUMMARY_HANDLE_PREFIX = "nawah_sum_"
export const isReservedHandle = (value: string) => {
  const handle = normalizeHandle(value)
  return RESERVED_HANDLES.has(handle) || handle.startsWith(SUMMARY_HANDLE_PREFIX)
}
export const DisplayName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60))

/** My own name for someone I added to my Contacts (Telegram-style), at most this long. */
export const ContactName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60))

/** How someone appears to the viewer in their Contacts; `name` is the viewer's own name for them, null when they gave none. */
export const ContactRef = Schema.Struct({ name: Schema.NullOr(ContactName) })
export type ContactRef = typeof ContactRef.Type

export const Person = Schema.Struct({
  id: PersonId,
  handle: Handle,
  displayName: DisplayName,
  avatarColor: Schema.String,
  /** When the photo last changed, null without one. Also the cache key for `accounts.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  createdAt: Millis,
  /**
   * For the viewer: set when this person is in their Contacts (`name` is their own name for them, which the client
   * shows instead of `displayName`), null otherwise. Always null in `PersonChanged`, which doesn't know the viewer:
   * a client keeps the `contact` it already has.
   */
  contact: Schema.NullOr(ContactRef).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /**
   * The account was deleted: nothing of the person is left but the id that their messages have. `displayName` and
   * `handle` are DELETED_NAME and DELETED_HANDLE. False from older servers.
   */
  deleted: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type Person = typeof Person.Type

export const Presence = Schema.Literals(["online", "away", "dnd", "offline"])
export type Presence = typeof Presence.Type

export const CustomStatus = Schema.Struct({
  emoji: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(16))),
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(100))),
  /** Clears itself at this time. */
  until: Schema.optionalKey(Millis),
})
export type CustomStatus = typeof CustomStatus.Type

/** `lastSeen` rounded for a viewer who may not see the exact time: within 3 days, a week, a month, or longer ago. */
export const LAST_SEEN_APPROX = ["recently", "week", "month", "long-ago"] as const
export const LastSeenApprox = Schema.Literals(LAST_SEEN_APPROX)
export type LastSeenApprox = typeof LastSeenApprox.Type

/** When someone was last online: the exact time, or only roughly (their privacy setting, or a block, hides the time). */
export const LastSeen = Schema.Union([Schema.Struct({ at: Millis }), Schema.Struct({ approx: LastSeenApprox })])
export type LastSeen = typeof LastSeen.Type

export const Status = Schema.Struct({
  personId: PersonId,
  presence: Presence,
  dnd: Schema.Boolean,
  /** When my Do not disturb ends by itself; null: when I end it. Only ever set on my own status. Null from older servers. */
  dndUntil: Schema.NullOr(Millis).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** Null too for someone who may not see their presence ("Who can see my last seen", or a block). */
  custom: Schema.NullOr(CustomStatus),
  /**
   * Set while the person isn't online (exact for someone allowed to see it, rounded otherwise); null while they are
   * online, and when it's unknown. Missing from servers that don't know it.
   */
  lastSeen: Schema.NullOr(LastSeen).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type Status = typeof Status.Type

export const PersonWithStatus = Schema.Struct({ person: Person, status: Status })
export type PersonWithStatus = typeof PersonWithStatus.Type

/** One of my signed-in sessions (Settings → Security). */
export const SessionInfo = Schema.Struct({
  id: SessionId,
  /** A short label from the User-Agent at sign-in ("Chrome on macOS"), null when unknown. */
  device: Schema.NullOr(Schema.String),
  createdAt: Millis,
  expiresAt: Millis,
  /** The session this socket was opened with. */
  current: Schema.Boolean,
})
export type SessionInfo = typeof SessionInfo.Type
