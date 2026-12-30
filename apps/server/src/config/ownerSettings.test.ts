import { it } from "@effect/vitest"
import { OPEN_RULES, WORKSPACE_RULES } from "@nawah/contracts"
import { ConfigProvider, Effect, Redacted } from "effect"
import { expect } from "vitest"
import { OPEN_SETTINGS, ownerSettings, templateSettings } from "./ownerSettings.ts"

const read = (env: Record<string, string>) =>
  ownerSettings.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
const refused = (env: Record<string, string>) => Effect.map(Effect.flip(read(env)), (e) => e.message)

it.effect("nothing set, or set empty, is an open server", () =>
  Effect.gen(function* () {
    expect(yield* read({})).toEqual(OPEN_SETTINGS)
    expect(yield* read({ NAWAH_MODE: "", NAWAH_CHANNELS: " ", NAWAH_MAX_FILE_MB: "" })).toEqual(OPEN_SETTINGS)
  }),
)

it.effect("the mode picks the defaults and a setting of its own wins", () =>
  Effect.gen(function* () {
    expect((yield* read({ NAWAH_MODE: "workspace" })).rules).toEqual(WORKSPACE_RULES)
    const s = yield* read({ NAWAH_MODE: "workspace", NAWAH_STORIES: "on", NAWAH_CREATE_GROUPS: "everyone" })
    expect(s.rules).toEqual({ ...WORKSPACE_RULES, stories: true, createGroups: "everyone" })
    expect((yield* read({ NAWAH_MODE: "workspace", NAWAH_CREATE_GROUPS: "admins" })).rules).toEqual({
      ...WORKSPACE_RULES,
      createGroups: "owner",
      adminsCreateGroups: true,
    })
    expect((yield* read({ NAWAH_SERVER_NAME: " Acme " })).serverName).toBe("Acme")
    expect((yield* read({ NAWAH_CREATE_GROUPS: "owner" })).rules).toEqual({ ...OPEN_RULES, createGroups: "owner" })
  }),
)

it.effect("a wrong value stops the start and names the setting", () =>
  Effect.gen(function* () {
    expect(yield* refused({ NAWAH_MODE: "company" })).toBe('NAWAH_MODE must be one of open, workspace, not "company"')
    expect(yield* refused({ NAWAH_MAX_FILE_MB: "500" })).toContain("NAWAH_MAX_FILE_MB")
    expect(yield* refused({ NAWAH_SESSION_DAYS: "0" })).toContain("NAWAH_SESSION_DAYS")
    expect(yield* refused({ NAWAH_LOGO_URL: "http://acme.com/l.png" })).toContain("NAWAH_LOGO_URL")
    expect(yield* refused({ NAWAH_SETUP_CODE: "acme2026" })).toContain("at least 12 characters")
    expect(yield* refused({ NAWAH_ACCENT: "blue" })).toContain("NAWAH_ACCENT")
  }),
)

it.effect("the template gallery's settings", () =>
  Effect.gen(function* () {
    const read = (env: Record<string, string>) =>
      templateSettings.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
    const refused = (env: Record<string, string>) => Effect.map(Effect.flip(read(env)), (e) => e.message)
    const usual = yield* read({ BOT_REGISTRY_URL: "", GITHUB_TOKEN: " ", NAWAH_ADMINS: "" })
    expect(usual).toEqual(yield* read({}))
    expect(usual).toMatchObject({ githubToken: null, adminIds: new Set() })
    expect(usual.registryUrl).toMatch(/^https:/)
    expect((yield* read({ BOT_REGISTRY_URL: "off" })).registryUrl).toBeNull()
    const set = yield* read({
      BOT_REGISTRY_URL: "https://acme.com/bots/index.json",
      GITHUB_TOKEN: "ghp_x",
      NAWAH_ADMINS: " p_a, p_b,",
    })
    expect(set).toMatchObject({ registryUrl: "https://acme.com/bots", adminIds: new Set(["p_a", "p_b"]) })
    expect(Redacted.value(set.githubToken!)).toBe("ghp_x")
    expect(yield* refused({ BOT_REGISTRY_URL: "http://acme.com" })).toContain("BOT_REGISTRY_URL")
    expect(yield* refused({ NAWAH_ADMINS: "ann" })).toContain("NAWAH_ADMINS")
  }),
)

it.effect("email domains need email; they are cleaned up", () =>
  Effect.gen(function* () {
    expect(yield* refused({ NAWAH_EMAIL_DOMAINS: "acme.com" })).toContain("NAWAH_EMAIL_FROM")
    const email = { RESEND_API_KEY: "re_x", NAWAH_EMAIL_FROM: "hello@acme.com" }
    const s = yield* read({ ...email, NAWAH_EMAIL_DOMAINS: " @Acme.com, acme.sa " })
    expect(s.rules.emailDomains).toEqual(["acme.com", "acme.sa"])
    expect(s.rules.email).toBe(true)
    expect(s.emailFrom).toBe("hello@acme.com")
  }),
)

