/**
 * Finds `@handle` tokens in a message body. Shared by the server (to resolve
 * mentions) and the web composer (to highlight them), so both agree.
 * A mention starts the body or follows whitespace or "(", and ends at a char
 * that can't be in a handle.
 */
export const findMentionTokens = (body: string): ReadonlyArray<{ handle: string; start: number; end: number }> => {
  const out: Array<{ handle: string; start: number; end: number }> = []
  // Case-insensitive: `@Ann` mentions `ann`.
  for (const m of body.matchAll(/(^|[\s(])@([a-z0-9_]{3,30})(?![a-z0-9_])/gi)) {
    const start = m.index + m[1]!.length
    out.push({ handle: m[2]!.toLowerCase(), start, end: start + 1 + m[2]!.length })
  }
  return out
}

/** What a Group mention names: everyone in the room, those online in it, or a role by name. */
export interface GroupMentionToken {
  readonly kind: "everyone" | "room" | "role"
  /** The role's name as written in the Group, for `kind: "role"`. */
  readonly roleName: string | null
  readonly start: number
  readonly end: number
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Finds `@everyone`, `@room` and `@<role name>` in a message body, with the same boundaries as `findMentionTokens`
 * (the start, whitespace or "(" before; no letter, digit or "_" after). Role names may have spaces, so the caller
 * passes the Group's names. Whether a token counts is the server's call (it needs `MentionEveryone`, or a mentionable role).
 */
export const findGroupMentionTokens = (
  body: string,
  roleNames: ReadonlyArray<string>,
): ReadonlyArray<GroupMentionToken> => {
  const out: Array<GroupMentionToken> = []
  const scan = (name: string, kind: GroupMentionToken["kind"], roleName: string | null) => {
    const re = new RegExp(`(^|[\\s(])@${escapeRegex(name)}(?![\\p{L}\\p{N}_])`, "giu")
    for (const m of body.matchAll(re)) {
      const start = m.index + m[1]!.length
      out.push({ kind, roleName, start, end: start + 1 + name.length })
    }
  }
  scan("everyone", "everyone", null)
  scan("room", "room", null)
  for (const name of new Set(roleNames)) if (name !== "@everyone") scan(name, "role", name)
  return out.sort((a, b) => a.start - b.start)
}
