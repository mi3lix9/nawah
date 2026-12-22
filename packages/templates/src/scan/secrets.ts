// Finds credentials someone left in a template by accident. No regex runs over a whole line: the text is cut into
// words in one pass and each word is checked against known key formats, so the time grows with the text's length only.

export interface Secret {
  readonly kind: string
  readonly start: number
  readonly end: number
}

const isDigit = (c: number) => c >= 48 && c <= 57
const isUpper = (c: number) => c >= 65 && c <= 90
const isLower = (c: number) => c >= 97 && c <= 122
const isKeyChar = (c: number) => isDigit(c) || isUpper(c) || isLower(c) || c === 95 || c === 45

const every = (s: string, from: number, test: (c: number) => boolean) => {
  for (let i = from; i < s.length; i++) if (!test(s.charCodeAt(i))) return false
  return true
}
const some = (s: string, test: (c: number) => boolean) => !every(s, 0, (c) => !test(c))

/** Longest part of a key without a dash or underscore: real keys have a long random part, names like `sk-my-key` don't. */
const longestPart = (s: string) => s.split(/[-_]/).reduce((max, part) => Math.max(max, part.length), 0)
const looksRandom = (s: string) => some(s, isDigit) && some(s, (c) => isUpper(c) || isLower(c)) && longestPart(s) >= 12

/** Stand-ins used in documentation: `AKIAIOSFODNN7EXAMPLE`, `ghp_xxxx…`, `your-token-here`. */
const isPlaceholder = (value: string) => {
  const s = value.toLowerCase()
  if (
    ["example", "placeholder", "your", "xxxx", "0000000", "1234567890", "redacted", "changeme"].some((w) =>
      s.includes(w),
    )
  )
    return true
  return new Set(s.replaceAll(/[-_]/g, "")).size <= 4
}

interface Format {
  readonly prefix: string
  readonly kind: string
  /** Characters after the prefix. */
  readonly min: number
  readonly max?: number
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
  { prefix: "AIza", kind: "Google API key", min: 35, max: 35 },
  { prefix: "GOCSPX-", kind: "Google client secret", min: 24 },
  { prefix: "npm_", kind: "npm token", min: 36, max: 36 },
]

const SECRET_NAMES = [
  "secret",
  "token",
  "password",
  "passwd",
  "apikey",
  "api_key",
  "api-key",
  "access_key",
  "private_key",
]

/** `user:password@host` after `://`. Reads at most 300 characters, so many `://` in a line stay cheap. */
const urlPassword = (line: string, from: number): Secret | null => {
  const authority = line.slice(from, from + 300).split(/[/\s?#"'`<>)\]]/, 1)[0] ?? ""
  const at = authority.lastIndexOf("@")
  const colon = authority.indexOf(":")
  if (at < 0 || colon < 0 || colon > at) return null
  const password = authority.slice(colon + 1, at)
  const lower = password.toLowerCase()
  if (password.length < 3 || /[${}*[]/.test(password) || isPlaceholder(password)) return null
  if (["password", "pass", "passwd", "pwd", "secret", "token"].includes(lower)) return null
  return { kind: "password in a link", start: from + colon + 1, end: from + at }
}

/** The value in `API_KEY = "…"`: long, mixed and not a stand-in. Keys with no known format, such as AWS's secret key. */
const assignedSecret = (line: string, nameStart: number, nameEnd: number): Secret | null => {
  const name = line.slice(Math.max(nameStart, nameEnd - 60), nameEnd).toLowerCase()
  if (!SECRET_NAMES.some((n) => name.endsWith(n))) return null
  let i = nameEnd
  const skip = (chars: string, most: number) => {
    for (let n = 0; n < most && i < line.length && chars.includes(line[i]!); n++) i++
  }
  skip("\"'`* ", 4)
  if (line[i] !== ":" && line[i] !== "=") return null
  i++
  skip("\"'`* ", 4)
  const start = i
  while (i < line.length && i - start < 200 && (isKeyChar(line.charCodeAt(i)) || "/+=".includes(line[i]!))) i++
  const value = line.slice(start, i)
  if (value.length < 20 || isPlaceholder(value)) return null
  const mixed = some(value, isDigit) && some(value, isLower) && some(value, isUpper)
  return mixed ? { kind: "password or key", start, end: i } : null
}

const wordSecret = (line: string, start: number, end: number): Secret | null => {
  for (const { prefix, kind, min, max, random } of FORMATS) {
    if (!line.startsWith(prefix, start)) continue
    const rest = line.slice(start + prefix.length, end)
    if (rest.length < min || (max !== undefined && rest.length > max)) continue
    if (isPlaceholder(rest) || (random === true && !looksRandom(rest))) continue
    if (kind === "AWS access key" && !every(rest, 0, (c) => isUpper(c) || isDigit(c))) continue
    return { kind, start, end }
  }
  // A JSON Web Token: three parts, the first two of them base64 of `{"…`.
  if (line.startsWith("eyJ", start) && end - start >= 12 && line.startsWith(".eyJ", end)) {
    let i = end + 1
    while (i < line.length && isKeyChar(line.charCodeAt(i))) i++
    const signature = i + 1
    if (line[i] === ".") for (i++; i < line.length && isKeyChar(line.charCodeAt(i));) i++
    if (i - signature >= 16) return { kind: "signed token (JWT)", start, end: i }
  }
  // A Telegram bot token: `123456789:AA…`.
  if (end - start >= 8 && end - start <= 10 && line[end] === ":" && every(line.slice(start, end), 0, isDigit)) {
    let i = end + 1
    while (i < line.length && isKeyChar(line.charCodeAt(i))) i++
    if (i - end - 1 === 35 && line.startsWith("AA", end + 1)) return { kind: "Telegram bot token", start, end: i }
  }
  return null
}

const WEBHOOKS = [
  "hooks.slack.com/services/T",
  "hooks.slack.com/triggers/T",
  "discord.com/api/webhooks/",
  "discordapp.com/api/webhooks/",
]

/** Every credential in one line, in order, without overlaps. */
export const findSecrets = (line: string): ReadonlyArray<Secret> => {
  const found: Array<Secret> = []
  const add = (secret: Secret | null) => {
    if (secret === null) return false
    found.push(secret)
    return true
  }
  let i = 0
  while (i < line.length) {
    if (line.startsWith("://", i) && add(urlPassword(line, i + 3))) {
      i = found.at(-1)!.end
      continue
    }
    if (line.startsWith("-----BEGIN ", i) && line.slice(i, i + 60).includes("PRIVATE KEY")) {
      found.push({ kind: "private key", start: i, end: line.length })
      break
    }
    if (!isKeyChar(line.charCodeAt(i))) {
      i++
      continue
    }
    const webhook = WEBHOOKS.find((w) => line.startsWith(w, i))
    if (webhook !== undefined) {
      let end = i + webhook.length
      while (end < line.length && (isKeyChar(line.charCodeAt(end)) || line[end] === "/")) end++
      if (end - i - webhook.length >= 20 && !isPlaceholder(line.slice(i + webhook.length, end))) {
        found.push({ kind: "webhook address", start: i, end })
        i = end
        continue
      }
    }
    let end = i
    while (end < line.length && isKeyChar(line.charCodeAt(end))) end++
    i = add(wordSecret(line, i, end)) || add(assignedSecret(line, i, end)) ? found.at(-1)!.end : end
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
