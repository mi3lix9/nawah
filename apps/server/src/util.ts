import { Clock } from "effect"

/** Ids: a kind prefix plus a UUID v7, so they sort by time and a MemberId tells a person from a Bot. */
export const newId = (
  prefix:
    | "p"
    | "b"
    | "g"
    | "s"
    | "r"
    | "c"
    | "m"
    | "i"
    | "k"
    | "t"
    | "a"
    | "x"
    | "md"
    | "ro"
    | "br"
    | "fo"
    | "fw"
    | "ch"
    | "st"
    | "sp"
    | "sg"
    | "pl"
    | "tr"
    | "tq"
    | "cn"
    | "eo"
    | "au"
    | "ar"
    | "rd"
    | "ri"
    | "pm"
    | "rp"
    | "dc",
): string => `${prefix}_${Bun.randomUUIDv7()}`

export const now = Clock.currentTimeMillis

export const sha256 = (s: string): string => new Bun.CryptoHasher("sha256").update(s).digest("hex")

/** 32 random bytes, base64url: a session token or ticket. */
export const randomToken = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Buffer.from(bytes).toString("base64url")
}

// Telegram's peer colors, AA for white initials: the same list as PEER_COLORS in packages/ui/src/names.ts.
const COLORS = ["#c84e42", "#b15f26", "#6c61df", "#31862f", "#1a8478", "#2c7dac", "#c04c68"]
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

/** A short device label from a User-Agent ("Chrome on macOS"), null when it names no browser or app. */
export const deviceLabel = (ua: string | null | undefined): string | null => {
  if (!ua) return null
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iOS|CFNetwork/.test(ua)
      ? "iOS"
      : /Mac OS X|Macintosh/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux|X11/.test(ua)
            ? "Linux"
            : null
  const app = !ua.startsWith("Mozilla") && /okhttp|CFNetwork|Nawah/.test(ua)
  const client = app
    ? "Nawah app"
    : /Edg\//.test(ua)
      ? "Edge"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null
  return client && (os ? `${client} on ${os}` : client)
}
