import { it } from "@effect/vitest"
import { OPEN_RULES, WORKSPACE_RULES } from "@nawah/contracts"
import { ConfigProvider, Effect } from "effect"
import { expect } from "vitest"
import { OPEN_SETTINGS, ownerSettings } from "./ownerSettings.ts"

const read = (env: Record<string, string>) =>
  ownerSettings.pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
const refused = (env: Record<string, string>) => Effect.map(Effect.flip(read(env)), (e) => e.message)

it.effect("nothing set, or set empty, is an open server", () =>
  Effect.gen(function* () {
    expect(yield* read({})).toEqual(OPEN_SETTINGS)
    expect(yield* read({ NAWAH_MODE: "", NAWAH_CHANNELS: " ", NAWAH_MAX_FILE_MB: "" })).toEqual(OPEN_SETTINGS)
  }),
)

it.effect("the mode picks the defaults and a setting of its own wins, except new Groups", () =>
  Effect.gen(function* () {
    expect((yield* read({ NAWAH_MODE: "workspace" })).rules).toEqual(WORKSPACE_RULES)
    const s = yield* read({ NAWAH_MODE: "workspace", NAWAH_STORIES: "on", NAWAH_CREATE_GROUPS: "everyone" })
    expect(s.rules).toEqual({ ...WORKSPACE_RULES, stories: true })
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
