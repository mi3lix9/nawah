import { Schema } from "effect"
import { Millis, PersonId, SessionId } from "./ids.ts"

export const Handle = Schema.String.check(Schema.isPattern(/^[a-z0-9_]{3,30}$/))
/** Handles are case-insensitive: `@Ann` is `ann`. A leading `@` and spaces are dropped. */
export const normalizeHandle = (value: string) => value.trim().replace(/^@/, "").toLowerCase()
/** Handles no account may take: they are Group mentions (`@everyone`, `@room`). Accounts that already hold one keep it. */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set(["everyone", "room"])
export const isReservedHandle = (handle: string) => RESERVED_HANDLES.has(normalizeHandle(handle))
export const DisplayName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60))

export const Person = Schema.Struct({
  id: PersonId,
  handle: Handle,
  displayName: DisplayName,
  avatarColor: Schema.String,
  /** When the photo last changed, null without one. Also the cache key for `accounts.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  createdAt: Millis,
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

export const Status = Schema.Struct({
  personId: PersonId,
  presence: Presence,
  dnd: Schema.Boolean,
  custom: Schema.NullOr(CustomStatus),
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
