import { DELETED_HANDLE } from "./person.ts"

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

/**
 * Telegram-style `#tag` tokens: `#` at the start or after whitespace or "(", then letters, digits and "_" with at
 * least one letter or "_" (`#2` is a number, not a tag). `tag` is as written, without the `#`.
 */
export const findHashtags = (body: string): ReadonlyArray<{ tag: string; start: number; end: number }> => {
  const out: Array<{ tag: string; start: number; end: number }> = []
  for (const m of body.matchAll(/(^|[\s(])#([\p{L}\p{M}\p{N}_]{1,64})(?![\p{L}\p{M}\p{N}_])/gu)) {
    if (!/[\p{L}_]/u.test(m[2]!)) continue
    const start = m.index + m[1]!.length
    out.push({ tag: m[2]!, start, end: start + 1 + m[2]!.length })
  }
  return out
}

/**
 * A `$skill` mention as T3 Code reads one (`SKILL_MENTION_PATTERN` in `@t3tools/shared/composerInlineTokens`):
 * `$` at the start or after whitespace or "(", a name of letters, digits, "-", "_" and ":" with at least one letter.
 * Money (`$5`, `$20k`) is not a skill.
 */
export const findSkillTokens = (body: string): ReadonlyArray<{ name: string; start: number; end: number }> => {
  const out: Array<{ name: string; start: number; end: number }> = []
  for (const m of body.matchAll(/(^|[\s(])\$([a-zA-Z0-9][a-zA-Z0-9_-]*(?::[a-zA-Z0-9_-]+)*)(?![a-zA-Z0-9_:-])/g)) {
    if (!/[a-zA-Z]/.test(m[2]!) || /^[0-9][0-9_]*(?:[kK]|[mMbBtT]n?)?$/.test(m[2]!)) continue
    const start = m.index + m[1]!.length
    out.push({ name: m[2]!, start, end: start + 1 + m[2]!.length })
  }
  return out
}

/**
 * Earlier messages a Bot reads as context must not call a skill: T3 Code would run every `$skill` in the turn's
 * text. A word joiner after the `$` keeps the text readable and breaks the mention.
 */
export const quoteSkillMentions = (text: string): string => {
  const tokens = findSkillTokens(text)
  let out = ""
  let at = 0
  for (const tok of tokens) {
    out += `${text.slice(at, tok.start)}$\u2060`
    at = tok.start + 1
  }
  return out + text.slice(at)
}

/**
 * Makes `@path` imports of files outside the agent's folder plain text, with a space after the `@` (an invisible
 * character would become part of the first folder's name, which a `..` after it takes away again). Claude Code
 * puts such a file into the agent's context by itself, from a prompt or a skill without asking anyone, and Antigravity
 * does for `@[label](path)`. For text somebody else than the Bot's owner wrote. Only what can lead outside is touched:
 * a path from the home folder or the root, one with `..`, a hidden file, a quoted path, or `server:resource`. Handles,
 * emails, package names, decorators and paths inside the folder stay as they are.
 */
export const inertImports = (text: string): string =>
  text.replace(/(?:\\ |\S)+/gu, (word) => {
    if (!word.includes("@")) return word
    const up = Math.max(word.lastIndexOf("/.."), word.lastIndexOf("\\.."))
    return word.replace(
      /(?<![\p{L}\p{N}.%+-])@(?=(["'~/\\.[]|[A-Za-z]:[\\/]|[\w-]+:[^\s:])?)/gu,
      (at, outside: string | undefined, index: number) => (outside !== undefined || index < up ? "@ " : at),
    )
  })

interface Span {
  readonly start: number
  readonly end: number
}
/** A text with what stands in it. */
export interface Mentioned<M extends Span & { readonly memberId: string }, S extends Span> {
  readonly body: string
  readonly mentions: ReadonlyArray<M>
  readonly stickers: ReadonlyArray<S>
}

/**
 * A text of somebody else that mentions `personId`, whose account was deleted: `@handle` becomes `@deleted_account`,
 * still a mention of the same id, so it never means whoever takes the handle next. What stands behind it moves along.
 */
export const unname = <M extends Span & { readonly memberId: string }, S extends Span>(
  text: Mentioned<M, S>,
  personId: string,
): Mentioned<M, S> => {
  const name = `@${DELETED_HANDLE}`
  const theirs = text.mentions.filter((m) => m.memberId === personId).sort((a, b) => a.start - b.start)
  let body = ""
  let at = 0
  for (const m of theirs) {
    body += text.body.slice(at, m.start) + name
    at = m.end
  }
  body += text.body.slice(at)
  const moved = <T extends Span>(s: T, length: number): T => {
    const by = theirs.filter((m) => m.end <= s.start).reduce((sum, m) => sum + name.length - (m.end - m.start), 0)
    return { ...s, start: s.start + by, end: s.start + by + length }
  }
  return {
    body,
    mentions: text.mentions.map((m) => moved(m, m.memberId === personId ? name.length : m.end - m.start)),
    stickers: text.stickers.map((s) => moved(s, s.end - s.start)),
  }
}
