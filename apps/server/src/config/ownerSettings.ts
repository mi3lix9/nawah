import {
  Forbidden,
  type GroupId,
  OPEN_RULES,
  type PolicyNotice,
  RUNTIME_MODES,
  type RuntimeMode,
  type ServerRules,
  stricterMode,
  WORKSPACE_RULES,
} from "@nawah/contracts"
import { POLICY_TEXT_VERSION, type PolicyFacts } from "@nawah/contracts/policies"
import { Config, Context, Effect, Redacted, Schema } from "effect"
import { isEmailAddress } from "../connections/email.ts"
import type { TemplateConfig } from "../templates/TemplateSettings.ts"

/** What the server owner set (specs/server-owner/SPEC.md): the rules clients see, and what only the server needs. */
export interface OwnerSettings {
  readonly rules: ServerRules
  /** `NAWAH_SERVER_NAME`: names the workspace's Group when it is made. */
  readonly serverName: string | null
  /** `NAWAH_HOME_GROUP`: which Group is the workspace, when the server already has several. */
  readonly homeGroupId: GroupId | null
  /** `NAWAH_SETUP_CODE`; null: the server makes one when it needs an owner. */
  readonly setupCode: string | null
  readonly sessionDays: number
  /** `NAWAH_EMAIL_FROM`: the sender of codes; null when the server sends none. */
  readonly emailFrom: string | null
  /** Who runs the server and its policies (specs/policies/SPEC.md); null when the owner hasn't said. */
  readonly policies: PolicySettings | null
}

export interface PolicySettings {
  /** `<text>.<owner>`: people agree again when it changes. */
  readonly version: string
  readonly facts: PolicyFacts
  /** `NAWAH_POLICIES_NOTICE…`: a change that is announced. */
  readonly notice: PolicyNotice | null
}

export const OPEN_SETTINGS: OwnerSettings = {
  rules: OPEN_RULES,
  serverName: null,
  homeGroupId: null,
  setupCode: null,
  sessionDays: 30,
  emailFrom: null,
  policies: null,
}

export const OwnerSettingsRef = Context.Reference<OwnerSettings>("@nawah/server/config/OwnerSettings", {
  defaultValue: () => OPEN_SETTINGS,
})

/** A wrong value stops the start; the message names the setting and what it takes. */
export class BadSetting extends Schema.TaggedError<BadSetting>()("BadSetting", { message: Schema.String }) {}

const bad = (name: string, takes: string, got: string) =>
  new BadSetting({ message: `${name} must be ${takes}, not "${got}"` })

/** Trimmed; empty counts as unset (Compose passes unset variables as ""). */
const text = (name: string) =>
  Config.String(name).pipe(
    Config.withDefault(""),
    Config.map((v) => v.trim() || null),
  )

const oneOf = <const A extends string>(name: string, values: ReadonlyArray<A>, fallback: A) =>
  Effect.flatMap(text(name), (v) =>
    v === null
      ? Effect.succeed(fallback)
      : (values as ReadonlyArray<string>).includes(v)
        ? Effect.succeed(v as A)
        : Effect.fail(bad(name, `one of ${values.join(", ")}`, v)),
  )

const onOff = (name: string, fallback: boolean) =>
  Effect.map(oneOf(name, ["on", "off"], fallback ? "on" : "off"), (v) => v === "on")

const wholeNumber = (name: string, max: number) =>
  Effect.flatMap(text(name), (v) =>
    v === null
      ? Effect.succeed(null)
      : /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= max
        ? Effect.succeed(Number(v))
        : Effect.fail(bad(name, `a whole number from 1 to ${max}`, v)),
  )

const matching = (name: string, takes: string, ok: (v: string) => boolean) =>
  Effect.flatMap(text(name), (v) => (v === null || ok(v) ? Effect.succeed(v) : Effect.fail(bad(name, takes, v))))

const isHttpsUrl = (v: string) => URL.canParse(v) && new URL(v).protocol === "https:"
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

const COUNTRY = /^[A-Z]{2}$/
/** Two letters that name a country in both languages of the policies. */
const isCountry = (v: string) => COUNTRY.test(v) && new Intl.DisplayNames(["en"], { type: "region" }).of(v) !== v
const isDay = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)

const MAX_NOTICE = 300

