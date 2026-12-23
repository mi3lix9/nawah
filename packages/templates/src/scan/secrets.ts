// Finds credentials someone left in a template by accident. No regex runs over a whole line: the text is cut into
// words in one pass, and each check reads at most MAX_VALUE characters, so the time grows with the length only.

export interface Secret {
  readonly kind: string
  readonly start: number
  readonly end: number
}

const MAX_VALUE = 200

const isDigit = (c: number) => c >= 48 && c <= 57
const isUpper = (c: number) => c >= 65 && c <= 90
const isLower = (c: number) => c >= 97 && c <= 122
const isAlphanumeric = (c: number) => isDigit(c) || isUpper(c) || isLower(c)
const isKeyChar = (c: number) => isAlphanumeric(c) || c === 95 || c === 45
/** `_` and `-` start a new part of a word: `KEY_ghp_…`, `token-ghp_…`. */
const isSeparator = (c: number) => c === 95 || c === 45

/** Where the run of characters that pass ends. */
const runEnd = (line: string, start: number, test: (c: number) => boolean, max = line.length): number => {
  const limit = Math.min(line.length, start + max)
  let i = start
  while (i < limit && test(line.charCodeAt(i))) i++
  return i
}

/**
 * Whether a value was drawn at random rather than named: letters and digits take turns. `useOAuth2TokenProvider` and
 * `claude-sonnet-4-5` change between them once or twice, a random value of 20 characters about six times.
 */
const looksRandom = (line: string, start: number, end: number): boolean => {
  let turns = 0
  for (let i = start + 1; i < end; i++) {
    const [a, b] = [line.charCodeAt(i - 1), line.charCodeAt(i)]
    if (isAlphanumeric(a) && isAlphanumeric(b) && isDigit(a) !== isDigit(b)) turns++
  }
  return turns >= 4
}

/** Real keys have a long part without a dash or underscore; names such as `sk-my-key` don't. */
const longestPart = (line: string, start: number, end: number): number => {
  let longest = 0
  for (let i = start; i < end;) {
    const stop = runEnd(line, i, isAlphanumeric, end - i)
    longest = Math.max(longest, stop - i)
    i = stop + 1
  }
  return longest
}

/** Stand-ins used in documentation: `AKIAIOSFODNN7EXAMPLE`, `ghp_xxxx…`, `your-token-here`. */
const isPlaceholder = (value: string) => {
  const s = value.slice(0, 64).toLowerCase()
  return (
    ["example", "placeholder", "your", "xxxx", "0000000", "1234567890", "redacted", "changeme"].some((w) =>
      s.includes(w),
    ) || new Set(s.replaceAll(/[-_]/g, "")).size <= 4
  )
}

interface Format {
  readonly prefix: string
  readonly kind: string
  /** Characters after the prefix. */
  readonly min: number
  readonly max?: number
  /** The prefix is short or common, so the rest must look like a key. */
  readonly random?: boolean
}
const FORMATS: ReadonlyArray<Format> = [
  ...["AKIA", "ASIA"].map((prefix) => ({ prefix, kind: "AWS access key", min: 16, max: 16 })),
  ...["ghp_", "gho_", "ghu_", "ghs_", "ghr_"].map((prefix) => ({ prefix, kind: "GitHub token", min: 36 })),
  { prefix: "github_pat_", kind: "GitHub token", min: 40 },
  { prefix: "glpat-", kind: "GitLab token", min: 20 },
  ...["xoxb-", "xoxa-", "xoxp-", "xoxr-", "xoxs-", "xoxe-", "xapp-"].map((prefix) => ({
    prefix,
    kind: "Slack token",
    min: 20,
    random: true,
  })),
  ...["sk_live_", "rk_live_"].map((prefix) => ({ prefix, kind: "Stripe key", min: 20 })),
  { prefix: "whsec_", kind: "Stripe webhook secret", min: 24, random: true },
  { prefix: "sk-ant-", kind: "Anthropic key", min: 20, random: true },
  { prefix: "sk-", kind: "API key", min: 20, random: true },
  { prefix: "xai-", kind: "API key", min: 40, random: true },
  { prefix: "hf_", kind: "Hugging Face token", min: 30, random: true },
  { prefix: "AIza", kind: "Google API key", min: 35, max: 35 },
  { prefix: "GOCSPX-", kind: "Google client secret", min: 24 },
  { prefix: "npm_", kind: "npm token", min: 36, max: 36 },
]

