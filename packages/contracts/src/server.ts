import { Effect, Schema } from "effect"
import { RuntimeMode } from "./bot.ts"
import { MAX_MEDIA_BYTES } from "./content.ts"
import { Group } from "./group.ts"
import { GroupId } from "./ids.ts"
import { Person } from "./person.ts"
import { PolicyNotice } from "./policy.ts"
import { SummariesRuleKey } from "./summaries.ts"

// What the server owner set (specs/server-owner/SPEC.md). The server enforces every rule; clients only hide what is off.

/** `open`: people make Groups as they like. `workspace`: one company with a main Group everyone is in. */
export const ServerMode = Schema.Literals(["open", "workspace"])
export type ServerMode = typeof ServerMode.Type

/**
 * Who may make a Group. `owner` is the server owner (`adminsCreateGroups` adds the admins). In a workspace `off` also
 * hides every Group but the main one (specs/workspace-groups/SPEC.md).
 */
export const CreateGroups = Schema.Literals(["everyone", "owner", "off"])
export type CreateGroups = typeof CreateGroups.Type

/** Who may make a Bot. `admins`: the server owner and, in a workspace, whoever holds Administrator in its Group. */
export const CreateBots = Schema.Literals(["everyone", "admins", "off"])
export type CreateBots = typeof CreateBots.Type

/** `open`: anyone. `invite`: with a Group invite (or an allowed email domain). `closed`: no new accounts. */
export const SignUpRule = Schema.Literals(["open", "invite", "closed"])
export type SignUpRule = typeof SignUpRule.Type

export const ServerLanguage = Schema.Literals(["system", "en", "ar"])
export type ServerLanguage = typeof ServerLanguage.Type

const MB = 1024 * 1024
/** Every key has a default that means "as before these settings existed", so an older server reads as an open one. */
export const ServerRules = Schema.Struct({
  mode: ServerMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("open" as const))),
  createGroups: CreateGroups.pipe(Schema.withDecodingDefaultKey(Effect.succeed("everyone" as const))),
  /**
   * With `createGroups: "owner"`: a workspace's admins may too. A key of its own, since an older client fails on a value
   * of `createGroups` it doesn't know.
   */
  adminsCreateGroups: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /** Channels and the Feed. */
  channels: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  stories: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  signUp: SignUpRule.pipe(Schema.withDecodingDefaultKey(Effect.succeed("open" as const))),
  /** Lowercase, without `@`. Someone who proves an email there may sign up without an invite. */
  emailDomains: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  /** The server can send email: codes for sign-up and password reset work. */
  email: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  createBots: CreateBots.pipe(Schema.withDecodingDefaultKey(Effect.succeed("everyone" as const))),
  /** The highest permission mode a Bot may run at (cap with `stricterMode`). */
  botMaxAccess: RuntimeMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("full-access" as const))),
  /** Connections: Bots answering people outside (email, web chat, Telegram). */
  connections: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
  /** Bot summaries (specs/bot-summaries/SPEC.md): everywhere, in Groups only, or off. */
  summaries: SummariesRuleKey,
  /** An https image. */
  logoUrl: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** `#rrggbb`: the starting accent of someone who picked no theme. */
  accent: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** The starting language of someone who picked none. */
  language: ServerLanguage.pipe(Schema.withDecodingDefaultKey(Effect.succeed("system" as const))),
  /** Messages older than this are deleted for good; null keeps them. */
  keepMessagesDays: Schema.NullOr(Schema.Number).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  maxFileMb: Schema.Number.pipe(Schema.withDecodingDefaultKey(Effect.succeed(MAX_MEDIA_BYTES / MB))),
})
export type ServerRules = typeof ServerRules.Type

/** What a server that sets nothing does. */
export const OPEN_RULES: ServerRules = {
  mode: "open",
  createGroups: "everyone",
  adminsCreateGroups: false,
  channels: true,
  stories: true,
  signUp: "open",
  emailDomains: [],
  email: false,
  createBots: "everyone",
  botMaxAccess: "full-access",
  connections: true,
  summaries: "on",
  logoUrl: null,
  accent: null,
  language: "system",
  keepMessagesDays: null,
  maxFileMb: MAX_MEDIA_BYTES / MB,
}