/** Who runs the server, and what fills in its policies (specs/policies/SPEC.md §1). */
const policySettings = Effect.fnUntraced(function* (rules: ServerRules, sessionDays: number) {
  const country = (name: string) => matching(name, "a country's two letters, like SA", isCountry)
  const email = (name: string) => matching(name, "an email address", isEmailAddress)
  const operator = yield* text("NAWAH_OPERATOR")
  const contact = yield* email("NAWAH_CONTACT_EMAIL")
  const privacyUrl = yield* matching("NAWAH_PRIVACY_URL", "an https address", isHttpsUrl)
  const termsUrl = yield* matching("NAWAH_TERMS_URL", "an https address", isHttpsUrl)
  const [site = "http://localhost:4411"] = ((yield* text("WEB_ORIGINS")) ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean)
  const facts = {
    country: yield* country("NAWAH_OPERATOR_COUNTRY"),
    childSafety: yield* email("NAWAH_CHILD_SAFETY_EMAIL"),
    authority: yield* text("NAWAH_CHILD_SAFETY_AUTHORITY"),
    host: yield* text("NAWAH_HOST"),
    hostCountry: yield* country("NAWAH_HOST_COUNTRY"),
    fileHost: yield* text("NAWAH_FILE_HOST"),
    emailService: rules.email ? ((yield* text("NAWAH_EMAIL_SERVICE")) ?? "Resend") : null,
    backupDays: yield* wholeNumber("NAWAH_BACKUP_DAYS", 3650),
    logDays: yield* wholeNumber("NAWAH_LOG_DAYS", 3650),
    liability: yield* text("NAWAH_LIABILITY"),
    effective: yield* matching("NAWAH_POLICIES_DATE", "a day like 2027-01-31", isDay),
    publisher: yield* onOff("NAWAH_APP_PUBLISHER", false),
  }
  const version = (yield* wholeNumber("NAWAH_POLICIES_VERSION", 1_000_000)) ?? 1
  const from = yield* matching("NAWAH_POLICIES_NOTICE_DATE", "a day like 2027-01-31", isDay)
  const sentence = (name: string) =>
    matching(name, `one short sentence, at most ${MAX_NOTICE} characters`, (v) => v.length <= MAX_NOTICE)
  const en = yield* sentence("NAWAH_POLICIES_NOTICE")
  const ar = yield* sentence("NAWAH_POLICIES_NOTICE_AR")
  const notice = from !== null && en !== null ? { from, en, ar: ar ?? en } : null
  if (notice === null && (from !== null || en !== null || ar !== null))
    return yield* new BadSetting({
      message: "A notice about the policies needs both NAWAH_POLICIES_NOTICE_DATE and NAWAH_POLICIES_NOTICE",
    })
  if (operator === null || contact === null) {
    if (operator !== null || contact !== null || privacyUrl !== null || termsUrl !== null || notice !== null)
      return yield* new BadSetting({
        message: "This server's policies need both NAWAH_OPERATOR and NAWAH_CONTACT_EMAIL",
      })
    return null
  }
  return {
    version: `${POLICY_TEXT_VERSION}.${version}`,
    notice,
    facts: {
      ...facts,
      operator,
      contact,
      childSafety: facts.childSafety ?? contact,
      privacyUrl,
      termsUrl,
      site,
      sessionDays,
      keepDays: rules.keepMessagesDays,
      channels: rules.channels,
      stories: rules.stories,
    },
  } satisfies PolicySettings
})