/** A key of a known format that starts here. */
const knownFormat = (line: string, start: number, wordEnd: number): Secret | null => {
  for (const { prefix, kind, min, max, random } of FORMATS) {
    if (!line.startsWith(prefix, start)) continue
    const from = start + prefix.length
    const end = Math.min(wordEnd, from + MAX_VALUE)
    if (end - from < min || (max !== undefined && end - from > max)) continue
    if (random === true && (longestPart(line, from, end) < 12 || !looksRandom(line, from, end))) continue
    if (kind === "AWS access key" && runEnd(line, from, (c) => isUpper(c) || isDigit(c)) < end) continue
    if (isPlaceholder(line.slice(from, end))) continue
    return { kind, start, end: wordEnd }
  }
  return null
}

const wordSecret = (line: string, start: number, end: number): Secret | null => {
  for (let i = start; i < end; i++) {
    if (i > start && !isSeparator(line.charCodeAt(i - 1))) continue
    const known = knownFormat(line, i, end)
    if (known !== null) return known
  }
  // A JSON Web Token: three parts, the first two of them base64 of `{"…`.
  const jwt = line.startsWith(".eyJ", end) ? line.slice(start, end).indexOf("eyJ") : -1
  if (jwt >= 0 && end - start - jwt >= 12) {
    const dot = runEnd(line, end + 1, isKeyChar)
    const stop = line[dot] === "." ? runEnd(line, dot + 1, isKeyChar) : dot
    if (stop - dot > 16) return { kind: "signed token (JWT)", start: start + jwt, end: stop }
  }
  // SendGrid: `SG.` and two parts.
  if (line[end] === "." && line.startsWith("SG", start) && end - start === 2) {
    const dot = runEnd(line, end + 1, isKeyChar)
    const stop = line[dot] === "." ? runEnd(line, dot + 1, isKeyChar) : dot
    if (dot - end > 16 && stop - dot > 32) return { kind: "SendGrid key", start, end: stop }
  }
  // Telegram: `123456789:AA…`, after `bot` in an address.
  const digits = line.startsWith("bot", start) ? start + 3 : start
  if (line.startsWith(":AA", end) && end - digits >= 8 && end - digits <= 10 && runEnd(line, digits, isDigit) === end) {
    const stop = runEnd(line, end + 1, isKeyChar)
    if (stop - end === 36) return { kind: "Telegram bot token", start: digits, end: stop }
  }
  return null
}

const SECRET_NAME =
  /(?:secret|token|password|passwd|passphrase|api[-_]?key|access[-_]?key|private[-_]?key|secret[-_]?key)$/i

const isSpace = (c: number) => c === 32 || c === 9
const isQuote = (c: number) => c === 34 || c === 39 || c === 96

/**
 * The value in `client_secret: "…"` or `CLIENT_SECRET=…`, for keys without a known format. It is a guess, and a wrong
 * one keeps a template out of the gallery, so the value must be quoted or in an environment file's style, and random.
 */
const assignedSecret = (line: string, nameStart: number, nameEnd: number): Secret | null => {
  if (!SECRET_NAME.test(line.slice(Math.max(nameStart, nameEnd - 20), nameEnd))) return null
  let i = isQuote(line.charCodeAt(nameEnd)) ? nameEnd + 1 : nameEnd
  i = runEnd(line, i, isSpace, 4)
  const assigned = line[i] === "=" || line[i] === ":"
  if (!assigned) return null
  const equals = line[i] === "="
  i = runEnd(line, i + 1, isSpace, 4)
  const quote = line.charCodeAt(i)
  const quoted = isQuote(quote)
  const from = quoted ? i + 1 : i
  const to = runEnd(line, from, (c) => (quoted ? c !== quote : !isSpace(c) && !isQuote(c)), MAX_VALUE)
  if (quoted) {
    if (line.charCodeAt(to) !== quote) return null
  } else {
    const environment =
      equals && (line.slice(0, Math.min(nameStart, 200)).trim() === "" || isUpper(line.charCodeAt(nameStart)))
    if (!environment) return null
  }
  if (to - from < 16 || !looksRandom(line, from, to) || isPlaceholder(line.slice(from, to))) return null
  return { kind: "password or key", start: from, end: to }
}