/** What the workspace mode changes, before the owner's own settings. */
export const WORKSPACE_RULES: ServerRules = {
  ...OPEN_RULES,
  mode: "workspace",
  createGroups: "off",
  channels: false,
  stories: false,
  signUp: "invite",
}

/** The domain of an address is one of the allowed ones. */
export const emailDomainAllowed = (email: string, domains: ReadonlyArray<string>): boolean =>
  domains.includes(email.trim().toLowerCase().split("@").at(-1) ?? "")

/** `server.mine`: what I am and may do on this server. */
export const MyServer = Schema.Struct({
  /** I am the server owner. */
  owner: Schema.Boolean,
  /** I own it or, in a workspace, hold Administrator in its main Group: `server.groups` answers me. */
  admin: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  canCreateGroups: Schema.Boolean,
  canCreateBots: Schema.Boolean,
  /** The workspace's main Group; null on an open server. */
  homeGroupId: Schema.NullOr(GroupId),
  /** I agreed to this server's policies as they are now; true on a server without any (specs/policies/SPEC.md §3). */
  agreed: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
})
export type MyServer = typeof MyServer.Type

/** An older server: everything allowed. */
export const OPEN_MY_SERVER: MyServer = {
  owner: false,
  admin: false,
  canCreateGroups: true,
  canCreateBots: true,
  homeGroupId: null,
  agreed: true,
}

/** `server.groups`: another Group of the workspace as its admins see it, in it or not. Never what is said there. */
export const CompanyGroup = Schema.Struct({
  group: Group,
  owner: Person,
  /** How many people are in it, Bots left out. */
  people: Schema.Number,
})
export type CompanyGroup = typeof CompanyGroup.Type
const orNull = Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

/** `GET /api/info`: lets a client check that a URL is a Nawah server, what it calls itself and its rules. */
export const ServerInfo = Schema.Struct({
  app: Schema.Literal("nawah"),
  name: Schema.NullOr(Schema.String),
  rules: ServerRules.pipe(Schema.withDecodingDefaultKey(Effect.succeed(OPEN_RULES))),
  /** Nobody owns this server yet and it needs an owner: the first one signs up (or in) with the setup code. */
  needsSetup: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  // Who runs it and its policies (specs/policies/SPEC.md §4); null when its owner hasn't said.
  operator: orNull,
  /** An email address. */
  contact: orNull,
  privacyUrl: orNull,
  termsUrl: orNull,
  /** What people agree to; null: this server asks for nothing. */
  policiesVersion: orNull,
  /** The policies change soon; null: nothing is announced. */
  policyNotice: Schema.NullOr(PolicyNotice).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** People can report, block and delete their account here, and it says who runs it. */
  safety: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  /**
   * People can delete their account here (specs/account-deletion/SPEC.md); false from older servers. Apart
   * from `safety`, which is false for other reasons too: the app hides the way there by this one.
   */
  accountDeletion: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type ServerInfo = typeof ServerInfo.Type

/** A server that says nothing about itself, or hasn't answered yet. */
export const UNKNOWN_SERVER: ServerInfo = {
  app: "nawah",
  name: null,
  rules: OPEN_RULES,
  needsSetup: false,
  operator: null,
  contact: null,
  privacyUrl: null,
  termsUrl: null,
  policiesVersion: null,
  policyNotice: null,
  safety: false,
  accountDeletion: false,
}

/** A Group or Channel that the person who wants to delete their account owns. */
export const OwnedPlace = Schema.Struct({
  kind: Schema.Literals(["group", "channel"]),
  id: Schema.String,
  name: Schema.String,
})
export type OwnedPlace = typeof OwnedPlace.Type

/** `me.deletionPlan`: what stands between me and deleting my account. */
export const DeletionPlan = Schema.Struct({
  /** Each needs a new owner first (`groups.transferOwnership`, `channels.transferOwnership`). */
  handOver: Schema.Array(OwnedPlace),
  /** Nobody else is in these: they are deleted with the account. */
  goes: Schema.Array(OwnedPlace),
})
export type DeletionPlan = typeof DeletionPlan.Type
