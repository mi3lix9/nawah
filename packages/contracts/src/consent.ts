import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ApiError } from "./errors.ts"
import { BotId, GroupId, Millis } from "./ids.ts"

// Before a Bot reads what a person writes, they are asked: who runs it, and which AI company gets the text
// (specs/bot-consent/SPEC.md §1). An RPC group of its own on the same socket, like ChatRpcs: NawahRpcs is at TypeScript's
// depth limit. A server from before it doesn't know these calls.

/** The company a Bot's text goes to. `key` is compared; `name` is shown, null when only the Bot's owner knows it. */
export const AiCompany = Schema.Struct({
  key: Schema.String,
  name: Schema.NullOr(Schema.String),
})
export type AiCompany = typeof AiCompany.Type

const COMPANIES = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  cursor: "Cursor",
  xai: "xAI",
  google: "Google",
  mistral: "Mistral AI",
  deepseek: "DeepSeek",
} as const
type Known = keyof typeof COMPANIES
const known = (key: Known): AiCompany => ({ key, name: COMPANIES[key] })

/** T3's own providers, by the instance id it gives each. */
const INSTANCES: Readonly<Record<string, Known>> = {
  claudeAgent: "anthropic",
  codex: "openai",
  cursor: "cursor",
  grok: "xai",
  gemini: "google",
}
/** OpenCode passes text on to the company its model names ("anthropic/claude-opus-5-5"). */
const OPENCODE: Readonly<Record<string, Known>> = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google",
  xai: "xai",
  mistral: "mistral",
  deepseek: "deepseek",
}

const MAX_NAME = 80

/**
 * The company behind a Bot's model. `model` null: the project's default, which T3 picks as a turn starts, so only its
 * owner can say. `provider`: T3's name for the model's provider, null while the computer hasn't said.
 */
export const aiCompanyOf = (
  model: { readonly instanceId: string; readonly model: string } | null,
  provider: string | null,
  ownerId: string,
): AiCompany => {
  if (model === null) return { key: `owner:${ownerId}`, name: null }
  const own = Object.hasOwn(INSTANCES, model.instanceId) ? INSTANCES[model.instanceId] : undefined
  if (own) return known(own)
  const prefix = model.model.split("/", 1)[0]!.toLowerCase()
  if (model.instanceId === "opencode" && model.model.includes("/") && Object.hasOwn(OPENCODE, prefix))
    return known(OPENCODE[prefix]!)
  const name = (provider?.trim() || model.instanceId).slice(0, MAX_NAME)
  return { key: `custom:${name.toLowerCase()}`, name }
}

/** Only the computer knows what this provider is called. */
export const needsProviderName = (model: { readonly instanceId: string; readonly model: string } | null): boolean =>
  model !== null && aiCompanyOf(model, null, "").key.startsWith("custom:")

/** What a choice is for: one Bot outside the Groups it is in, or every Bot of a Group. */
export const ConsentTarget = Schema.Union([
  Schema.TaggedStruct("bot", { botId: BotId }),
  Schema.TaggedStruct("group", { groupId: GroupId }),
])
export type ConsentTarget = typeof ConsentTarget.Type

/** One answer of mine, for one company. */
export const Consent = Schema.Struct({
  target: ConsentTarget,
  /** The Bot's or the Group's name. */
  name: Schema.String,
  company: AiCompany,
  /** Who runs the Bot; for a Group, who chose the company when it has no name. "" when that person is gone. */
  ownerName: Schema.String,
  allowed: Schema.Boolean,
  decidedAt: Millis,
})
export type Consent = typeof Consent.Type

const Companies = Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(50),
)

export const ConsentRpcs = RpcGroup.make(
  /** My answers, newest first, for Bots and Groups that are still there. */
  Rpc.make("consents.list", { payload: {}, success: Schema.Array(Consent), error: ApiError }),
  /**
   * Allow or Not now, for the companies that were shown. Answers all my answers. Conflict (`bot-consent-changed`) when
   * the Bot or the Group's Bots send text to none of them any more; NotFound for a Bot or Group I can't see. Taking it
   * back holds from the next turn on: what was sent stays sent.
   */
  Rpc.make("consents.set", {
    payload: { target: ConsentTarget, companies: Companies, allow: Schema.Boolean },
    success: Schema.Array(Consent),
    error: ApiError,
  }),
)

/** `ref` of the notice a Bot leaves where it didn't read someone (kind "system"): this, then who has to choose. */
export const CONSENT_REF = "bot-consent:"

// ---- a Bot's own links (§3) -------------------------------------------------------------------------------

export const MAX_BOT_LINK = 500

/** An https address a Bot's owner gives: no user name in it, which could pass for another site. */
export const isBotLink = (link: string): boolean => {
  if (link.length > MAX_BOT_LINK || !/^https:\/\/[^\s"<>\\]+$/i.test(link)) return false
  try {
    const url = new URL(link)
    return url.protocol === "https:" && url.username === "" && url.password === "" && url.hostname.includes(".")
  } catch {
    return false
  }
}
export const BotLink = Schema.String.check(Schema.makeFilter((s) => isBotLink(s) || "an https link"))

/** What a Bot says of itself to whoever is asked. A server from before this sends no keys. */
export const BotConsentFields = {
  /** The owner's name, as everyone sees it. */
  ownerName: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
  /** Null from a server that doesn't ask. */
  aiCompany: Schema.NullOr(AiCompany).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  privacyUrl: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  websiteUrl: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
}