/** `Bearer …` with a random value. */
const bearerSecret = (line: string, start: number, end: number): Secret | null => {
  if (end - start !== 6 || line[end] !== " " || line.slice(start, end).toLowerCase() !== "bearer") return null
  const stop = runEnd(line, end + 1, (c) => isKeyChar(c) || ".~+/=".includes(String.fromCharCode(c)), MAX_VALUE)
  if (stop - end <= 20 || !looksRandom(line, end + 1, stop) || isPlaceholder(line.slice(end + 1, stop))) return null
  return { kind: "bearer token", start: end + 1, end: stop }
}

/** `user:password@host` after `://`. */
const urlPassword = (line: string, from: number): Secret | null => {
  const authority = line.slice(
    from,
    runEnd(line, from, (c) => !isSpace(c) && !isQuote(c) && !"/?#<>)]".includes(String.fromCharCode(c)), MAX_VALUE),
  )
  const at = authority.lastIndexOf("@")
  const colon = authority.indexOf(":")
  if (at < 0 || colon < 0 || colon > at) return null
  // A password for this computer only.
  if (/^(localhost|127\.0\.0\.1)(:|$)/.test(authority.slice(at + 1))) return null
  const password = authority.slice(colon + 1, at)
  if (password.length < 3 || /[${}*[]/.test(password) || isPlaceholder(password)) return null
  if (["password", "pass", "passwd", "pwd", "secret", "token"].includes(password.toLowerCase())) return null
  return { kind: "password in a link", start: from + colon + 1, end: from + at }
}

const WEBHOOKS = [
  "hooks.slack.com/services/T",
  "hooks.slack.com/triggers/T",
  "discord.com/api/webhooks/",
  "discordapp.com/api/webhooks/",
]
const webhook = (line: string, start: number): Secret | null => {
  const address = WEBHOOKS.find((prefix) => line.startsWith(prefix, start))
  if (address === undefined) return null
  const from = start + address.length
  const end = runEnd(line, from, (c) => isKeyChar(c) || c === 47)
  return end - from < 20 || isPlaceholder(line.slice(from, end)) ? null : { kind: "webhook address", start, end }
}

/** Every credential in one line, in order, without overlaps. */
export const findSecrets = (line: string): ReadonlyArray<Secret> => {
  const found: Array<Secret> = []
  let i = 0
  while (i < line.length) {
    if (line.startsWith("-----BEGIN ", i) && line.slice(i, i + 60).includes("PRIVATE KEY")) {
      found.push({ kind: "private key", start: i, end: line.length })
      break
    }
    let next = i + 1
    let secret: Secret | null = null
    if (line.startsWith("://", i)) secret = urlPassword(line, i + 3)
    else if (isKeyChar(line.charCodeAt(i))) {
      next = runEnd(line, i, isKeyChar)
      secret =
        webhook(line, i) ?? wordSecret(line, i, next) ?? bearerSecret(line, i, next) ?? assignedSecret(line, i, next)
    }
    if (secret !== null) found.push(secret)
    i = secret?.end ?? next
  }
  return found
}

/** The text with every credential replaced, for a file name or a field that is repeated in a message. */
export const hideSecrets = (text: string): string => {
  let out = ""
  let from = 0
  for (const { start, end } of findSecrets(text)) {
    out += `${text.slice(from, start)}[hidden]`
    from = end
  }
  return out + text.slice(from)
}