it.effect("keep messages: forever or days", () =>
  Effect.gen(function* () {
    expect((yield* read({ NAWAH_KEEP_MESSAGES_DAYS: "forever" })).rules.keepMessagesDays).toBeNull()
    expect((yield* read({ NAWAH_KEEP_MESSAGES_DAYS: "90" })).rules.keepMessagesDays).toBe(90)
  }),
)

it.effect("summaries: on by default, in a workspace too; Groups only; off", () =>
  Effect.gen(function* () {
    expect((yield* read({})).rules.summaries).toBe("on")
    expect((yield* read({ NAWAH_MODE: "workspace" })).rules.summaries).toBe("on")
    expect((yield* read({ NAWAH_SUMMARIES: "groups" })).rules.summaries).toBe("groups")
    expect((yield* read({ NAWAH_SUMMARIES: "off" })).rules.summaries).toBe("off")
    expect(yield* refused({ NAWAH_SUMMARIES: "yes" })).toBe('NAWAH_SUMMARIES must be one of on, groups, off, not "yes"')
  }),
)

it.effect("policies: none without an operator, and whole with one (specs/policies)", () =>
  Effect.gen(function* () {
    const least = { NAWAH_OPERATOR: "Example Company", NAWAH_CONTACT_EMAIL: "help@example.com" }
    // What fills in a sentence doesn't make policies by itself.
    expect((yield* read({ NAWAH_BACKUP_DAYS: "14" })).policies).toBeNull()
    const { policies } = yield* read({ ...least, WEB_ORIGINS: "https://chat.example/, https://other.example" })
    expect(policies).toMatchObject({
      version: "1.1",
      facts: { childSafety: "help@example.com", site: "https://chat.example", emailService: null, publisher: false },
    })
    const full = yield* read({
      ...least,
      NAWAH_OPERATOR_COUNTRY: "SA",
      NAWAH_POLICIES_DATE: "2027-01-31",
      NAWAH_POLICIES_VERSION: "2",
      NAWAH_APP_PUBLISHER: "on",
      NAWAH_KEEP_MESSAGES_DAYS: "90",
      NAWAH_CHANNELS: "off",
      RESEND_API_KEY: "re_x",
      NAWAH_EMAIL_FROM: "hello@example.com",
    })
    expect(full.policies).toMatchObject({
      version: "1.2",
      facts: { country: "SA", emailService: "Resend", publisher: true, keepDays: 90, channels: false },
    })
    const announced = { NAWAH_POLICIES_NOTICE_DATE: "2027-03-01", NAWAH_POLICIES_NOTICE: "Logs stay longer." }
    expect(policies!.notice).toBeNull()
    expect((yield* read({ ...least, ...announced })).policies!.notice).toEqual({
      from: "2027-03-01",
      en: "Logs stay longer.",
      ar: "Logs stay longer.",
    })
    const both = yield* read({ ...least, ...announced, NAWAH_POLICIES_NOTICE_AR: "تبقى السجلات مدة أطول." })
    expect(both.policies!.notice!.ar).toBe("تبقى السجلات مدة أطول.")
    expect(yield* refused(announced)).toContain("NAWAH_OPERATOR")
    for (const name of ["NAWAH_POLICIES_NOTICE_DATE", "NAWAH_POLICIES_NOTICE"] as const)
      expect(yield* refused({ ...least, [name]: announced[name] })).toContain("needs both")
    expect(yield* refused({ ...least, NAWAH_POLICIES_NOTICE_AR: "تبقى" })).toContain("needs both")
    for (const half of [{ NAWAH_OPERATOR: "Example" }, { NAWAH_CONTACT_EMAIL: "help@example.com" }])
      expect(yield* refused(half)).toContain("need both")
    expect(yield* refused({ NAWAH_TERMS_URL: "https://example.com/terms" })).toContain("NAWAH_OPERATOR")
    for (const [name, value] of [
      ["NAWAH_CONTACT_EMAIL", "example"],
      ["NAWAH_OPERATOR_COUNTRY", "Saudi Arabia"],
      ["NAWAH_HOST_COUNTRY", "XX"],
      ["NAWAH_POLICIES_DATE", "2027-02-30"],
      ["NAWAH_POLICIES_NOTICE_DATE", "soon"],
      ["NAWAH_POLICIES_NOTICE", "x".repeat(301)],
      ["NAWAH_PRIVACY_URL", "http://example.com"],
      ["NAWAH_BACKUP_DAYS", "two weeks"],
    ])
      expect(yield* refused({ ...least, [name!]: value! })).toContain(name!)
  }),
)