/** Reads every owner setting: the mode picks the defaults, a setting of its own wins. */
export const ownerSettings = Effect.gen(function* () {
  const mode = yield* oneOf("NAWAH_MODE", ["open", "workspace"], "open")
  const base = mode === "workspace" ? WORKSPACE_RULES : OPEN_RULES
  const createGroups = yield* oneOf("NAWAH_CREATE_GROUPS", ["everyone", "admins", "owner", "off"], base.createGroups)
  const domains = ((yield* text("NAWAH_EMAIL_DOMAINS")) ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean)
  const wrong = domains.find((d) => !DOMAIN.test(d))
  if (wrong !== undefined) return yield* bad("NAWAH_EMAIL_DOMAINS", "domains like acme.com, separated by commas", wrong)
  const emailFrom = yield* matching("NAWAH_EMAIL_FROM", "an email address", isEmailAddress)
  const email = emailFrom !== null && (yield* text("RESEND_API_KEY")) !== null
  if (domains.length > 0 && !email)
    return yield* new BadSetting({
      message: "NAWAH_EMAIL_DOMAINS needs email to check addresses: set RESEND_API_KEY and NAWAH_EMAIL_FROM too",
    })
  const keep = yield* text("NAWAH_KEEP_MESSAGES_DAYS")
  const rules: ServerRules = {
    mode,
    createGroups: createGroups === "admins" ? "owner" : createGroups,
    adminsCreateGroups: createGroups === "admins",
    channels: yield* onOff("NAWAH_CHANNELS", base.channels),
    stories: yield* onOff("NAWAH_STORIES", base.stories),
    signUp: yield* oneOf("NAWAH_SIGN_UP", ["open", "invite", "closed"], base.signUp),
    emailDomains: domains,
    email,
    createBots: yield* oneOf("NAWAH_CREATE_BOTS", ["everyone", "admins", "off"], base.createBots),
    botMaxAccess: yield* oneOf("NAWAH_BOT_MAX_ACCESS", RUNTIME_MODES, base.botMaxAccess),
    connections: yield* onOff("NAWAH_CONNECTIONS", base.connections),
    summaries: yield* oneOf("NAWAH_SUMMARIES", ["on", "groups", "off"], base.summaries),
    logoUrl: yield* matching("NAWAH_LOGO_URL", "an https address", isHttpsUrl),
    accent: yield* matching("NAWAH_ACCENT", "a color like #2a77c5", (v) => /^#[0-9a-f]{6}$/i.test(v)),
    language: yield* oneOf("NAWAH_LANGUAGE", ["system", "en", "ar"], base.language),
    keepMessagesDays: keep === "forever" ? null : yield* wholeNumber("NAWAH_KEEP_MESSAGES_DAYS", 36_500),
    maxFileMb: (yield* wholeNumber("NAWAH_MAX_FILE_MB", OPEN_RULES.maxFileMb)) ?? base.maxFileMb,
  }
  const sessionDays = (yield* wholeNumber("NAWAH_SESSION_DAYS", 365)) ?? OPEN_SETTINGS.sessionDays
  return {
    rules,
    serverName: yield* text("NAWAH_SERVER_NAME"),
    homeGroupId: (yield* text("NAWAH_HOME_GROUP")) as GroupId | null,
    setupCode: yield* matching("NAWAH_SETUP_CODE", "at least 12 characters", (v) => v.length >= 12),
    sessionDays,
    emailFrom: email ? emailFrom : null,
    policies: yield* policySettings(rules, sessionDays),
  } satisfies OwnerSettings
})

const REGISTRY = "https://raw.githubusercontent.com/mi3lix9/nawah/registry/v1"

/** The gallery of Bot templates (specs/bot-model/SPEC.md §4), read the same way. */
export const templateSettings = Effect.gen(function* () {
  const registry =
    (yield* matching("BOT_REGISTRY_URL", 'an https address or "off"', (v) => v === "off" || isHttpsUrl(v))) ?? REGISTRY
  const admins = ((yield* text("NAWAH_ADMINS")) ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
  const wrong = admins.find((id) => !/^p_\w+$/.test(id))
  if (wrong !== undefined) return yield* bad("NAWAH_ADMINS", "ids of people like p_…, separated by commas", wrong)
  const githubToken = yield* text("GITHUB_TOKEN")
  return {
    registryUrl: registry === "off" ? null : registry.replace(/\/index\.json$/, "").replace(/\/+$/, ""),
    githubToken: githubToken === null ? null : Redacted.make(githubToken),
    adminIds: new Set(admins),
  } satisfies TemplateConfig
})

/** The refusals for what the owner turned off (specs/server-owner/SPEC.md §2). */
export const channelsOff = new Forbidden({ message: "Channels are off on this server" })
export const storiesOff = new Forbidden({ message: "Stories are off on this server" })
export const connectionsOff = new Forbidden({ message: "Connections are off on this server" })

/** Refuses a permission mode above the owner's cap (`NAWAH_BOT_MAX_ACCESS`). */
export const withinCap = (rules: ServerRules, mode: RuntimeMode) =>
  stricterMode(mode, rules.botMaxAccess) === mode
    ? Effect.void
    : Effect.fail(new Forbidden({ message: `Bots on this server can run at most in "${rules.botMaxAccess}" mode` }))
