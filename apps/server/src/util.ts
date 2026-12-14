import { Clock } from "effect"

/** Ids: a kind prefix plus a UUID v7, so they sort by time and a MemberId tells a person from a Bot. */
export const newId = (prefix: "p" | "b" | "g" | "s" | "r" | "c" | "m" | "i" | "k" | "t" | "a" | "x"): string =>
  `${prefix}_${Bun.randomUUIDv7()}`

export const now = Clock.currentTimeMillis

export const sha256 = (s: string): string => new Bun.CryptoHasher("sha256").update(s).digest("hex")

/** 32 random bytes, base64url: a session token or ticket. */
export const randomToken = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Buffer.from(bytes).toString("base64url")
}

const COLORS = ["#e11d48", "#ea580c", "#ca8a04", "#16a34a", "#0891b2", "#2563eb", "#7c3aed", "#c026d3"]
export const avatarColor = (seed: string): string => COLORS[Number(Bun.hash(seed) % BigInt(COLORS.length))]!

/** Escapes `%`, `_` and `\` for a LIKE pattern. */
export const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`)

export const dedupe = <A>(xs: Iterable<A>): Array<A> => [...new Set(xs)]

/** Brands are distinct (PersonId is not a MemberId), so crossing them is an explicit, greppable cast. */
export const asMember = (id: string): import("@nawah/contracts").MemberId => id as import("@nawah/contracts").MemberId
export const asPerson = (id: string): import("@nawah/contracts").PersonId => id as import("@nawah/contracts").PersonId

/** `sql.insert` wants a non-empty array. */
export const nonEmpty = <A>(xs: ReadonlyArray<A>): readonly [A, ...Array<A>] =>
  xs as unknown as readonly [A, ...Array<A>]
